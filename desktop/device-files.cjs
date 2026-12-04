'use strict';
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const textExtensions = new Set(['.txt', '.md', '.csv', '.tsv', '.json']);
const limit = 64 * 1024;
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;
const permittedName = (name) =>
  Buffer.byteLength(name) <= 255 &&
  !name.startsWith('.') &&
  !/[. ]$/.test(name) &&
  !/[\\/:*?"<>|\p{Cc}]/u.test(name) &&
  !/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\.|$)/i.test(name);
const isText = (name) => textExtensions.has(path.extname(name).toLowerCase());
const normalFile = (s) => s.isFile() && s.nlink === 1;

async function directory(root, segments) {
  let current = root;
  // Check every ancestor below the authorized root. Directory symlinks and
  // Windows junctions must never extend a grant to another directory.
  for (const segment of ['', ...segments]) {
    current = path.join(current, segment);
    const stat = await fs.lstat(current);
    if (!stat.isDirectory() || (await fs.realpath(current)) !== current)
      throw Error('Directory changed. Select the folder again.');
  }
  return current;
}

async function operate(root, action, signal, grant) {
  const { operation, content } = action;
  const name = action.path ?? '.';
  if (
    !['list', 'read', 'write'].includes(operation) ||
    typeof name !== 'string' ||
    Buffer.byteLength(name) > 512
  )
    throw Error('Invalid folder task.');
  const segments = name === '.' ? [] : name.split('/');
  if (segments.some((part) => !part || !permittedName(part))) throw Error('Invalid relative path.');
  const filename = operation === 'list' ? undefined : segments.pop();
  if (operation !== 'list' && (!filename || !isText(filename)))
    throw Error('Unsupported file type.');
  signal?.throwIfAborted();
  const parent = await directory(root, segments);
  const handle =
    process.platform === 'win32'
      ? null
      : await fs.open(parent, constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const pinned = handle
      ? await handle.stat({ bigint: true })
      : await fs.lstat(parent, { bigint: true });
    const dirId = { bigint: true };
    const rootMatches = async () => {
      if (!grant) return true;
      const stat = await fs.lstat(root, dirId);
      return String(stat.dev) === grant.dev && String(stat.ino) === grant.ino;
    };
    const check = async () => {
      signal?.throwIfAborted();
      if (
        (await directory(root, segments)) !== parent ||
        !sameFile(pinned, await fs.lstat(parent, dirId)) ||
        !(await rootMatches())
      )
        throw Error('Directory changed.');
      signal?.throwIfAborted();
    };
    await check();
    // An open directory keeps its inode alive across a rename. Resolve child
    // operations by that identity where the platform exposes it.
    let base = parent;
    if (process.platform === 'linux') base = '/proc/self/fd/' + handle.fd;
    if (process.platform === 'darwin')
      base = path.join('/.vol', String(pinned.dev), String(pinned.ino));
    if (!sameFile(pinned, await fs.stat(base, dirId))) throw Error('Directory changed.');
    if (operation === 'list') {
      const entries = [];
      let scanned = 0;
      for await (const item of await fs.opendir(base)) {
        signal?.throwIfAborted();
        if (++scanned > 2048) return await checkedList(true);
        if (!permittedName(item.name)) continue;
        const stat = await fs.lstat(path.join(base, item.name)).catch((e) => {
          if (e.code !== 'ENOENT') throw e;
        });
        if (!stat || !(stat.isDirectory() || (normalFile(stat) && isText(item.name)))) continue;
        if (entries.length === 200) return await checkedList(true);
        entries.push({ name: item.name, kind: stat.isDirectory() ? 'directory' : 'file' });
      }
      return await checkedList(false);
      async function checkedList(truncated) {
        await check();
        return { entries: entries.sort((a, b) => a.name.localeCompare(b.name)), truncated };
      }
    }
    const file = path.join(base, filename);
    if (operation === 'read') {
      const initial = await fs.lstat(file);
      if (!normalFile(initial) || initial.size > limit) throw Error('Unsupported file.');
      const fd = await fs.open(
        file,
        constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
      );
      try {
        const snapshot = await fd.stat();
        if (!normalFile(snapshot) || !sameFile(snapshot, initial) || snapshot.size > limit)
          throw Error('File changed.');
        const buf = Buffer.alloc(limit + 1);
        let used = 0;
        while (used < buf.length) {
          signal?.throwIfAborted();
          const { bytesRead } = await fd.read(buf, used, buf.length - used, used);
          if (!bytesRead) break;
          used += bytesRead;
        }
        await check();
        if (used > limit || !sameFile(await fs.lstat(file), snapshot)) throw Error('File changed.');
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, used));
        if (text.includes('\0')) throw Error('Binary file.');
        return { content: text };
      } finally {
        await fd.close();
      }
    }
    if (typeof content !== 'string' || Buffer.byteLength(content) > limit || content.includes('\0'))
      throw Error('Invalid text.');
    // Publish only a complete new file; concurrent writes never replace each other.
    const temporary = path.join(base, '.aihubot-' + randomUUID());
    const fd = await fs.open(temporary, 'wx', 0o600);
    const created = await fd.stat(dirId);
    try {
      await fd.writeFile(content, { signal });
      await fd.sync();
      await check();
      if (!sameFile(created, await fs.lstat(temporary, dirId))) throw Error('File changed.');
      await fs.link(temporary, file);
      await check();
      if (!sameFile(created, await fs.lstat(file, dirId))) throw Error('File changed.');
    } finally {
      await fd.close();
      const leftover = await fs.lstat(temporary, dirId).catch(() => undefined);
      if (leftover && sameFile(created, leftover)) await fs.unlink(temporary);
    }
    return {};
  } finally {
    await handle?.close();
  }
}

async function executeDeviceFileTask(root, task, signal, grant) {
  try {
    return await operate(root, task, signal, grant);
  } catch (error) {
    // OS errors contain absolute paths. Only a bounded reason crosses the device boundary.
    if (error.code === 'EEXIST') throw Error('The file already exists.');
    if (error.code === 'ENOENT') throw Error('File or folder not found.');
    if (signal?.aborted) throw Error('Folder access ended.');
    throw Error('Cannot complete this operation in the authorized folder.');
  }
}
module.exports = { executeDeviceFileTask };
