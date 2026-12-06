import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import type { CreationReceipt, CreationRequest } from '../../../shared/creation-requests';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';
import { receipt } from '../fixtures/creationFlowFixture';
import { agent, conversation, selected, workspaceId } from '../fixtures/primaryBotFixture';

test('creating a customized Bot opens its own chat with an editable first task', async (t) => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });
  t.after(() => browser.close());
  for (const locale of ['en', 'zh-CN'] as const) {
    await t.test(locale, async (t) => {
      const zh = locale === 'zh-CN';
      const context = await browser.newContext({
        viewport: zh ? { width: 850, height: 660 } : { width: 1280, height: 840 },
        colorScheme: zh ? 'dark' : 'light',
      });
      t.after(() => context.close());
      const page = await context.newPage();
      page.setDefaultTimeout(6500);
      const agents = [agent],
        conversations = [conversation];
      const home = await workspaceViewportFixture(page, selected, {
        agents,
        conversations,
        messages: [],
      });
      const writes: string[] = [];
      const inputs: CreationRequest[] = [];
      let confirmed: CreationReceipt | undefined;
      page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.startsWith('/api/') && /^(POST|PUT|PATCH|DELETE)$/.test(request.method()))
          writes.push(request.method() + ' ' + pathname);
      });
      await page.route('**/model-profiles', (route) => route.fulfill({ json: { profiles: [] } }));
      await page.route('**/creation-requests**', (route) => {
        if (route.request().method() === 'POST') {
          const input: CreationRequest = route.request().postDataJSON();
          inputs.push(input);
          confirmed = { ...receipt(input), userId: 'owner' };
          agents.push(...confirmed.agents);
          conversations.push(confirmed.conversation!);
        }
        return route.fulfill({ status: confirmed ? 200 : 404, json: confirmed || {} });
      });
      await page.goto(home);
      await page.locator('.chat-header').waitFor();
      if (zh) {
        await page.evaluate(() => {
          const key = 'openbot-language';
          localStorage.setItem(key, JSON.stringify({ version: 1, locale: 'zh-CN' }));
          window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
        });
      }
      await page
        .getByRole('button', { name: zh ? '开始聊天' : 'Start a chat', exact: true })
        .click();
      const picker = page.getByRole('dialog', { name: zh ? '开始聊天' : 'Start a chat' });
      await picker
        .getByRole('button', { name: zh ? '创建 Bot' : 'Create a Bot', exact: true })
        .click();
      const form = page.getByRole('dialog', { name: zh ? '创建 Bot' : 'Create Bot', exact: true });
      const botName = zh ? '林间产品经理' : 'Northstar Product Manager';
      await form
        .getByRole('textbox', { name: zh ? 'Bot 名称' : 'Bot name', exact: true })
        .fill(botName);
      assert.equal(await form.locator('details.bot-create-options').getAttribute('open'), null);
      const swatch = form
        .locator('.bot-create-avatar button[data-color][aria-pressed="false"]')
        .first();
      const color = await swatch.getAttribute('data-color');
      assert.ok(color);
      await swatch.click();
      assert.equal(
        await form.getByRole('button', { name: color, exact: true }).getAttribute('aria-pressed'),
        'true',
      );
      assert.equal(
        await form.locator('.bot-create-swatches input[type=color]').inputValue(),
        color.toLowerCase(),
      );
      const avatarColor = '[data-avatar-body-color="' + color + '" i]';
      await form.locator('.bot-create-avatar-stage').locator(avatarColor).waitFor();
      assert.deepEqual(writes, []);
      await form.getByRole('button', { name: zh ? '创建 Bot' : 'Create Bot', exact: true }).click();
      await form.waitFor({ state: 'hidden' });
      await page.locator('.chat-header').getByText(botName, { exact: true }).waitFor();
      await page.locator('.chat-header').locator(avatarColor).waitFor();
      await page.locator('.bot-first-profile').locator(avatarColor).waitFor();
      assert.equal(inputs.length, 1);
      const [created] = inputs;
      assert.equal(created.kind, 'bot');
      assert.equal(created.profile.name, botName);
      assert.equal(created.profile.color.toUpperCase(), color);
      assert.equal(created.profile.avatarBodyColor?.toUpperCase(), color);
      assert.equal(created.profile.role, zh ? '工作助手' : 'Work assistant');
      const draft = page.locator('form.composer textarea');
      assert.equal(await draft.inputValue(), '');
      const firstTask = page.getByRole('button', {
        name: zh ? '起草需求文档' : 'Draft a PRD',
        exact: true,
      });
      await firstTask.click();
      assert.match(
        await draft.inputValue(),
        zh ? /产品需求文档.*验收标准/ : /PRD.*acceptance criteria/,
      );
      await draft.fill(zh ? '先帮我梳理用户反馈。' : 'Start with our customer feedback.');
      assert.equal(
        await draft.inputValue(),
        zh ? '先帮我梳理用户反馈。' : 'Start with our customer feedback.',
      );
      assert.equal(await page.locator('.message-row').count(), 0);
      assert.deepEqual(writes, ['POST /api/workspaces/' + workspaceId + '/creation-requests']);
    });
  }
});
