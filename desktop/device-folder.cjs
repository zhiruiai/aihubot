'use strict';
const { randomUUID } = require('node:crypto');
const {
  constants,
  openSync,
  fstatSync,
  readFileSync,
  closeSync,
  writeFileSync,
  renameSync,
  rmSync,
} = require('node:fs');
const { lstat, realpath } = require('node:fs/promises');
const { homedir } = require('node:os');
const { basename, dirname, isAbsolute, join } = require('node:path');
const { trustedProductSender } = require('./security.cjs');

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
// Abandoned registrations expire after 20s on the shared service.
const restoreConflictRetries = 5;
const restoreConflictDelay = 5000;
const sameScope = (a, b) =>
  a &&
  b &&
  a.origin === b.origin &&
  a.expectedUser === b.expectedUser &&
  a.workspaceId === b.workspaceId;

function readGrant(path) {
  let fd;
  try {
    fd = openSync(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0),
    );
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 16384) return;
    const g = JSON.parse(readFileSync(fd, 'utf8'));
    if (
      g.version === 1 &&
      uuid.test(g.expectedUser) &&
      uuid.test(g.workspaceId) &&
      typeof g.origin === 'string' &&
      typeof g.root === 'string' &&
      isAbsolute(g.root) &&
      typeof g.dev === 'string' &&
      typeof g.ino === 'string'
    )
      return g;
  } catch {
    /* A damaged or missing grant has no authority. */
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

async function folderIdentity(root) {
  if (!isAbsolute(root) || dirname(root) === root || root === homedir()) throw Error();
  const stat = await lstat(root, { bigint: true });
  if (!stat.isDirectory() || (await realpath(root)) !== root) throw Error();
  return { dev: String(stat.dev), ino: String(stat.ino) };
}

async function call(current, scope, path, body, signal) {
  const res = await current.view.webContents.session.fetch(current.origin + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      Origin: current.origin,
      'X-OpenBot-Expected-User': scope.expectedUser,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!res.ok || !res.body || res.redirected) {
    let code;
    if (
      res.status === 409 &&
      path === '/api/account/device-folder/connect' &&
      res.body &&
      !res.redirected
    )
      code = (await readJson(res.body).catch(() => null))?.code;
    else void res.body?.cancel().catch(() => {});
    throw Object.assign(Error(), { status: res.status, code });
  }
  return readJson(res.body);
}

async function readJson(body) {
  const reader = body.getReader(),
    chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 512 * 1024) throw Error();
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function createDeviceFolder({
  dataDir,
  getConnection,
  getWindow,
  foregroundFrame,
  dialog,
  now,
  t,
  execute = (root, task, signal, rootIdentity) =>
    require('./device-files.cjs').executeDeviceFileTask(root, task, signal, rootIdentity),
}) {
  const path = join(dataDir, 'bot-device-folder.json');
  let grant = readGrant(path),
    active,
    opening,
    revision = 0,
    lastError;
  function save(next) {
    if (next) {
      const tmp = path + '.' + randomUUID();
      try {
        writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
        renameSync(tmp, path);
      } finally {
        rmSync(tmp, { force: true });
      }
    } else rmSync(path, { force: true });
    grant = next;
  }
  function stop() {
    revision++;
    const prior = active;
    active = undefined;
    if (!prior) return;
    clearTimeout(prior.timer);
    prior.ctrl.abort();
    // Logout may already have removed the old cookie. The server also expires abandoned leases.
    if (prior.connectionId)
      void call(
        prior.current,
        prior.scope,
        '/api/account/device-folder/disconnect',
        { connectionId: prior.connectionId },
        AbortSignal.timeout(2500),
      ).catch(() => {});
  }
  function bind(current) {
    if (current.managed) return;
    const cookies = current.view.webContents.session.cookies;
    const onCookie = (_event, cookie) => {
      if (!cookie || /^(?:__Host-)?openbot_account$/.test(cookie.name)) {
        stop();
        lastError = undefined;
      }
    };
    cookies.on('changed', onCookie);
    current.healthCheck.signal.addEventListener(
      'abort',
      () => {
        cookies.removeListener('changed', onCookie);
        stop();
        lastError = undefined;
      },
      { once: true },
    );
  }
  function context(event, value) {
    const current = getConnection();
    if (
      !current ||
      current.managed ||
      !trustedProductSender(event, current) ||
      !value ||
      Object.keys(value).sort().join(',') !== 'expectedUser,workspaceId' ||
      !uuid.test(value.expectedUser) ||
      !uuid.test(value.workspaceId)
    )
      throw Error();
    const frame = event.senderFrame;
    const page = new URL(frame.url).pathname;
    const workspacePage = /^\/w\/([a-f0-9-]{36})\/?$/.exec(page);
    if (!workspacePage && !/^\/group\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/?$/.test(page)) throw Error();
    return {
      current,
      routeWorkspace: workspacePage?.[1],
      scope: { origin: current.origin, ...value },
      valid: () =>
        getConnection() === current &&
        trustedProductSender(event, current) &&
        new URL(frame.url).pathname === page,
    };
  }
  async function verify(ctx) {
    const account = await call(
      ctx.current,
      ctx.scope,
      '/api/account/session',
      null,
      ctx.current.healthCheck.signal,
    );
    if (
      !ctx.valid() ||
      !account.authenticated ||
      account.user?.status !== 'active' ||
      account.user?.id !== ctx.scope.expectedUser ||
      !account.workspaces?.some(
        (w) =>
          w.id === ctx.scope.workspaceId &&
          w.kind === 'personal' &&
          w.role === 'owner' &&
          w.status === 'active',
      ) ||
      (ctx.routeWorkspace &&
        !account.workspaces?.some((w) => w.id === ctx.routeWorkspace && w.status === 'active'))
    )
      throw Error();
  }
  function state(scope) {
    if (!sameScope(grant, scope)) return { state: 'off' };
    const connected = active && sameScope(active.scope, scope);
    return {
      state: connected ? (active.reachable ? 'online' : 'retrying') : lastError || 'offline',
      folder: basename(grant.root),
    };
  }
  async function pinnedRoot(link) {
    const pin = await folderIdentity(link.grant.root).catch(() => null);
    if (!pin || pin.dev !== link.grant.dev || pin.ino !== link.grant.ino) {
      if (active === link) {
        stop();
        lastError = 'folderChanged';
      }
      return null;
    }
    return pin;
  }
  async function register(link) {
    const body = await call(
      link.current,
      link.scope,
      '/api/account/device-folder/connect',
      { workspaceId: link.scope.workspaceId },
      link.ctrl.signal,
    );
    if (typeof body.connectionId !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(body.connectionId))
      throw Error();
    link.ctrl.signal.throwIfAborted();
    link.connectionId = body.connectionId;
    link.restoreRetries = 0;
    link.reachable = true;
  }
  function waitForPreviousLease(link, error) {
    if (error.code !== 'DEVICE_FOLDER_IN_USE' || !link.restoreRetries || link.connectionId)
      return false;
    link.restoreRetries--;
    link.timer = setTimeout(() => void pump(link), restoreConflictDelay);
    return true;
  }
  async function perform(link, task, request) {
    if (!uuid.test(task.id)) throw Error();
    if (
      task.requester?.userId !== link.scope.expectedUser ||
      task.requiresConfirmation !== false ||
      !['list', 'read', 'write'].includes(task.operation)
    )
      return { id: task.id, status: 'declined' };
    const started = await request('start', { id: task.id });
    link.ctrl.signal.throwIfAborted();
    if (started.ok !== true) throw Error();
    const pin = await pinnedRoot(link);
    if (!pin) return;
    link.ctrl.signal.throwIfAborted();
    try {
      const result = await execute(
        link.grant.root,
        {
          operation: task.operation,
          path: task.path,
          ...(task.operation === 'write' && { content: task.content }),
        },
        link.ctrl.signal,
        pin,
      );
      return { id: task.id, status: 'done', result };
    } catch {
      return { id: task.id, status: 'failed' };
    }
  }
  async function pump(link) {
    const { scope, current, ctrl } = link;
    const request = (op, body) =>
      call(
        current,
        scope,
        '/api/account/device-folder/' + op,
        { connectionId: link.connectionId, ...body },
        ctrl.signal,
      );
    let delay = 1000;
    try {
      if (!link.connectionId) {
        // A new lease can only resume a saved grant for the same origin, owner and workspace.
        if (grant !== link.grant || getConnection() !== current || !(await pinnedRoot(link)))
          return;
        await register(link);
      }
      if (!link.completion) {
        const { task } = await request('poll', {});
        ctrl.signal.throwIfAborted();
        if (task) link.completion = await perform(link, task, request);
      }
      if (link.completion) {
        ctrl.signal.throwIfAborted();
        await request('complete', link.completion);
        link.completion = undefined;
      }
      link.reachable = true;
    } catch (e) {
      if (active !== link) return;
      if (waitForPreviousLease(link, e)) return;
      if ([401, 403].includes(e.status) || (!link.connectionId && e.status === 409)) {
        stop();
        lastError = e.status === 409 ? 'occupied' : 'offline';
        return;
      }
      if (e.status === 410) {
        // The service restarted or this laptop slept. An old task never crosses into a new lease.
        link.connectionId = undefined;
        link.completion = undefined;
        link.reachable = false;
      } else if (e.status === 409) {
        // This particular job expired or its completion was already accepted.
        link.completion = undefined;
      } else {
        // Retry only the acknowledgement. A lost reply must never replay local file IO.
        link.reachable = false;
        delay = Math.min(15000, Math.max(2000, (link.delay || 1000) * 2));
      }
    }
    if (active === link) {
      link.delay = delay;
      link.timer = setTimeout(() => void pump(link), delay);
    }
  }
  async function connect(ctx, selection, persist, resume) {
    stop();
    const link = {
      ...ctx,
      grant: selection,
      ctrl: new AbortController(),
      reachable: false,
      restoreRetries: resume ? restoreConflictRetries : 0,
    };
    active = link;
    try {
      await register(link);
      if (active !== link || !ctx.valid()) throw Error();
      if (persist) save(selection);
      lastError = undefined;
      link.reachable = true;
      void pump(link);
    } catch (e) {
      if (active === link && waitForPreviousLease(link, e)) return;
      if (active === link && !persist && !link.connectionId && (!e.status || e.status >= 500)) {
        // The user already authorized this folder. Keep trying while the same sign-in is open.
        link.timer = setTimeout(() => void pump(link), 2000);
        return;
      }
      if (active === link) {
        stop();
        lastError = e.status === 409 ? 'occupied' : 'offline';
      }
      if (e.status === 409) throw Error(t('folderOccupied'));
      throw Error(t('folderFailed'));
    }
  }
  async function handle(method, event, value) {
    const ctx = context(event, value);
    const token = ctx.current.deviceFolderInput;
    if (method === 'enable' || method === 'disable') {
      ctx.current.deviceFolderInput = undefined;
      if (
        token?.frame !== event.senderFrame ||
        token.url !== event.senderFrame.url ||
        now() >= token.expiresAt ||
        foregroundFrame(event.sender, ctx.current.origin) !== event.senderFrame
      )
        throw Error(t('folderFailed'));
    }
    const epoch = revision;
    if (method === 'resume' && !sameScope(grant, ctx.scope)) return { state: 'off' };
    if (!(
      active?.current === ctx.current &&
      sameScope(active.scope, ctx.scope) &&
      active.routeWorkspace === ctx.routeWorkspace &&
      ['status', 'disable'].includes(method)
    ))
      await verify(ctx);
    if (epoch !== revision || !ctx.valid()) throw Error(t('folderFailed'));
    if (method === 'status') return state(ctx.scope);
    if (method === 'disable') {
      if (sameScope(grant, ctx.scope)) {
        stop();
        save(undefined);
        lastError = undefined;
      }
      return state(ctx.scope);
    }
    if (active && sameScope(active.scope, ctx.scope)) return state(ctx.scope);
    if (opening) return state(ctx.scope);
    const saved = sameScope(grant, ctx.scope);
    if (method === 'resume' && (!saved || lastError || active)) return state(ctx.scope);
    opening = true;
    try {
      let selection = grant;
      const chooseFolder = !saved || lastError === 'folderChanged';
      if (chooseFolder) {
        if (method !== 'enable') return state(ctx.scope);
        const selected = await dialog.showOpenDialog(getWindow(), {
          title: t('folderChoose', { origin: ctx.scope.origin }),
          buttonLabel: t('folderAllow'),
          properties: ['openDirectory'],
        });
        if (selected.canceled || selected.filePaths.length !== 1) return state(ctx.scope);
        const root = selected.filePaths[0],
          pin = await folderIdentity(root);
        selection = { version: 1, ...ctx.scope, root, ...pin };
      }
      if (epoch !== revision || !ctx.valid()) throw Error();
      await verify(ctx);
      if (epoch !== revision) throw Error();
      await connect(ctx, selection, chooseFolder, method === 'resume');
      return state(ctx.scope);
    } finally {
      opening = false;
    }
  }
  return { bind, handle };
}
module.exports = { createDeviceFolder };
