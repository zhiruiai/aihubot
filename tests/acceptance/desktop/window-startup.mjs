import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import sharp from 'sharp';
import languageCatalog from '../../../desktop/ui/i18n.js';
import { clientEnvironment } from '../../../scripts/run-client.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));

async function verifyInterfaceFont(setup, hasCaption) {
  const faces = await setup.evaluate(async () => {
    const loaded = await globalThis.document.fonts.ready;
    return [...loaded]
      .filter((face) => face.family === 'Alibaba PuHuiTi 3.0' && face.status === 'loaded')
      .map((face) => face.weight)
      .sort();
  });
  assert.deepEqual(faces, ['400', '600'], 'The regular and semibold interface fonts must load');
  const selectors = [
    ['h1', 'AlibabaPuHuiTi_3_75_SemiBold'],
    ['.intro', 'AlibabaPuHuiTi_3_55_Regular'],
  ];
  if (hasCaption) selectors.push(['.window-caption', 'AlibabaPuHuiTi_3_75_SemiBold']);
  const session = await setup.context().newCDPSession(setup);
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument');
    for (const [selector, postScriptName] of selectors) {
      const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
      assert.ok(
        fonts.length &&
          fonts.every(
            (font) =>
              font.isCustomFont && font.glyphCount > 0 && font.postScriptName === postScriptName,
          ),
        `${selector} rendered with ${JSON.stringify(fonts)}`,
      );
    }
  } finally {
    await session.detach();
  }
}

async function captureClientArea(application, setup, destination) {
  // The hosted Windows and X11 desktops have different default screen sizes.
  const size = { width: 960, height: 640 };
  await application.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(width, height);
  }, size);
  await setup.waitForFunction(
    ({ width, height }) => globalThis.innerWidth === width && globalThis.innerHeight === height,
    size,
  );
  const language = setup.locator('#client-language');
  await language.selectOption('zh-CN');
  await setup.locator('html[lang="zh-CN"]').waitFor({ state: 'attached' });
  await setup.evaluate(() => globalThis.document.fonts.ready.then(() => true));
  const png = await setup.screenshot({ path: destination, animations: 'disabled', scale: 'css' });
  const clientImage = sharp(png);
  const { width, height } = await clientImage.metadata();
  assert.deepEqual({ width, height }, size);
  const { channels } = await clientImage.removeAlpha().stats();
  assert.ok(
    channels.some(({ stdev }) => stdev > 10),
    'The client area capture was blank',
  );
  await language.selectOption('en');
  await setup.locator('html[lang="en"]').waitFor({ state: 'attached' });
}

async function verifyCaptionColors(application, setup) {
  for (const [theme, background] of [
    ['dark', 'rgb(23, 33, 43)'],
    ['light', 'rgb(255, 255, 255)'],
  ]) {
    await application.evaluate(({ nativeTheme }, value) => {
      nativeTheme.themeSource = value;
    }, theme);
    await setup.waitForFunction(
      (color) =>
        globalThis.getComputedStyle(globalThis.document.querySelector('.window-header'))
          .backgroundColor === color,
      background,
    );
  }
}

async function verifyWorkspaceBounds(application, setup, origin) {
  for (const fullScreen of [false, true, false]) {
    await application.evaluate(({ BrowserWindow }, value) => {
      BrowserWindow.getAllWindows()[0].setFullScreen(value);
    }, fullScreen);
    const visible = !fullScreen;
    await setup.locator(`html[data-window-caption="${visible}"]`).waitFor({ state: 'attached' });
    const frame = await application.evaluate(({ BrowserWindow }, url) => {
      const win = BrowserWindow.getAllWindows()[0];
      const workspace = win.contentView.children.find((view) => view.webContents?.getURL() === url);
      return { bounds: workspace.getBounds(), size: win.getContentSize() };
    }, origin + '/');
    const [width, height] = frame.size;
    const y = visible ? 32 : 0;
    assert.deepEqual(frame.bounds, { x: 0, y, width, height: height - y });
    assert.equal(await setup.locator('.window-caption').isVisible(), visible);
  }
}

