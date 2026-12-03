'use strict';
const path = require('node:path');

async function bootReview(electron) {
  const { app, BrowserWindow, session } = electron;
  // Never attach the hidden decoder to the user's desktop partition.
  app.enableSandbox();
  app.setActivationPolicy?.('accessory');
  const profile = app.commandLine.getSwitchValue('user-data-dir');
  if (!path.isAbsolute(profile)) throw Error('missing_isolated_profile');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  let win;
  try {
    await app.whenReady();
    const part = session.fromPartition('moon-codec');
    part.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
    part.webRequest.onBeforeRequest((details, reply) =>
      reply({ cancel: !['data:', 'blob:', 'about:'].includes(new URL(details.url).protocol) }),
    );
    win = new BrowserWindow({
      show: false,
      webPreferences: {
        session: part,
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const html =
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; media-src blob:; img-src blob: data:;">';
    await win.loadURL('data:text/html,' + encodeURIComponent(html));
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 28_000_000) throw Error('invalid_media_size');
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const { reviewScript } = app.isPackaged
      ? require('./browser.cjs')
      : require('../../server/workers/lunar-review-worker/browser.cjs');
    const result = await win.webContents.executeJavaScript(
      '(' + reviewScript() + ')(' + JSON.stringify(input) + ')',
    );
    await new Promise((resolve, reject) =>
      process.stdout.write(JSON.stringify(result), (error) => (error ? reject(error) : resolve())),
    );
  } finally {
    win?.destroy();
  }
}
async function runReview(electron) {
  try {
    await bootReview(electron);
    electron.app.exit(0);
  } catch {
    electron.app.exit(1);
  }
}
module.exports = { runReview };
