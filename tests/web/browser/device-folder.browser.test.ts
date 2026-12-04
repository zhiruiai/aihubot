import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

test('shared desktop file grant is visible to members and its scope and status follow account changes', async (t) => {
  const files = await build({
    stdin: {
      contents: `
      import {createRoot} from 'react-dom/client';
      import {useState} from 'react';
      import {DeviceFolderSettings} from './web/src/components/computer/DeviceFolderSettings';
      import {initializeLanguage} from './web/src/i18n';
      initializeLanguage().setLanguage('zh-CN');
      function App(){const [user,set]=useState('Alice');return <><DeviceFolderSettings session={{authenticated:true,user:{id:user,status:'active'},workspaces:[
        {id:'team-one',kind:'team',role:'member',status:'active'},
        {id:'wrong-owner',kind:'personal',role:'member',status:'active'},
        {id:'private-'+user,kind:'personal',role:'owner',status:'active'}
      ]}}/><button onClick={()=>set('Bob')}>Switch user</button></>}
      createRoot(document.getElementById('test')).render(<App/>);
    `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    outdir: 'fixture',
    format: 'iife',
    jsx: 'automatic',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    logLevel: 'silent',
  });
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  await page.route('https://workspace.example/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="test"></div>',
    }),
  );
  async function render() {
    await page.goto('https://workspace.example/');
    await page.addStyleTag({
      content: files.outputFiles.find((f) => f.path.endsWith('.css'))!.text,
    });
    await page.addScriptTag({
      content: files.outputFiles.find((f) => f.path.endsWith('.js'))!.text,
    });
  }
  await render();
  await page.getByText('Switch user').waitFor();
  assert.equal(await page.getByRole('button', { name: '让我的 Bot 使用这台电脑' }).count(), 0);
  const calls: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.exposeFunction('recordFolderAction', (s: string) => calls.push(s));
  await page.addInitScript(`
    const folderStatuses=new Map();
    window.openbotDeviceFolder={
      status:async ({expectedUser})=>folderStatuses.get(expectedUser)||{state:'off'},
      resume:async()=>({state:'off'}),
      async enable({workspaceId,expectedUser}){
        await window.recordFolderAction('enable '+workspaceId+' '+expectedUser);
        const next={state:'online',folder:expectedUser+' 教案'};
        folderStatuses.set(expectedUser,next);return next;
      },
      async disable({workspaceId,expectedUser}){
        await window.recordFolderAction('disable '+workspaceId+' '+expectedUser);
        folderStatuses.delete(expectedUser);return {state:'off'};
      }
    };`);
  await render();
  await page.getByText('Switch user').waitFor();
  assert.deepEqual(errors, []);
  assert.equal(
    await page.evaluate(() => typeof window.openbotDeviceFolder),
    'object',
    await page.locator('body').innerText(),
  );
  const enable = page.getByRole('button', { name: '让我的 Bot 使用这台电脑' });
  await enable.click();
  await page.getByRole('status').getByText('Alice 教案').waitFor();
  await page.getByRole('button', { name: 'Switch user' }).click();
  await enable.waitFor();
  assert.equal(await page.getByText('Alice 教案').count(), 0);
  await enable.click();
  await page.getByRole('status').getByText('Bob 教案').waitFor();
  await page.getByRole('button', { name: '停止授权' }).click();
  await enable.waitFor();
  assert.deepEqual(calls, [
    'enable private-Alice Alice',
    'enable private-Bob Bob',
    'disable private-Bob Bob',
  ]);
  assert.equal(await page.locator('input').count(), 0);
});

test('cold starts in a team or someone else’s group resume only the signed-in member’s personal grant', async (t) => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const home = new URL(await workspaceViewportFixture(page));
  const personal = home.pathname.split('/')[2],
    team = '22222222-2222-4222-8222-222222222222';
  const owner = '44444444-4444-4444-8444-444444444444';
  const session = {
    authenticated: true,
    user: { id: owner, status: 'active', name: 'Teacher', email: 'teacher@example.test' },
    workspaces: [
      { id: team, kind: 'team', role: 'member', status: 'active', name: 'Teachers' },
      {
        id: personal,
        kind: 'personal',
        role: 'owner',
        status: 'active',
        name: 'Teaching materials',
      },
    ],
  };
  await page.route(home.origin + '/api/account/session', (route) =>
    route.fulfill({ json: session }),
  );
  await page.addInitScript(
    `window.openbotDeviceFolder={resume:async(scope)=>{document.documentElement.dataset.folderOwner=scope.expectedUser;document.documentElement.dataset.folderWorkspace=scope.workspaceId;return {state:'off'};}};`,
  );
  for (const path of ['/w/' + team, '/group/' + team + '/33333333-3333-4333-8333-333333333333']) {
    await page.goto(home.origin + path);
    await page.locator('html[data-folder-workspace]').waitFor({ timeout: 8000 });
    assert.equal(await page.locator('html').getAttribute('data-folder-workspace'), personal);
    assert.equal(await page.locator('html').getAttribute('data-folder-owner'), owner);
  }
});
