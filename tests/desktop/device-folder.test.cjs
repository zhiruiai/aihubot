'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, mkdirSync, rmSync, readFileSync, realpathSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { createDeviceFolder } = require('../../desktop/device-folder.cjs');
const { deferred } = require('../fixtures/desktop/test-fixture.cjs');

const occupied = () => Response.json({ code: 'DEVICE_FOLDER_IN_USE' }, { status: 409 });

function fixture(t, reuse) {
  const id = reuse?.id || { expectedUser: randomUUID(), workspaceId: randomUUID() };
  const origin = reuse?.origin || 'https://bots.example.org';
  const dataDir = reuse?.dataDir || realpathSync(mkdtempSync(join(tmpdir(), 'bot-device-')));
  const folder = join(dataDir, 'Class notes');
  if (!reuse?.dataDir) {
    mkdirSync(folder);
    t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  }
  const f = {
    user: id.expectedUser,
    tasks: [],
    performed: [],
    ops: [],
    choose: 0,
    complete: deferred(),
  };
  const frame = { origin, url: origin + '/w/' + id.workspaceId, isDestroyed: () => false };
  const cookies = new EventEmitter();
  let lease;
  let registrations = 0;
  const contents = {
    mainFrame: frame,
    getURL: () => frame.url,
    isDestroyed: () => false,
    session: {
      cookies,
      async fetch(url, init) {
        const path = new URL(url).pathname;
        assert.equal(new URL(url).origin, origin);
        assert.equal(init.credentials, 'include');
        assert.equal(init.redirect, 'error');
        if (init.headers['X-OpenBot-Expected-User'] !== f.user)
          return Response.json({}, { status: 403 });
        if (path === '/api/account/session')
          return Response.json({
            authenticated: true,
            user: { id: f.user, status: 'active' },
            workspaces: [
              { id: id.workspaceId, kind: 'personal', role: 'owner', status: 'active' },
              { id: f.team, kind: 'team', role: 'member', status: 'active' },
            ],
          });
        const body = JSON.parse(init.body),
          op = path.split('/').at(-1);
        f.ops.push({ op, body });
        if (op === 'connect') {
          assert.deepEqual(body, { workspaceId: id.workspaceId });
          f.connectObserved?.resolve();
          const refused = f.refuseConnect?.();
          if (refused) return refused;
          if (f.occupied && registrations) return occupied();
          lease = String.fromCharCode(97 + registrations++).repeat(43);
          return Response.json({ connectionId: lease });
        }
        assert.equal(body.connectionId, lease);
        if (op === 'poll') {
          if (f.expireOnce) {
            f.expireOnce = false;
            return Response.json({}, { status: 410 });
          }
          return Response.json({ task: f.tasks.shift() || null });
        }
        if (op === 'start' && f.start) return f.start.promise;
        if (op === 'complete') {
          if (f.dropReplyOnce) {
            f.dropReplyOnce = false;
            throw Error('network interruption');
          }
          f.complete.resolve(body);
        }
        return Response.json({ ok: true });
      },
    },
  };
  const current = {
    attached: true,
    origin,
    view: { webContents: contents },
    healthCheck: new AbortController(),
  };
  const handler = createDeviceFolder({
    dataDir,
    getConnection: () => current,
    getWindow: () => ({}),
    foregroundFrame: () => frame,
    now: () => 0,
    t: (k) => k,
    dialog: {
      showOpenDialog: async () => {
        f.choose++;
        return { canceled: false, filePaths: [folder] };
      },
    },
    execute: async (root, task, signal) => {
      assert.equal(root, folder);
      signal.throwIfAborted();
      f.performed.push(task);
      return { content: 'Math lesson' };
    },
  });
  handler.bind(current);
  t.after(() => current.healthCheck.abort());
  const sender = { sender: contents, senderFrame: frame };
  return Object.assign(f, {
    id,
    origin,
    dataDir,
    current,
    cookies,
    frame,
    folder,
    arm() {
      current.deviceFolderInput = { frame, url: frame.url, expiresAt: 5000 };
    },
    invoke: (method, scope = id, event = sender) => handler.handle(method, event, scope),
  });
}

