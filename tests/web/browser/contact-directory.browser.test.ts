import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const origin = 'https://contact-directory.example.test';
const groupPath = '/group/workspace/direct-chat';
const fixture = `
  import './web/src/theme.css';
  import './web/src/styles.css';
  import { createRoot } from 'react-dom/client';
  import { initializeLanguage } from './web/src/i18n';
  import { ContactDirectoryDialog } from './web/src/components/ContactDirectoryDialog';
  initializeLanguage().setLanguage('en');
  createRoot(document.getElementById('root')).render(<ContactDirectoryDialog
    userId="me" onClose={() => {}} onJoin={() => { document.body.dataset.join = 'true'; }} />);
`;

test('contacts stay optional, searchable, and safe to remove', { timeout: 30_000 }, async (t) => {
  const bundle = await build({
    stdin: { contents: fixture, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true,
    write: false,
    outdir: 'fixture-dist',
    format: 'iife',
    jsx: 'automatic',
    platform: 'browser',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  });
  const javascript = bundle.outputFiles.find((file) => file.path.endsWith('.js'))!.text;
  const css = bundle.outputFiles.find((file) => file.path.endsWith('.css'))!.text;
  const executablePath = process.env.CHROME_EXECUTABLE;
  const browser = await chromium
    .launch({ headless: true, executablePath })
    .catch((error: Error) => {
      if (
        executablePath ||
        process.platform !== 'darwin' ||
        !error.message.includes("Executable doesn't exist")
      )
        throw error;
      return chromium.launch({
        headless: true,
        executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      });
    });
  t.after(() => browser.close());

  let enabled = false;
  let contacts = [
    { userId: 'zoe', name: 'Zoe Tran' },
    { userId: 'dan', name: 'Dan Wong' },
    ...Array.from({ length: 25 }, (_, i) => ({ userId: `member-${i}`, name: `Member ${i}` })),
  ];
  let deleteRequests = 0;
  const page = await browser.newPage({ viewport: { width: 375, height: 660 } });
  await page.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    assert.equal(url.origin, origin, 'the fixture uses synthetic data only');
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/fixture.js"></script>`,
      });
    if (url.pathname === '/fixture.js')
      return route.fulfill({ contentType: 'application/javascript', body: javascript });
    if (url.pathname === groupPath)
      return route.fulfill({ contentType: 'text/html', body: '<title>Direct chat</title>' });
    if (!url.pathname.startsWith('/api/account/contacts')) return route.abort();
    assert.equal(request.headers()['x-openbot-expected-user'], 'me');
    if (url.pathname === '/api/account/contacts') {
      if (request.method() === 'PATCH') enabled = request.postDataJSON().enabled;
      return route.fulfill({ json: { enabled, contacts } });
    }
    if (url.pathname === '/api/account/contacts/zoe' && request.method() === 'DELETE') {
      deleteRequests += 1;
      if (deleteRequests === 1) return route.fulfill({ status: 500 });
      contacts = contacts.filter(({ userId }) => userId !== 'zoe');
      return route.fulfill({ json: { enabled, contacts } });
    }
    if (url.pathname === '/api/account/contacts/dan/direct' && request.method() === 'POST') {
      return route.fulfill({ json: { workspaceId: 'workspace', conversationId: 'direct-chat' } });
    }
    return route.abort();
  });

  await page.goto(origin);
  const dialog = page.getByRole('dialog', { name: 'Personal contacts' });
  const invite = dialog.getByRole('button', { name: 'Open invitation' });
  await dialog.getByRole('heading', { name: 'Contacts are off' }).waitFor();
  await invite.click();
  assert.equal(await page.locator('body').getAttribute('data-join'), 'true');
  await dialog.getByRole('button', { name: 'Enable contacts' }).click();

  const search = dialog.getByRole('searchbox');
  const zoe = dialog.getByRole('button', { name: 'Message Zoe Tran' });
  const remove = dialog.getByRole('button', { name: 'Remove Zoe Tran from contacts' });
  await zoe.waitFor();
  assert.equal(await remove.count(), 0);
  const list = dialog.getByRole('list');
  assert.equal(await list.evaluate((element) => element.scrollHeight > element.clientHeight), true);
  assert.equal(
    await dialog.evaluate((element) => element.scrollWidth === element.clientWidth),
    true,
  );
  await search.fill('nobody');
  await dialog.getByRole('status').waitFor();
  assert.equal(await zoe.count(), 0);
  await dialog.getByRole('button', { name: 'Clear search' }).click();
  assert.equal(await search.inputValue(), '');

  await dialog.getByRole('button', { name: 'Manage' }).click();
  await search.fill('zoe');
  await remove.click();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  assert.equal(deleteRequests, 0);
  assert.equal(await remove.evaluate((element) => element === document.activeElement), true);
  await remove.click();
  const confirm = dialog.getByRole('button', { name: 'Remove', exact: true });
  await confirm.click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(deleteRequests, 1);
  await zoe.waitFor();
  await confirm.click();
  await zoe.waitFor({ state: 'detached' });
  assert.equal(deleteRequests, 2);

  await dialog.getByRole('button', { name: 'Turn off contacts' }).click();
  await dialog.getByRole('heading', { name: 'Contacts are off' }).waitFor();
  await invite.waitFor();
  await dialog.getByRole('button', { name: 'Enable contacts' }).click();
  await search.fill('dan');
  await dialog.getByRole('button', { name: 'Message Dan Wong' }).click();
  await page.waitForURL(origin + groupPath);
});
