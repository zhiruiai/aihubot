'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { executeDeviceFileTask } = require('../../desktop/device-files.cjs');

async function roots(t) {
  const fixture = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'bot-folder-files-')));
  const a = join(fixture, 'Alice', 'Lesson materials'),
    b = join(fixture, 'Bob', 'Lesson materials');
  await Promise.all([fs.mkdir(a, { recursive: true }), fs.mkdir(b, { recursive: true })]);
  t.after(() => fs.rm(fixture, { force: true, recursive: true }));
  return { a, b, fixture };
}
const read = (root, path) => executeDeviceFileTask(root, { operation: 'read', path });
const write = (root, path, content, signal) =>
  executeDeviceFileTask(root, { operation: 'write', path, content }, signal);
const list = (root, path = '.') => executeDeviceFileTask(root, { operation: 'list', path });

test('identically named folders are isolated and return file contents from their own root', async (t) => {
  const { a, b } = await roots(t);
  await Promise.all([write(a, 'lesson.md', '甲的教案'), write(b, 'lesson.md', '乙的教案')]);
  assert.deepEqual(await read(a, 'lesson.md'), { content: '甲的教案' });
  assert.deepEqual(await read(b, 'lesson.md'), { content: '乙的教案' });
  await fs.mkdir(join(a, '七年级'));
  await write(a, '七年级/分数.TsV', '题目\t练习');
  assert.deepEqual(await list(a, '七年级'), {
    entries: [{ name: '分数.TsV', kind: 'file' }],
    truncated: false,
  });
  assert.deepEqual(await list(b), {
    entries: [{ name: 'lesson.md', kind: 'file' }],
    truncated: false,
  });
});

test('concurrent creation publishes a single complete file without overwriting or leaking temporaries', async (t) => {
  const { a } = await roots(t);
  const texts = Array.from({ length: 6 }, (_, i) => String(i).repeat(65536));
  const attempts = await Promise.allSettled(texts.map((s) => write(a, 'review.txt', s)));
  const successes = attempts
    .map((v, i) => (v.status === 'fulfilled' ? i : -1))
    .filter((i) => i >= 0);
  assert.equal(successes.length, 1);
  assert.deepEqual(await read(a, 'review.txt'), { content: texts[successes[0]] });
  await assert.rejects(write(a, 'review.txt', 'replacement'));
  assert.deepEqual(await fs.readdir(a), ['review.txt']);
});

test('folder grants exclude traversal, hidden and device names, linked files and directory links', async (t) => {
  const { a, b } = await roots(t);
  await write(b, 'notes.txt', 'private sibling text');
  await fs.link(join(b, 'notes.txt'), join(a, 'alias.txt'));
  await fs.writeFile(join(a, '.private.txt'), 'hidden');
  await fs.writeFile(join(a, 'notes.bin'), 'binary');
  await fs.symlink(b, join(a, 'Other folder'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const name of [
    '../Bob/Lesson materials/notes.txt',
    '../sibling.txt',
    '/outside.txt',
    '.private.txt',
    'CON.txt',
    'LPT².txt',
    'a\\b.txt',
    'notes.bin',
    'Other folder/notes.txt',
    'alias.txt',
  ]) {
    await assert.rejects(read(a, name), name);
    await assert.rejects(write(a, name, 'replacement'), name);
  }
  await assert.rejects(list(a, 'Other folder'));
  assert.deepEqual(await list(a), { entries: [], truncated: false });
  assert.equal(await fs.readFile(join(b, 'notes.txt'), 'utf8'), 'private sibling text');
});

test('text reads validate UTF-8 and byte limits, cancelled actions leave the chosen directory untouched', async (t) => {
  const { a } = await roots(t);
  await fs.writeFile(join(a, 'broken.txt'), Buffer.from([0xe4, 0xb8]));
  await fs.writeFile(join(a, 'nul.txt'), Buffer.from([97, 0, 98]));
  await fs.writeFile(join(a, 'large.txt'), Buffer.alloc(65537, 65));
  for (const name of ['broken.txt', 'nul.txt', 'large.txt']) await assert.rejects(read(a, name));
  await assert.rejects(write(a, 'oversize.md', '中'.repeat(21846)));
  await assert.rejects(write(a, 'nul-write.md', 'a\0b'));
  const sig = AbortSignal.abort();
  for (const action of [
    { operation: 'list', path: '.' },
    { operation: 'read', path: 'large.txt' },
    { operation: 'write', path: 'cancelled.md', content: 'x' },
  ]) {
    await assert.rejects(executeDeviceFileTask(a, action, sig));
  }
  assert.deepEqual((await fs.readdir(a)).sort(), ['broken.txt', 'large.txt', 'nul.txt']);
});

test('a saved directory identity expires when the owner replaces the chosen folder', async (t) => {
  const { a, fixture } = await roots(t);
  const stat = await fs.stat(a, { bigint: true });
  const grant = { dev: String(stat.dev), ino: String(stat.ino) };
  await executeDeviceFileTask(
    a,
    { operation: 'write', path: 'old.md', content: 'original' },
    undefined,
    grant,
  );
  await fs.rename(a, join(fixture, 'Archived lesson materials'));
  await fs.mkdir(a);
  await fs.writeFile(join(a, 'new.md'), 'different folder');
  for (const task of [
    { operation: 'list', path: '.' },
    { operation: 'read', path: 'new.md' },
    { operation: 'write', path: 'new-note.md', content: 'x' },
  ])
    await assert.rejects(executeDeviceFileTask(a, task, undefined, grant));
  assert.deepEqual(await fs.readdir(a), ['new.md']);
});