test('desktop folder is an explicit, owner-scoped grant and claims a task before file IO', async (t) => {
  const f = fixture(t);
  assert.deepEqual(await f.invoke('resume'), { state: 'off' });
  await assert.rejects(f.invoke('enable'));
  assert.equal(f.choose, 0);
  f.tasks.push({
    id: randomUUID(),
    operation: 'read',
    path: 'lesson.md',
    requester: { userId: f.user },
    requiresConfirmation: false,
  });
  f.arm();
  assert.deepEqual(await f.invoke('enable'), { state: 'online', folder: 'Class notes' });
  const done = await f.complete.promise;
  assert.equal(done.status, 'done');
  assert.deepEqual(done.result, { content: 'Math lesson' });
  assert.deepEqual(f.performed, [{ operation: 'read', path: 'lesson.md' }]);
  assert.deepEqual(
    f.ops.map((o) => o.op),
    ['connect', 'poll', 'start', 'complete'],
  );
  const stored = JSON.parse(readFileSync(join(f.dataDir, 'bot-device-folder.json'), 'utf8'));
  assert.equal(stored.root, f.folder);
  assert(!('connectionId' in stored));
  f.arm();
  assert.deepEqual(await f.invoke('disable'), { state: 'off' });
  assert.deepEqual(await f.invoke('resume'), { state: 'off' });
});

