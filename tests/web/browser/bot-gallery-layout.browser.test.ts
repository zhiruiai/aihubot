import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium, type Locator } from 'playwright-core';
import catalog from '../../../shared/bot-starter-templates.json';
import type { BotTemplateSummary } from '../../../shared/bot-templates';

const origin = 'https://bot-gallery-layout.example.test';
const total = Object.keys(catalog).length - 2;
const pageCount = Math.ceil(total / 4);

async function bounds(locator: Locator) {
  const box = await locator.boundingBox();
  assert.ok(box);
  return box;
}

test(
  'Bot gallery pages and preview actions stay reachable without overlapping cards at desktop and mobile sizes',
  { skip: process.env.OPENBOT_BROWSER_TEST !== '1', timeout: 60000 },
  async (t) => {
    const { outputFiles } = await build({
      stdin: {
        contents: `
          import './web/src/styles.css';
          import './web/src/theme.css';
          import { createRoot } from 'react-dom/client';
          import { TemplateLibrary } from './web/src/components/templates/TemplateLibrary';
          import { initializeLanguage } from './web/src/i18n';
          initializeLanguage().setLanguage('zh-CN');
          const scope = {
            ticket: () => 1,
            current: () => true,
            request: async (path, method, body) => {
              if (path === '/bot-templates') return [];
              if (method !== 'POST' || body.locale !== 'zh-CN') throw Error('Invalid system request');
              const id = path.split('/').pop();
              return { systemBot: id, agentId: id, conversationId: 'chat-'+id,
                agent: { id, name: id, role: 'Fixture role', systemBot: id },
                conversation: { id: 'chat-'+id, title: id, agentIds: [id], isGroup: false }};
            }
          };
          createRoot(document.getElementById('root')).render(
            <TemplateLibrary owner scope={scope} onClose={() => {}} onSystemBotOpen={(receipt) => {
              document.getElementById('root').dataset.opened = receipt.conversation.id;
            }} onOpenPublic={(path) => { document.getElementById('root').dataset.template = path; }} />
          );
        `,
        resolveDir: process.cwd(),
        loader: 'tsx',
      },
      loader: { '.woff2': 'dataurl' },
      bundle: true,
      write: false,
      outdir: 'fixture',
      format: 'iife',
      jsx: 'automatic',
      platform: 'browser',
      define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
      logLevel: 'silent',
    });
    const script = outputFiles.find(({ path }) => path.endsWith('.js'))!.text;
    const style = outputFiles.find(({ path }) => path.endsWith('.css'))!.text;
    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_EXECUTABLE,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ locale: 'zh-CN' });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    let published: BotTemplateSummary[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${style}</style><div id="root"></div><script src="/fixture.js"></script>`,
        });
      if (url.pathname === '/api/bot-template-gallery') return route.fulfill({ json: published });
      assert.equal(url.pathname, '/fixture.js');
      return route.fulfill({ contentType: 'text/javascript', body: script });
    });
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 960, height: 720 },
      { width: 390, height: 844 },
      { width: 320, height: 560 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(origin);
      const dialog = page.getByRole('dialog', { name: 'Bot 广场' });
      const system = dialog.getByRole('region', { name: '系统 Bot' });
      assert.equal(await system.locator('article').count(), 3);
      assert.equal(await system.getByRole('button', { name: '打开技能助理的对话' }).count(), 1);
      const open = system.getByRole('button', { name: '打开招聘助理的对话' });
      await open.click();
      await page.waitForFunction(
        () => document.getElementById('root')?.dataset.opened === 'chat-recruiter',
      );
      assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
      await dialog.getByRole('tab', { name: 'aihubot 原创', exact: true }).click();
      const cards = dialog.locator('.starter-card');
      await cards.first().waitFor();
      const header = await bounds(dialog.locator('.modal-header'));
      const seen = new Set<string>();
      for (let index = 0; index < pageCount; index++) {
        assert.equal(await cards.count(), Math.min(4, total - index * 4));
        for (const name of await cards.locator('strong').allTextContents()) seen.add(name);
        await cards.last().click();
        const preview = dialog.locator('.starter-selected');
        await preview.waitFor();
        if (viewport.width <= 760) {
          const action = dialog.getByRole('button', { name: '直接使用', exact: true });
          const install = await bounds(action);
          assert.ok(
            install.y >= 0 && install.y + install.height <= viewport.height,
            `Primary action is visible after choosing a Bot at ${viewport.width}×${viewport.height}, page ${index + 1}: ${JSON.stringify(install)}`,
          );
          assert.ok(
            await action.evaluate((button) => {
              const box = button.getBoundingClientRect();
              return button.contains(
                document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
              );
            }),
            'The install action is uncovered immediately after selection',
          );
        }
        const pagination = await bounds(dialog.locator('.starter-pagination'));
        const lastCard = await bounds(cards.last());
        assert.ok(lastCard.y + lastCard.height <= pagination.y + 1, 'cards stop before pagination');
        if (viewport.width > 760) {
          const notice = await bounds(dialog.locator('.starter-notice'));
          assert.ok(pagination.y + pagination.height <= notice.y, 'pagination stops before footer');
          const grid = await dialog.locator('.starter-grid').evaluate((el) => ({
            content: el.scrollHeight,
            viewport: el.clientHeight,
          }));
          assert.ok(
            grid.content <= grid.viewport + 1,
            `The results fit at ${viewport.width}×${viewport.height}, page ${index + 1} (${grid.content}/${grid.viewport}px)`,
          );
        } else {
          const panel = await bounds(preview);
          assert.ok(
            panel.y >= pagination.y + pagination.height,
            'mobile preview follows pagination',
          );
          assert.equal(
            await preview
              .locator('.starter-selected-scroll')
              .evaluate((el) => getComputedStyle(el).overflowY),
            'visible',
            'mobile content uses the catalog scroll region',
          );
        }
        await dialog.getByRole('button', { name: '直接使用', exact: true }).click({ trial: true });
        await dialog
          .getByRole('button', { name: '使用模板并编辑', exact: true })
          .click({ trial: true });
        assert.deepEqual(await bounds(dialog.locator('.modal-header')), header);
        const next = dialog.getByRole('button', { name: '下一页 Bot', exact: true });
        if (index + 1 < pageCount) await next.click();
        else assert.equal(await next.isDisabled(), true);
      }
      assert.equal(seen.size, total, 'all shipped Bot templates are reachable through real clicks');
      await dialog.getByRole('button', { name: '上一页 Bot', exact: true }).click();
      const category = dialog.getByRole('combobox', { name: '模板分类' });
      assert.equal(await category.locator('option[value="企业协作"]').count(), 1);
      await category.selectOption('企业协作');
      assert.equal(await cards.count(), 3);
      assert.equal(await dialog.locator('.starter-pagination').count(), 0);
      await category.selectOption('');
      await dialog.getByRole('searchbox').fill('研究员');
      assert.equal(await cards.count(), 1);
      await cards.first().press('Enter');
      await page.keyboard.press('Tab');
      const install = dialog.getByRole('button', { name: '直接使用', exact: true });
      assert.equal(await install.evaluate((node) => document.activeElement === node), true);
      const summary = dialog
        .locator('.starter-selected .template-detail')
        .first()
        .locator('summary');
      await summary.click();
      await dialog.getByRole('button', { name: '直接使用', exact: true }).click({ trial: true });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));

      const publishedTab = dialog.getByRole('tab', { name: '用户发布' });
      const savedTab = dialog.getByRole('tab', { name: '我的模板' });
      const search = dialog.getByRole('searchbox', { name: '搜索模板' });
      await publishedTab.click();
      await dialog.getByRole('heading', { name: '暂无已发布模板' }).waitFor();
      const collectionBounds = await bounds(dialog);
      await search.fill('未匹配的关键词');
      await dialog.getByRole('heading', { name: '没有匹配的模板' }).waitFor();
      await savedTab.click();
      await dialog.getByRole('heading', { name: '暂无已保存模板' }).waitFor();
      assert.equal(await search.inputValue(), '');
      assert.deepEqual(await bounds(dialog), collectionBounds);
      await publishedTab.click();
      assert.equal(await search.inputValue(), '未匹配的关键词');
      await dialog.getByRole('button', { name: '清除搜索' }).click();
      assert.equal(await search.inputValue(), '');
      await dialog.getByRole('button', { name: '浏览原创模板' }).click();
      assert.equal(
        await dialog.getByRole('tab', { name: 'aihubot 原创' }).getAttribute('aria-selected'),
        'true',
      );
      assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    }

    const dialog = page.getByRole('dialog', { name: 'Bot 广场' });
    published = Array.from({ length: 12 }, (_, index) => ({
      token: String(index).padStart(43, 'a'),
      name: `用户资料核对助手 ${index + 1}`,
      role: '核对业务资料、查找证据并记录需要修正的条目',
      description: '',
      avatar: 'leaf',
      color: '#1680eb',
      audience: 'public',
      skillCount: 3,
      routineCount: 1,
      publishedAt: '2026-11-10T00:00:00Z',
    }));
    await dialog.getByRole('tab', { name: '用户发布' }).click();
    const toolbar = dialog.getByRole('searchbox', { name: '搜索模板' });
    const toolbarBounds = await bounds(toolbar);
    const lastTemplate = dialog.getByRole('link', { name: /^用户资料核对助手 12 / });
    await lastTemplate.click();
    assert.deepEqual(await bounds(toolbar), toolbarBounds);
    assert.equal(
      await page.locator('#root').getAttribute('data-template'),
      `/templates/${published.at(-1)?.token}`,
    );
    assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    assert.deepEqual(errors, []);
  },
);
