import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bootstrap } from '../../shared/types';
import { ApiError } from '../../web/src/api';
import { createWorkspaceSnapshotSource } from '../../web/src/workspaceSnapshot';
import { createWorkspaceSync } from '../../web/src/workspaceSync';
import { mergeRunActivity, parseRunActivityUpdate } from '../../web/src/runActivitySync';

const identity = { userId: 'owner-a', workspaceId: 'workspace-a' };
const snapshot = (name = 'owner-private'): Bootstrap =>
  ({
    sync: { epoch: 'server', revision: 1 },
    sidebarRoster: {
      revision: name,
      sections: [{ id: 'section', name, collapsed: false }],
      entries: [],
    },
  }) as unknown as Bootstrap;
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('live run activity merges only into the exact run and yields to newer snapshots', () => {
  const runningRequests: NonNullable<Bootstrap['runningRequests']> = [
    { conversationId: 'review', runId: 'live', activityRevision: 1 },
    { conversationId: 'review', runId: 'replacement', activityRevision: 4 },
  ];
  const tracked = {
    ...snapshot(),
    runningRequests,
  };
  assert.equal(
    parseRunActivityUpdate({ runId: 'live', revision: 2, activity: 'internal-tool' }),
    undefined,
  );
  const start = parseRunActivityUpdate({ runId: 'live', revision: 2, activity: 'research' })!;
  const clear = parseRunActivityUpdate({ runId: 'live', revision: 3, activity: null })!;
  const active = mergeRunActivity(tracked, new Map([['live', start]]));
  assert.equal(active.runningRequests[0].activity, 'research');
  assert.equal(active.runningRequests[1], tracked.runningRequests[1]);
  const finished = mergeRunActivity(active, new Map([['live', clear]]));
  assert.equal(finished.runningRequests[0].activity, undefined);
  assert.equal(finished.runningRequests[0].activityRevision, 3);
  assert.equal(mergeRunActivity(finished, new Map([['live', start]])), finished);
});

test('private bootstrap uses the opening identity, fixed workspace URL, no-store and the actual synchronization signal', async () => {
  const controller = new AbortController(),
    calls: { url: string; init: RequestInit }[] = [];
  const source = createWorkspaceSnapshotSource({
    ...identity,
    identity: () => identity,
    locationWorkspace: () => identity.workspaceId,
    fetch: async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return json(snapshot());
    },
  });
  assert.deepEqual(await source.read(controller.signal), snapshot());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/workspaces/workspace-a/bootstrap');
  assert.equal(calls[0].init.signal, controller.signal);
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(new Headers(calls[0].init.headers).get('X-OpenBot-Expected-User'), identity.userId);
});

test('changing account, workspace, or URL before dispatch cannot use the new identity to read private state', async () => {
  for (const change of ['account', 'workspace', 'url']) {
    let latest = { ...identity },
      location = identity.workspaceId,
      requests = 0;
    const source = createWorkspaceSnapshotSource({
      ...identity,
      identity: () => latest,
      locationWorkspace: () => location,
      fetch: async () => {
        requests++;
        return json(snapshot('other-private'));
      },
    });
    if (change === 'account') latest = { ...latest, userId: 'member-b' };
    if (change === 'workspace') latest = { ...latest, workspaceId: 'workspace-b' };
    if (change === 'url') location = 'workspace-b';
    assert.equal(source.current(), false);
    await assert.rejects(source.read(new AbortController().signal), { name: 'AbortError' });
    assert.equal(requests, 0);
  }
});

for (const switchBeforeHandshake of [true, false]) {
  test(
    switchBeforeHandshake
      ? 'a changed cookie between the initial bootstrap and events cannot open another member’s stream'
      : 'a matching handshake needs one bootstrap and a reconnect remains bound to the original user',
    { timeout: 5000 },
    async (t) => {
      const origin = 'http://localhost';
      Object.defineProperty(globalThis, 'document', {
        value: { baseURI: origin },
        configurable: true,
      });
      t.after(() => Reflect.deleteProperty(globalThis, 'document'));
      let cookieUser = identity.userId;
      let bootstrapCount = 0;
      let incoming!: ReadableStreamDefaultController<Uint8Array>;
      const streamRequests: Headers[] = [];
      const source = createWorkspaceSnapshotSource({
        ...identity,
        identity: () => identity,
        locationWorkspace: () => identity.workspaceId,
        fetch: async (input, init) => {
          const url = new URL(String(input), origin);
          const headers = new Headers(init?.headers);
          if (url.pathname.endsWith('/bootstrap')) {
            bootstrapCount++;
            return json({ ...snapshot(), messages: [] });
          }
          assert.equal(url.href, origin + '/api/workspaces/workspace-a/events');
          assert.equal(init?.credentials, 'same-origin');
          assert.equal(init?.mode, 'same-origin');
          assert.equal(init?.redirect, 'error');
          assert.equal(headers.get('Accept'), 'text/event-stream');
          streamRequests.push(headers);
          if (headers.get('X-OpenBot-Expected-User') !== cookieUser) return json({}, 403);
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                incoming = controller;
              },
            }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          );
        },
      });
      const phases: string[] = [];
      const sync = createWorkspaceSync({
        fetch: source.read,
        snapshot() {},
        message() {},
        status: ({ phase }) => phases.push(phase),
      });
      t.after(() => sync.stop());
      await sync.refresh();
      if (switchBeforeHandshake) cookieUser = 'member-b';
      const stream = source.openEvents();
      t.after(() => stream.close());
      const received: string[] = [];
      const firstMessage = deferred<void>();
      const denied = deferred<void>();
      stream.onopen = () => sync.opened();
      stream.addEventListener('sync', (event) => {
        received.push(event.type);
        sync.handshake(JSON.parse(event.data));
      });
      stream.addEventListener('message', (event) => {
        received.push(event.type);
        sync.event('message', event.lastEventId, JSON.parse(event.data));
        firstMessage.resolve();
      });
      stream.addEventListener('run-activity', (event) => received.push(event.type));
      stream.onerror = () => {
        sync.disconnected();
        if (stream.readyState === stream.CLOSED) denied.resolve();
      };
      if (!switchBeforeHandshake) {
        incoming.enqueue(
          new TextEncoder().encode(
            [
              'retry: 10',
              'event: sync',
              'data: {"epoch":"server","revision":1}',
              '',
              'event: run-activity',
              'data: {}',
              '',
              'event: message',
              'id: server:2',
              'data: {"id":"first"}',
              '',
              '',
            ].join('\n'),
          ),
        );
        await firstMessage.promise;
        assert.equal(phases.at(-1), 'online');
        cookieUser = 'member-b';
        incoming.close();
      }
      await denied.promise;
      assert.deepEqual(received, switchBeforeHandshake ? [] : ['sync', 'run-activity', 'message']);
      assert.equal(streamRequests.length, switchBeforeHandshake ? 1 : 2);
      for (const headers of streamRequests)
        assert.equal(headers.get('X-OpenBot-Expected-User'), identity.userId);
      if (!switchBeforeHandshake) assert.equal(streamRequests[1].get('Last-Event-ID'), 'server:2');
      assert.equal(bootstrapCount, 1);
      assert.equal(phases.at(-1), 'offline');
    },
  );
}

