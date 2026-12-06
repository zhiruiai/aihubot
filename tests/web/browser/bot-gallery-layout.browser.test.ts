import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium, type Locator } from 'playwright-core';
import catalog from '../../../shared/bot-starter-templates.json';
import { starterBotPacks } from '../../../web/src/starterSkillPacks';
import type { BotTemplateSummary } from '../../../shared/bot-templates';

const origin = 'https://bot-gallery-layout.example.test';
const total = Object.keys(catalog).length - 2;

async function bounds(locator: Locator) {
  const box = await locator.boundingBox();
  assert.ok(box);
  return box;
}

test(
  'Bot Gallery shows featured and categorized templates, searches, and installs the chosen Bot across screen sizes',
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
          import { initializeAppearance } from './web/src/appearance';
          initializeAppearance();
          initializeLanguage().setLanguage('zh-CN');
          const scope = {
            ticket: () => 1,
            current: () => true,
            request: async (path, method, body) => {
              if (path === '/bot-templates') return [];
              if (path === '/starter-bots') {
                const response = await fetch('/fixture-api/starter-bots', {method, headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
                return response.json();
              }
              if (method !== 'POST' || body.locale !== 'zh-CN') throw Error('Invalid system request');
              const id = path.split('/').pop();
              return { systemBot: id, agentId: id, conversationId: 'chat-'+id,
                agent: { id, name: id, role: 'Fixture role', systemBot: id },
                conversation: { id: 'chat-'+id, title: id, agentIds: [id], isGroup: false }};
            }
          };
          createRoot(document.getElementById('root')).render(
            <TemplateLibrary owner workspaceId="review-space" userId="owner" scope={scope} onClose={() => {}} onCreated={({conversation}) => {
              document.getElementById('root').dataset.created = conversation.id;
            }} onSystemBotOpen={(receipt) => {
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
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        (process.platform === 'darwin'
          ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
          : undefined),
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ locale: 'zh-CN' });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    const requests: string[] = [];
    const colors = new Set<string>();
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
      if (url.pathname === '/fixture-api/starter-bots') {
        const request = route.request();
        const { id, language, requestId } = request.postDataJSON();
        assert.equal(request.method(), 'POST');
        assert.equal(id, 'research');
        assert.equal(language, 'zh-CN');
        assert.match(requestId, /^[a-f0-9-]{36}$/i);
        requests.push(requestId);
        const agent = { id: 'created-research', name: '研究员', role: '核对证据' };
        return route.fulfill({
          json: {
            agent,
            conversation: { id: 'chat-created-research', isGroup: false, agentIds: [agent.id] },
            skills: starterBotPacks('research', 'zh-CN').map(({ id: name }) => ({
              id: 'installed-' + name,
              agentId: agent.id,
              name,
              skillPackage: { frontmatter: { name } },
            })),
          },
        });
      }
      if (url.pathname === '/api/bot-template-gallery') return route.fulfill({ json: published });
      assert.equal(url.pathname, '/fixture.js');
      return route.fulfill({ contentType: 'text/javascript', body: script });
    });
    for (const [width, height, colorScheme] of [
      [1280, 800, 'light'],
      [960, 720, 'dark'],
      [390, 844, 'light'],
      [320, 560, 'dark'],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme });
      await page.goto(origin);
      const dialog = page.getByRole('dialog', { name: 'Bot 广场' });
      const originals = dialog.getByRole('tab', { name: 'aihubot 原创', exact: true });
      const browse = dialog.locator('.marketplace-browse');
      await browse.waitFor();
      assert.equal(await originals.getAttribute('aria-selected'), 'true');
      await page.waitForFunction(
        (theme) => document.documentElement.dataset.theme === theme,
        colorScheme,
      );
      colors.add(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor));
      const featured = browse.getByRole('region', { name: '精选', exact: true });
      assert.equal(
        await browse.getByRole('region', { name: '系统 Bot' }).locator('article').count(),
        3,
        'system assistants also appear in the main discovery view',
      );
      const cards = featured.locator('.marketplace-feature');
      assert.equal(await cards.count(), 4);
      const boxes = await Promise.all((await cards.all()).map(bounds));
      for (const [index, a] of boxes.entries()) {
        assert.ok(a.x >= 0 && a.x + a.width <= width + 1, 'featured card fits horizontally');
        for (const b of boxes.slice(index + 1))
          assert.ok(
            a.x + a.width <= b.x + 1 ||
              b.x + b.width <= a.x + 1 ||
              a.y + a.height <= b.y + 1 ||
              b.y + b.height <= a.y + 1,
            'featured cards do not cover one another',
          );
      }
      const rows = browse.locator('.marketplace-list .marketplace-row');
      const seen = new Set<string>();
      const categories = browse.getByRole('group', { name: '模板分类' }).getByRole('button');
      const categoryLabels = await categories.allTextContents();
      assert.ok(categoryLabels.includes('销售'));
      assert.ok(categoryLabels.includes('招聘与人事'));
      for (const label of categoryLabels.slice(1)) {
        await browse.getByRole('button', { name: label, exact: true }).click();
        for (const entry of await rows.evaluateAll((elements) =>
          elements.map((el) => el.getAttribute('aria-label') ?? ''),
        ))
          seen.add(entry);
      }
      assert.equal(
        seen.size,
        total,
        'all available templates can be found through the category filters',
      );
      await browse.getByRole('button', { name: '全部', exact: true }).click();
      const engineering = browse.getByRole('region', { name: '工程与设计', exact: true });
      await engineering.getByRole('button', { name: '查看全部' }).click();
      assert.ok((await rows.count()) > 4);
      const design = rows.filter({ hasText: '界面体验评审员' });
      await design.click();
      assert.equal(
        await dialog.getByRole('link', { name: '查看参考 Bot' }).getAttribute('href'),
        'https://grok.com/marketplace/bots/critiquito',
      );
      await dialog.getByRole('button', { name: '返回广场', exact: true }).click();
      await browse.getByRole('button', { name: '全部', exact: true }).click();
      const beforeInstall = requests.length;
      await cards.first().click();
      const detail = dialog.locator('.starter-selected');
      await detail.waitFor();
      await dialog
        .getByRole('button', { name: '使用模板并编辑', exact: true })
        .click({ trial: true });
      await dialog.getByRole('button', { name: '返回广场', exact: true }).click();
      await page.waitForFunction(() => document.activeElement?.matches('.marketplace-feature'));
      const company = browse.getByRole('button', { name: '企业协作', exact: true });
      await company.click();
      assert.equal(await company.getAttribute('aria-pressed'), 'true');
      assert.equal(await rows.count(), 4);
      for (const name of ['项目协调员', '飞书协作助手', '钉钉协作助手', '企业微信协作助手'])
        await rows.getByText(name, { exact: true }).waitFor();
      await browse.getByRole('button', { name: '全部', exact: true }).click();
      const finder = browse.getByRole('searchbox', { name: '搜索原创模板' });
      await finder.fill('没有这款模板');
      await browse.getByRole('status').filter({ hasText: '没有匹配的原创模板' }).waitFor();
      assert.equal(await rows.count(), 0);
      assert.equal(await featured.count(), 0);
      await finder.fill('');
      await featured.waitFor();
      await finder.fill('研究员');
      assert.equal(await rows.count(), 1);
      assert.equal(await featured.count(), 0);
      await rows.first().press('Enter');
      await detail.waitFor();
      await dialog.getByRole('button', { name: '返回广场' }).click();
      assert.equal(
        await finder.inputValue(),
        '研究员',
        'returning to results preserves the search',
      );
      await rows.first().press('Enter');
      await detail.waitFor();
      assert.equal(requests.length, beforeInstall, 'browsing and previewing never install');
      const install = dialog.getByRole('button', { name: '直接使用', exact: true });
      const actionBounds = await bounds(install);
      assert.ok(
        actionBounds.y >= 0 && actionBounds.y + actionBounds.height <= height + 1,
        `The install action fits the ${width}×${height} preview: ${JSON.stringify(actionBounds)}`,
      );
      await install.click();
      await page.waitForFunction(
        () => document.getElementById('root')?.dataset.created === 'chat-created-research',
      );
      assert.equal(requests.length, beforeInstall + 1);
      const dialogBounds = await bounds(dialog);
      assert.ok(
        dialogBounds.x >= -1 &&
          dialogBounds.y >= -1 &&
          dialogBounds.x + dialogBounds.width <= width + 1 &&
          dialogBounds.y + dialogBounds.height <= height + 1,
      );
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await dialog.getByRole('tab', { name: '系统 Bot', exact: true }).click();
      const system = dialog.getByRole('region', { name: '系统 Bot' });
      assert.equal(await system.locator('article').count(), 3);
      await system.getByRole('button', { name: '打开招聘助理的对话' }).click();
      await page.waitForFunction(
        () => document.getElementById('root')?.dataset.opened === 'chat-recruiter',
      );
      await dialog.getByRole('tab', { name: '团队模板', exact: true }).click();
      await dialog
        .getByRole('button', { name: /产品发布小组/ })
        .first()
        .waitFor();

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

    assert.equal(colors.size, 2, 'dialog surface follows both application themes');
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