test('cookie change cancels an acquired task before IO; another user and origin do not inherit', async (t) => {
  const f = fixture(t);
  const first = randomUUID();
  f.start = deferred();
  f.tasks.push({
    id: first,
    operation: 'write',
    path: 'lesson.md',
    content: 'test',
    requester: { userId: f.user },
    requiresConfirmation: false,
  });
  f.arm();
  await f.invoke('enable');
  while (!f.ops.some((o) => o.op === 'start'))
    await new Promise((resolve) => setTimeout(resolve, 5));
  f.user = randomUUID();
  f.cookies.emit('changed', {}, { name: '__Host-openbot_account' });
  f.start.resolve(Response.json({ ok: true }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(f.performed, []);
  await assert.rejects(f.invoke('status'));
  assert.deepEqual(await f.invoke('resume', { ...f.id, expectedUser: f.user }), { state: 'off' });
  const other = fixture(t, { ...f, origin: 'https://other.example.org' });
  assert.deepEqual(await other.invoke('resume'), { state: 'off' });
  assert.deepEqual(other.ops, []);
  const next = fixture(t, f);
  assert.deepEqual(await next.invoke('resume'), { state: 'online', folder: 'Class notes' });
  assert.equal(next.choose, 0);
});

test('a colleague request or a request needing separate approval never runs a local operation', async (t) => {
  for (const request of [
    { same: false, confirmation: false },
    { same: true, confirmation: true },
  ]) {
    const f = fixture(t);
    f.tasks.push({
      id: randomUUID(),
      operation: 'read',
      path: 'lesson.md',
      requester: { userId: request.same ? f.user : randomUUID() },
      requiresConfirmation: request.confirmation,
    });
    f.arm();
    await f.invoke('enable');
    assert.equal((await f.complete.promise).status, 'declined');
    assert.deepEqual(f.performed, []);
  }
});

test(
  'expired lease reconnects after a service restart and can receive a new task',
  { timeout: 12000 },
  async (t) => {
    const f = fixture(t);
    f.expireOnce = true;
    f.tasks.push({
      id: randomUUID(),
      operation: 'read',
      path: 'lesson.md',
      requester: { userId: f.user },
      requiresConfirmation: false,
    });
    f.arm();
    await f.invoke('enable');
    await f.complete.promise;
    assert.deepEqual(
      f.ops.map((x) => x.op),
      ['connect', 'poll', 'connect', 'poll', 'start', 'complete'],
    );
    assert.notEqual(f.ops[1].body.connectionId, f.ops[3].body.connectionId);
    assert.equal(f.choose, 1);
    assert.equal(f.performed.length, 1);
    assert.equal((await f.invoke('status')).state, 'online');
  },
);

test('reconnecting leaves another authorized device in control', { timeout: 12000 }, async (t) => {
  const f = fixture(t);
  f.occupied = true;
  f.expireOnce = true;
  f.arm();
  await f.invoke('enable');
  while ((await f.invoke('status')).state !== 'occupied')
    await new Promise((resolve) => setTimeout(resolve, 30));
  const before = f.ops.length;
  assert.equal((await f.invoke('resume')).state, 'occupied');
  assert.equal(f.ops.length, before);
  assert.equal(f.choose, 1);
  assert.equal(f.ops.filter((x) => x.op === 'connect').length, 2);
});

async function savedGrantAfterRestart(t) {
  const previous = fixture(t);
  previous.arm();
  await previous.invoke('enable');
  // Simulate process death: the old desktop cannot send its final disconnect.
  previous.current.view.webContents.session.fetch = async () => {
    throw Error('stopped');
  };
  previous.current.healthCheck.abort();
  return fixture(t, previous);
}

async function nextConflictRetry(t, f) {
  f.connectObserved = deferred();
  t.mock.timers.tick(5000);
  await f.connectObserved.promise;
  await new Promise((resolve) => setImmediate(resolve));
}

test(
  'a restored folder waits for the crashed desktop lease to expire before executing fresh work',
  { timeout: 5000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
    const f = await savedGrantAfterRestart(t);
    f.refuseConnect = () => (Date.now() < 20000 ? occupied() : null);
    f.tasks.push({
      id: randomUUID(),
      operation: 'read',
      path: 'lesson.md',
      requester: { userId: f.user },
      requiresConfirmation: false,
    });
    assert.equal((await f.invoke('resume')).state, 'retrying');
    for (let elapsed = 5000; elapsed < 20000; elapsed += 5000) {
      await nextConflictRetry(t, f);
      assert.equal((await f.invoke('status')).state, 'retrying');
      assert(f.ops.every(({ op }) => op === 'connect'));
      assert.deepEqual(f.performed, []);
    }
    await nextConflictRetry(t, f);
    assert.equal((await f.complete.promise).status, 'done');
    assert.equal((await f.invoke('status')).state, 'online');
    assert.equal(f.choose, 0);
    assert.deepEqual(f.performed, [{ operation: 'read', path: 'lesson.md' }]);
    assert.deepEqual(
      f.ops.slice(-3).map(({ op }) => op),
      ['poll', 'start', 'complete'],
    );
  },
);

test(
  'a restored folder stays occupied when the other client renews its lease',
  { timeout: 5000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
    const f = await savedGrantAfterRestart(t);
    f.refuseConnect = occupied;
    assert.equal((await f.invoke('resume')).state, 'retrying');
    for (let i = 0; i < 5; i++) await nextConflictRetry(t, f);
    assert.equal((await f.invoke('status')).state, 'occupied');
    t.mock.timers.tick(60000);
    assert.equal((await f.invoke('resume')).state, 'occupied');
    assert.equal(f.ops.length, 6);
    assert(f.ops.every(({ op }) => op === 'connect'));
    assert.equal(f.choose, 0);
  },
);

test('a user can withdraw a restoring grant and unrelated registration errors do not retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = fixture(t);
  first.refuseConnect = occupied;
  first.arm();
  await assert.rejects(first.invoke('enable'), /folderOccupied/);
  assert.equal((await first.invoke('resume')).state, 'off');
  for (const status of [401, 403, 409]) {
    const f = await savedGrantAfterRestart(t);
    f.refuseConnect = () => Response.json({ code: 'OTHER' }, { status });
    await assert.rejects(f.invoke('resume'));
    assert.equal((await f.invoke('resume')).state, status === 409 ? 'occupied' : 'offline');
    t.mock.timers.tick(30000);
    assert.equal(f.ops.length, 1);
  }
  const f = await savedGrantAfterRestart(t);
  f.refuseConnect = occupied;
  assert.equal((await f.invoke('resume')).state, 'retrying');
  f.arm();
  assert.equal((await f.invoke('disable')).state, 'off');
  t.mock.timers.tick(30000);
  assert.equal((await f.invoke('resume')).state, 'off');
  assert.equal(f.ops.length, 1);
  assert.equal(first.ops.length, 1);
});

test(
  'a lost completion retries its receipt without replaying a device action',
  { timeout: 12000 },
  async (t) => {
    const f = fixture(t);
    f.dropReplyOnce = true;
    f.tasks.push({
      id: randomUUID(),
      operation: 'read',
      path: 'lesson.md',
      requester: { userId: f.user },
      requiresConfirmation: false,
    });
    f.arm();
    await f.invoke('enable');
    await f.complete.promise;
    assert.deepEqual(
      f.ops.map((x) => x.op),
      ['connect', 'poll', 'start', 'complete', 'complete'],
    );
    assert.deepEqual(f.ops[3].body, f.ops[4].body);
    assert.equal(f.performed.length, 1);
  },
);

test('a team member can authorize only their own personal folder from a team or shared chat', async (t) => {
  const f = fixture(t);
  f.team = randomUUID();
  const home = f.id.workspaceId;
  f.frame.url = f.origin + '/w/' + f.team;
  f.arm();
  await assert.rejects(f.invoke('enable', { expectedUser: f.user, workspaceId: f.team }));
  f.arm();
  await f.invoke('enable');
  assert.equal(f.ops.find((x) => x.op === 'connect').body.workspaceId, home);
  f.frame.url = f.origin + '/w/' + randomUUID();
  await assert.rejects(f.invoke('status'));
  f.frame.url = f.origin + '/group/' + randomUUID() + '/' + randomUUID();
  assert.deepEqual(await f.invoke('status'), { state: 'online', folder: 'Class notes' });
});
