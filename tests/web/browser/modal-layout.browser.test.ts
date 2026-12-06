import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { serveAppProviderMark } from '../fixtures/browser/appProviderMarks';
import { chromium } from 'playwright-core';
import { appProviders } from '../../../web/src/appProviders';

test(
  'synthetic apps and avatar dialogs keep controls reachable within compact viewports',
  { timeout: 75_000 },
  async () => {
    const origin = 'https://modal-layout.example.test';
    const wid = '11111111-1111-4111-8111-111111111111';
    const input = `
    import './web/src/styles.css'; import './web/src/theme.css';
    import { useState } from 'react'; import { createRoot } from 'react-dom/client';
    import { AppsDialog } from './web/src/components/AppsDialog';
    import { Dialog } from './web/src/components/UI';
    import { BotProfileFields } from './web/src/components/BotProfileFields';
    import { botProfileDraft } from './web/src/botProfiles';
    function Fixture() {
      const [mode, setMode] = useState('apps');
      const [draft, setDraft] = useState(() => ({ ...botProfileDraft(), color: '#50755c' }));
      window.openAvatarFixture = () => setMode('avatar');
      const invoke = (name) => () => { document.body.dataset.action = name; };
      return mode === 'apps' ? <AppsDialog workspaceId="${wid}" userId="synthetic-user"
        workspaceName="Synthetic workspace" canManage team={false} computerConnected={false}
        modelConfigured={false} modelLabel="" onFiles={invoke('files')} onComputer={invoke('computer')}
        onSettings={invoke('settings')} onTemplates={invoke('templates')} onClose={invoke('close')} />
        : <Dialog title="Synthetic avatar" className="bot-settings" onClose={invoke('avatar-close')}>
          <form className="dialog-form" data-role-color={draft.color}><BotProfileFields preserveRoleColor draft={draft} onChange={setDraft} />
            {Array.from({length:12}, (_,i) => <p key={i}>Synthetic settings row {i}</p>)}
          </form>
        </Dialog>;
    }
    createRoot(document.getElementById('fixture')).render(<Fixture />);`;
    const bundle = await build({
      stdin: {
        contents: input,
        resolveDir: process.cwd(),
        sourcefile: 'modal-fixture.tsx',
        loader: 'tsx',
      },
      bundle: true,
      write: false,
      outdir: 'fixture-dist',
      format: 'iife',
      jsx: 'automatic',
      platform: 'browser',
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    });
    const script = bundle.outputFiles.find((item) => item.path.endsWith('.js'))!.text;
    const style = bundle.outputFiles.find((item) => item.path.endsWith('.css'))!.text;
    const browser = await chromium.launch({
      headless: true,
      timeout: 10_000,
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 820 } });
      page.setDefaultTimeout(8000);
      let appCount = 0;
      const unexpected: string[] = [];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const mark = url.origin === origin && serveAppProviderMark(route);
        if (mark) return mark;
        if (url.origin === origin && url.pathname === `/w/${wid}`) {
          await route.fulfill({
            contentType: 'text/html',
            body: `<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>${style}</style><div id="fixture"></div><script src="/fixture.js"></script>`,
          });
        } else if (url.origin === origin && url.pathname === '/fixture.js') {
          await route.fulfill({ contentType: 'text/javascript', body: script });
        } else if (
          url.origin === origin &&
          url.pathname === `/api/workspaces/${wid}/apps` &&
          request.method() === 'GET'
        ) {
          await route.fulfill({
            json: Array.from({ length: appCount }, (_, i) => ({
              id: `app-${i}`,
              name: `Synthetic app ${i}`,
              url: `https://external.example/app-${i}`,
              revision: `revision-${i}`,
              authType: 'none',
              status: 'connected',
              hasCredential: false,
              toolCount: 0,
              createdAt: '2026-11-07T00:00:00.000Z',
            })),
          });
        } else {
          unexpected.push(request.method());
          await route.abort();
        }
      });
      const apps = page.locator('.apps-list-dialog');
      const body = apps.locator('.apps-scroll');
      await page.goto(`${origin}/w/${wid}`);
      await apps.locator('.apps-connections-empty').getByText('尚未连接应用').waitFor();
      const desktop = await apps.boundingBox();
      const desktopParts = await apps.evaluate((modal) =>
        [
          ...modal.querySelectorAll(
            '.modal-header, .apps-list-toolbar, .apps-scroll, .provider-grid, .provider-card, .apps-environment',
          ),
        ].map((part) => ({
          name: part.className,
          height: Math.round(part.getBoundingClientRect().height),
          top: Math.round(part.getBoundingClientRect().top),
        })),
      );
      assert.ok(
        desktop && desktop.width >= 800 && desktop.y >= 24 && desktop.y + desktop.height <= 796,
        JSON.stringify({ desktop, desktopParts }),
      );
      const providerRows = apps.locator('.provider-card');
      assert.equal(await providerRows.count(), appProviders.length);
      const [firstRow, secondRow] = await Promise.all([
        providerRows.first().boundingBox(),
        providerRows.nth(1).boundingBox(),
      ]);
      assert.ok(firstRow && secondRow);
      assert.equal(firstRow.y, secondRow.y);
      assert.ok(secondRow.x >= firstRow.x + firstRow.width);
      const providerHelp = providerRows.first().getByRole('link');
      assert.equal(await providerHelp.getAttribute('href'), appProviders[0].documentation);
      assert.equal(await providerHelp.getAttribute('target'), '_blank');
      assert.equal(await apps.getByRole('heading', { name: '推荐应用' }).count(), 1);
      await apps.getByRole('button', { name: '已连接 0' }).click();
      assert.equal(await providerRows.count(), 0);
      await apps.getByRole('button', { name: '全部', exact: true }).click();
      await apps.getByRole('button', { name: 'Bot 模板库' }).click();
      assert.equal(await page.locator('body').getAttribute('data-action'), 'templates');
      const brandImages = apps.locator('.provider-mark img');
      assert.equal(await brandImages.count(), 7);
      await brandImages.evaluateAll((images) =>
        Promise.all(images.map((image) => (image as HTMLImageElement).decode())),
      );
      assert.equal(await apps.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
      const lastProvider = providerRows.last();
      await lastProvider.scrollIntoViewIfNeeded();
      const providerBounds = await lastProvider.boundingBox();
      const scrollBounds = await body.boundingBox();
      assert.ok(
        providerBounds &&
          scrollBounds &&
          providerBounds.y >= scrollBounds.y &&
          providerBounds.y + providerBounds.height <= scrollBounds.y + scrollBounds.height + 1,
        JSON.stringify({ providerBounds, scrollBounds }),
      );

      for (const viewport of [
        { width: 740, height: 420 },
        { width: 568, height: 320 },
        { width: 320, height: 330 },
      ]) {
        await page.setViewportSize(viewport);
        const parts = await apps.evaluate((modal) => {
          const scroll = modal.querySelector<HTMLElement>('.apps-scroll')!;
          const rects = [
            modal,
            modal.querySelector('.modal-header'),
            modal.querySelector('input[type=search]'),
            modal.querySelector('.apps-environment'),
            scroll,
          ].map((el) => {
            const rect = el?.getBoundingClientRect();
            return rect ? { top: rect.top, bottom: rect.bottom, height: rect.height } : null;
          });
          return {
            modal: rects[0],
            header: rects[1],
            search: rects[2],
            footer: rects[3],
            scroll: rects[4],
            outerOverflow: modal.scrollHeight - modal.clientHeight,
            contentHeight: scroll.clientHeight,
          };
        });
        assert.ok(parts.contentHeight >= 44, JSON.stringify({ viewport, parts }));
        assert.ok(parts.outerOverflow <= 1, JSON.stringify({ viewport, parts }));
        assert.equal(
          await providerRows.evaluateAll((rows) =>
            rows.some((row) => row.scrollWidth > row.clientWidth),
          ),
          false,
          JSON.stringify({ viewport, parts }),
        );
        for (const name of ['modal', 'header', 'search', 'footer'] as const) {
          const rect = parts[name];
          assert.ok(
            rect && rect.top >= 0 && rect.bottom <= viewport.height,
            JSON.stringify({ viewport, name, parts }),
          );
        }
        const anchors = await Promise.all([
          apps.locator('.modal-header').boundingBox(),
          apps.getByRole('searchbox').boundingBox(),
          apps.locator('.apps-environment').boundingBox(),
        ]);
        await body.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        assert.ok(await body.evaluate((el) => el.scrollTop > 0));
        assert.deepEqual(
          await Promise.all([
            apps.locator('.modal-header').boundingBox(),
            apps.getByRole('searchbox').boundingBox(),
            apps.locator('.apps-environment').boundingBox(),
          ]),
          anchors,
        );
      }

      appCount = 24;
      await page.setViewportSize({ width: 320, height: 550 });
      await page.reload();
      await apps.locator('.integration').last().waitFor({ state: 'attached' });
      assert.equal(await apps.locator('.integration .provider-mark img').count(), 0);
      assert.equal(
        await apps.locator('.integration .provider-status[data-status="connected"]').count(),
        appCount,
      );
      const connectedButton = apps.getByRole('button', { name: '已连接 24' });
      const [counter, close] = await Promise.all([
        connectedButton.boundingBox(),
        apps.locator('.modal-header-actions > .icon-button').boundingBox(),
      ]);
      assert.ok(counter && close && counter.x >= 0 && counter.x + counter.width <= close.x + 1);
      await connectedButton.click();
      assert.equal(await providerRows.count(), 0);
      assert.equal(await apps.locator('.integration').count(), appCount);
      await apps.getByRole('button', { name: '全部', exact: true }).click();
      const mobileScroll = await body.evaluate((el) => ({
        height: el.clientHeight,
        scrollHeight: el.scrollHeight,
        width: el.clientWidth,
        scrollWidth: el.scrollWidth,
      }));
      assert.ok(mobileScroll.scrollHeight > mobileScroll.height, JSON.stringify(mobileScroll));
      assert.ok(mobileScroll.scrollWidth <= mobileScroll.width, JSON.stringify(mobileScroll));
      const header = apps.locator('.modal-header');
      const search = apps.getByRole('searchbox');
      const footer = apps.locator('.apps-environment');
      const anchored = await Promise.all([
        header.boundingBox(),
        search.boundingBox(),
        footer.boundingBox(),
      ]);
      await body.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      assert.ok(await body.evaluate((el) => el.scrollTop > 0));
      assert.deepEqual(
        await Promise.all([header.boundingBox(), search.boundingBox(), footer.boundingBox()]),
        anchored,
      );
      await apps.getByRole('button', { name: '代码', exact: true }).click();
      assert.equal(await body.evaluate((el) => el.scrollTop), 0);
      assert.equal(
        await apps.locator('.provider-card').count(),
        appProviders.filter((provider) => provider.category === 'code').length,
      );
      await search.fill('GitHub');
      assert.deepEqual(await apps.locator('.provider-title strong').allTextContents(), [
        'GitHub',
        'DeepWiki',
      ]);
      await footer.getByRole('button', { name: /工作空间文件/ }).click();
      assert.equal(await page.locator('body').getAttribute('data-action'), 'files');

      await search.fill('Microsoft Learn');
      await apps.getByRole('button', { name: '添加 Microsoft Learn' }).click();
      const add = page.locator('.apps-add-form');
      assert.equal(
        await add.locator('input[type=url]').inputValue(),
        'https://learn.microsoft.com/api/mcp',
      );
      assert.equal(await add.locator('select').inputValue(), 'none');
      assert.equal(await add.getByRole('checkbox').isChecked(), false);
      assert.equal(await add.locator('.primary-button').isDisabled(), true);

      await page.setViewportSize({ width: 320, height: 560 });
      await page.evaluate(() =>
        (window as typeof window & { openAvatarFixture: () => void }).openAvatarFixture(),
      );
      const avatar = page.locator('.bot-settings');
      await avatar.locator('.bot-avatar-disclosure > summary').click();
      const options = avatar.locator('.avatar-picker-options button');
      await options.last().waitFor();
      assert.equal(await options.count(), 6);
      assert.equal(await avatar.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
      await options.last().click();
      assert.equal(await options.last().getAttribute('aria-pressed'), 'true');
      const material = avatar.getByLabel('材质', { exact: true });
      const eyes = avatar.getByLabel('眼睛颜色 HEX', { exact: true });
      await material.selectOption('glass');
      const bodyPicker = avatar.getByLabel('自选身体颜色');
      await bodyPicker.fill('#8411de');
      await avatar.locator('[data-avatar-body-color="#8411de" i]').first().waitFor();
      await avatar.getByRole('button', { name: '还原身体颜色' }).click();
      assert.equal(await avatar.locator('[data-avatar-body-color]').count(), 0);
      assert.equal(await avatar.locator('form').getAttribute('data-role-color'), '#50755c');
      const customEyes = avatar.getByLabel('自选眼睛颜色');
      await customEyes.fill('#16b590');
      assert.equal(await eyes.inputValue(), '#16B590');
      await material.selectOption('');
      assert.equal(await eyes.inputValue(), '#16B590');
      await avatar.getByRole('button', { name: '还原眼睛颜色' }).click();
      assert.equal(await avatar.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
      await avatar.locator(':scope > .modal-body').evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await avatar.locator('.modal-header button').click();
      assert.equal(await page.locator('body').getAttribute('data-action'), 'avatar-close');
      assert.deepEqual(unexpected, []);
    } finally {
      await browser.close();
    }
  },
);
