import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

test('local command receipts collapse to one row while pending approval and recovery stay visible', async (t) => {
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const origin = 'https://local-shell-card.example.test';
  const agentId = 'fixture-bot';
  const userId = 'fixture-user';
  const action = {
    id: 'fixture-action',
    type: 'local_shell',
    status: 'pending',
    agentId,
    conversationId: 'fixture-chat',
    requester: { userId },
    payload: { command: 'printf "fixture"\n# second command line', path: 'fixture/workspace' },
    createdAt: '2026-11-05T03:00:00Z',
  };
  const bundle = await build({
    stdin: {
      contents: `
        import './web/src/styles.css';
        import './web/src/theme.css';
        import { createRoot } from 'react-dom/client';
        import { ComputerRecord } from './web/src/components/ChatComputerCard';
        import { initializeLanguage } from './web/src/i18n';
        const action = ${JSON.stringify(action)};
        const locale = location.search === '?en' ? 'en' : 'zh-CN';
        initializeLanguage().setLanguage(locale);
        if (locale === 'en') document.documentElement.dataset.theme = 'dark';
        const root = createRoot(document.getElementById('root'));
        window.showReceipt = function(state = 'pending') {
          const info = ['automatic','running'].includes(state)
            ? { authorization: { mode: 'full', scope: 'current-user-current-computer', grantedAt: action.createdAt } }
            : state === 'done' ? { result: { exitCode: 7, stdout: 'Fixture stdout', stderr: 'Fixture stderr' } } : {};
          root.render(<main style={{padding:'12px',maxWidth:'560px'}}>
            <ComputerRecord message={{id:'fixture-message',role:'assistant',kind:'computer',content:'',
              status:state === 'interrupted' ? 'error' : 'done',agentId:action.agentId,
              conversationId:action.conversationId,createdAt:action.createdAt,
              metadata:{action:{...action,...info,status:['automatic','interrupted'].includes(state) ? 'pending' : state}}}}
              userId="${userId}" workspaceId="${workspaceId}" owner onChanged={async () => {}}
              onOpenCurrentComputer={() => { document.body.dataset.opened = 'true'; }} />
          </main>);
        };
        window.showReceipt();
      `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    outdir: 'fixture-dist',
    format: 'iife',
    jsx: 'automatic',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    logLevel: 'silent',
  });
  const script = bundle.outputFiles.find((file) => file.path.endsWith('.js'))!.text;
  const style = bundle.outputFiles.find((file) => file.path.endsWith('.css'))!.text;
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 620 } });
  page.setDefaultTimeout(5000);
  const writes: string[] = [];
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.isNavigationRequest() && url.origin === origin)
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>${style}</style><div id="root"></div><script src="/fixture.js"></script>`,
      });
    if (url.pathname === '/fixture.js')
      return route.fulfill({ contentType: 'text/javascript', body: script });
    if (url.pathname.endsWith('/actions')) return route.fulfill({ json: [action] });
    if (url.pathname.endsWith('/approve') && request.method() === 'POST') writes.push(url.pathname);
    return route.abort();
  });
  const show = (state: string) =>
    page.evaluate((state) => (window as any).showReceipt(state), state);
  const summary = page.locator('summary.local-shell-summary');
  const command = page.locator('.remote-shell-details pre');
  const result = page.locator('.remote-shell-result-body');
  await page.goto(`${origin}/w/${workspaceId}`);
  await command.waitFor();
  assert.match(await page.locator('.remote-shell-scope').innerText(), /当前系统用户权限/);
  assert.equal(await summary.count(), 0);
  const allow = page.getByRole('button', { name: '允许一次' });
  await allow.click();
  const refresh = page.getByRole('button', { name: '刷新审批状态' });
  await refresh.waitFor();
  assert.equal(await allow.isDisabled(), true);
  assert.equal(await command.isVisible(), true);
  await refresh.click();
  await refresh.waitFor({ state: 'hidden' });
  assert.equal(writes.length, 1);
  await show('interrupted');
  await allow.waitFor({ state: 'hidden' });
  assert.equal(await command.isVisible(), true);
  assert.equal(await summary.count(), 0);

  await show('automatic');
  await summary.waitFor();
  assert.match(await summary.innerText(), /正在启动/);
  assert.equal(await command.isVisible(), false);
  await show('running');
  await summary.getByRole('status').getByText('进行中').waitFor();
  await show('done');
  await summary.getByRole('status').getByText('执行失败 · 退出码 7').waitFor();
  const checkBounds = () =>
    summary.evaluate((node) => {
      const { x, right, height } = node.getBoundingClientRect();
      return (
        x >= 0 &&
        right <= window.innerWidth &&
        height <= 46 &&
        document.documentElement.scrollWidth <= window.innerWidth
      );
    });
  assert.equal(await checkBounds(), true);
  assert.equal(await result.isVisible(), false);
  await summary.press('Enter');
  await result.getByText('Fixture stderr').waitFor();
  assert.equal(await command.innerText(), action.payload.command);
  assert.equal(await page.locator('.local-shell-record details').count(), 0);
  await page.getByRole('button', { name: '打开当前电脑' }).click();
  assert.equal(await page.locator('body').getAttribute('data-opened'), 'true');
  await summary.press('Space');
  assert.equal(await result.isVisible(), false);

  await page.goto(`${origin}/w/${workspaceId}?en`);
  await page.getByRole('button', { name: 'Allow once' }).waitFor();
  await show('done');
  await summary.getByText('Details').waitFor();
  assert.equal(await checkBounds(), true);
  await summary.click();
  await page.getByRole('button', { name: 'Open current computer' }).waitFor();
  assert.match(await page.locator('.remote-shell-scope').innerText(), /current OS user/);
});