test('identity is checked after response headers and after body parsing, without late auth effects', async () => {
  for (const phase of ['headers', 'body'])
    for (const change of ['account', 'workspace', 'url']) {
      let latest = { ...identity },
        location = identity.workspaceId,
        notices = 0;
      const response = deferred<Response>(),
        body = deferred<Bootstrap>();
      const source = createWorkspaceSnapshotSource({
        ...identity,
        identity: () => latest,
        locationWorkspace: () => location,
        onAuthFailure: () => {
          notices++;
        },
        fetch: async () =>
          phase === 'headers'
            ? response.promise
            : ({ ok: true, status: 200, json: () => body.promise } as Response),
      });
      const reading = source.read(new AbortController().signal);
      await new Promise((done) => setImmediate(done));
      if (change === 'account') latest = { ...latest, userId: 'member-b' };
      if (change === 'workspace') latest = { ...latest, workspaceId: 'workspace-b' };
      if (change === 'url') location = 'workspace-b';
      response.resolve(json({ error: 'new cookie account' }, 403));
      body.resolve(snapshot('other-private'));
      await assert.rejects(reading, { name: 'AbortError' });
      assert.equal(notices, 0, `${phase}/${change}`);
    }
});

test('another login changing only cookies receives the old fixed expected user and cannot publish its private preferences', async () => {
  const statuses: number[] = [],
    rendered: Bootstrap[] = [];
  let requests = 0;
  const source = createWorkspaceSnapshotSource({
    ...identity,
    identity: () => identity,
    locationWorkspace: () => identity.workspaceId,
    onAuthFailure: (status) => statuses.push(status),
    fetch: async (_url, init) => {
      requests++;
      const actualCookieUser = 'member-b',
        expected = new Headers(init?.headers).get('X-OpenBot-Expected-User');
      assert.equal(expected, 'owner-a');
      return String(expected) !== actualCookieUser
        ? json({ error: '当前登录账户已变化' }, 403)
        : json(snapshot('member-private'));
    },
  });
  const scheduled: Array<() => void> = [];
  const sync = createWorkspaceSync({
    fetch: source.read,
    snapshot: (value) => rendered.push(value),
    message() {},
    status() {},
    schedule: (fn) => {
      scheduled.push(fn);
      return scheduled.length as unknown as ReturnType<typeof setTimeout>;
    },
    cancel() {},
  });
  try {
    await sync.refresh();
    assert.equal(requests, 1);
    assert.deepEqual(statuses, [403]);
    assert.equal(rendered.length, 0);
  } finally {
    sync.stop();
  }
});

test('synchronization cancellation prevents both initial fetch and late successful snapshots', async () => {
  let calls = 0;
  const pending = deferred<Response>();
  const source = createWorkspaceSnapshotSource({
    ...identity,
    identity: () => identity,
    locationWorkspace: () => identity.workspaceId,
    fetch: async () => {
      calls++;
      return pending.promise;
    },
  });
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(source.read(aborted.signal), { name: 'AbortError' });
  assert.equal(calls, 0);
  const active = new AbortController(),
    reading = source.read(active.signal);
  active.abort();
  pending.resolve(json(snapshot()));
  await assert.rejects(reading, { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('legacy remains unscoped without an account header and authentication failures keep their explicit status', async () => {
  const statuses: number[] = [];
  for (const status of [200, 401, 403]) {
    const source = createWorkspaceSnapshotSource({
      identity: () => ({}),
      locationWorkspace: () => undefined,
      onAuthFailure: (value) => statuses.push(value),
      fetch: async (url, init) => {
        assert.equal(url, '/api/bootstrap');
        assert.equal(new Headers(init?.headers).has('X-OpenBot-Expected-User'), false);
        return json(status === 200 ? snapshot() : { error: 'identity unavailable' }, status);
      },
    });
    if (status === 200)
      assert.deepEqual(await source.read(new AbortController().signal), snapshot());
    else
      await assert.rejects(
        source.read(new AbortController().signal),
        (error: unknown) => error instanceof ApiError && error.status === status,
      );
  }
  assert.deepEqual(statuses, [401, 403]);
});