export async function verifyWindowStartup(
  executablePath,
  expectedVersion,
  expectedName,
  args = [],
) {
  const profile = await mkdtemp(join(tmpdir(), 'pandamate-client-smoke-'));
  let visits = 0;
  let probes = 0;
  let health = 'operations';
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/api/health') {
      probes++;
      if (health === 'redirect') {
        response.writeHead(302, { Location: '/unexpected' }).end();
        return;
      }
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(
        JSON.stringify({
          ok: true,
          architecture: 'platform',
          backend: 'rust',
          ...(health === 'product' ? { runtime: 'pi' } : { surface: 'operations' }),
        }),
      );
    } else if (request.method === 'GET' && request.url === '/') {
      visits++;
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><title>Fixture workspace</title><h1>Fixture workspace</h1>');
    } else if (request.url === '/unexpected') {
      visits++;
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(
          JSON.stringify({ ok: true, runtime: 'pi', architecture: 'platform', backend: 'rust' }),
        );
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  let application;
  try {
    await new Promise((ready, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', ready);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    application = await _electron.launch({
      executablePath,
      args,
      chromiumSandbox: true,
      // Exercise Electron's nativeTheme updates without Playwright forcing a light renderer.
      colorScheme: null,
      timeout: 30_000,
      env: {
        ...clientEnvironment(process.env),
        ...(process.env.XAUTHORITY ? { XAUTHORITY: process.env.XAUTHORITY } : {}),
        OPENBOT_CLIENT_DATA_DIR: profile,
        OPENBOT_CLIENT_URL: origin,
      },
    });
    const setup = await application.firstWindow({ timeout: 15_000 });
    setup.setDefaultTimeout(15_000);
    await setup.waitForURL('openbot-app://setup/');
    await setup.locator('#workspace-url:enabled').waitFor();
    assert.equal(await setup.locator('#workspace-url').inputValue(), origin);
    assert.equal(visits, 0, 'A new profile must wait for explicit connection');
    assert.equal(probes, 0, 'A new profile must wait before probing the suggested address');
    const language = setup.locator('#client-language');
    const hasCaption = ['linux', 'win32'].includes(process.platform);
    for (const locale of ['zh-CN', 'en']) {
      await language.selectOption(locale);
      await setup.locator(`html[lang="${locale}"]`).waitFor({ state: 'attached' });
      const title = await application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getTitle(),
      );
      assert.equal(title, languageCatalog.translate(locale, 'windowTitle'));
      assert.equal(await setup.locator('.window-caption').isVisible(), hasCaption);
      if (hasCaption) assert.equal(await setup.locator('.window-caption').textContent(), title);
      await verifyInterfaceFont(setup, hasCaption);
    }
    if (hasCaption) {
      assert.ok(
        await application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].isVisible(),
        ),
      );
      await verifyCaptionColors(application, setup);
      const safe = await setup.evaluate(() => {
        const { x, width } = navigator.windowControlsOverlay.getTitlebarAreaRect();
        const language = globalThis.document
          .querySelector('.language-label')
          .getBoundingClientRect();
        const caption = globalThis.document
          .querySelector('.window-caption')
          .getBoundingClientRect();
        return width > 0 && caption.left >= x && language.right <= x + width + 1;
      });
      assert.ok(safe, 'Title and language control must clear the native window buttons');
      if (process.env.OPENBOT_WINDOW_SCREENSHOT)
        await captureClientArea(application, setup, process.env.OPENBOT_WINDOW_SCREENSHOT);
    }
    await setup.locator('#connect-button').click();
    await setup
      .getByText('This address did not respond as an aihubot workspace.', { exact: false })
      .waitFor();
    assert.equal(visits, 0, 'The operations listener must not open in the product window');
    assert.equal(probes, 1);
    health = 'redirect';
    await setup.locator('#connect-button').click();
    await setup.getByText('This workspace could not be reached.', { exact: false }).waitFor();
    assert.equal(visits, 0, 'The health probe must not follow redirects');
    assert.equal(probes, 2);
    health = 'product';
    await setup.locator('#connect-button').click();
    await setup.locator('#workspace-setup[hidden]').waitFor({ state: 'attached' });
    const connected = await application.evaluate(
      async ({ app, BrowserWindow, webContents }, origin) => {
        const view = webContents.getAllWebContents().find((item) => item.getURL() === origin + '/');
        return {
          name: app.getName(),
          title: BrowserWindow.getAllWindows()[0].getTitle(),
          packaged: app.isPackaged && app.getAppPath().endsWith('app.asar'),
          platform: process.platform,
          arch: process.arch,
          workspace: await view?.executeJavaScript('document.querySelector("h1")?.textContent'),
          version: await view?.executeJavaScript('window.openbotVersion?.getVersion()'),
        };
      },
      origin,
    );
    assert.deepEqual(connected, {
      name: expectedName,
      title: languageCatalog.translate('en', 'windowTitle'),
      packaged: args.length === 0,
      platform: process.platform,
      arch: process.arch,
      workspace: 'Fixture workspace',
      version: expectedVersion,
    });
    assert.equal(visits, 1, 'Only the explicitly requested workspace should be loaded');
    assert.equal(probes, 3, 'Retry must verify the service again');
    if (hasCaption) await verifyWorkspaceBounds(application, setup, origin);
  } finally {
    try {
      await application?.close();
    } finally {
      if (server.listening) {
        const closed = new Promise((done) => server.close(done));
        server.closeAllConnections();
        await closed;
      }
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}

if (import.meta.main) {
  const { default: electron } = await import('electron');
  const { default: manifest } = await import('../../../desktop/package.json', {
    with: { type: 'json' },
  });
  await verifyWindowStartup(electron, manifest.version, manifest.productName, [
    join(root, 'desktop'),
  ]);
}
