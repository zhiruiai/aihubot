import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import type { ConnectedApp } from '../../../shared/app-connections';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';
import { bot, skill } from '../fixtures/composerCommandsFixture';

test(
  'slash selects skills and mentions select Bots or skills while attachments supply connected plugins',
  {
    skip: process.env.OPENBOT_BROWSER_TEST !== '1',
    timeout: 60_000,
  },
  async (t) => {
    const browser = await chromium.launch({
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        (process.platform === 'darwin'
          ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
          : undefined),
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const app: ConnectedApp = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Team planner',
      url: 'https://mcp.linear.app/mcp/readonly',
      revision: 'revision-a',
      authType: 'oauth',
      hasCredential: true,
      status: 'connected',
      toolCount: 2,
      createdAt: skill.createdAt,
    };
    const url = new URL(
      await workspaceViewportFixture(page, undefined, {
        agents: [bot],
        skills: [
          skill,
          ...Array.from({ length: 18 }, (_, i) => ({
            ...skill,
            id: `lesson-${i}`,
            name: `Lesson ${i}`,
          })),
        ],
        apps: [app],
        messages: [],
        conversations: [
          {
            id: 'chat-0',
            title: bot.name,
            agentIds: [bot.id],
            isGroup: false,
            unread: 0,
            pinned: false,
            updatedAt: skill.createdAt,
          },
        ],
      }),
    );
    const base = url.origin + '/api/workspaces/' + url.pathname.split('/')[2];
    const messageUrl = base + '/conversations/chat-0/messages';
    const posts: Record<string, unknown>[] = [];
    await page.route(messageUrl, (route) => {
      const body = route.request().postDataJSON();
      posts.push(body);
      return route.fulfill({
        status: 202,
        json: {
          message: {
            ...body,
            id: body.clientId,
            role: 'user',
            userId: 'owner',
            kind: 'text',
            conversationId: 'chat-0',
            createdAt: skill.createdAt,
            appContext: body.appContext && { ...body.appContext, name: app.name },
            delivery: { clientId: body.clientId, state: 'delivered', mode: body.mode },
          },
        },
      });
    });
    await page.goto(url.href);
    const field = page.locator('textarea[role="combobox"]');
    const list = page.getByRole('listbox');
    for (const trigger of ['/', '@']) {
      await field.fill(trigger + 'Summ');
      await list.getByRole('option', { name: /^Summarize.*Skill/ }).waitFor();
      await field.press('Enter');
      await field.fill(trigger + 'Linear');
      assert.equal(await list.getByRole('option').count(), 0);
      await field.press('Escape');
      await page.getByRole('button', { name: 'Attachments and connected plugins' }).click();
      await page.getByRole('button', { name: app.name, exact: true }).click();
      await field.fill('Review the lesson');
      const receipt = page.waitForResponse(messageUrl);
      await field.press('Enter');
      await receipt;
      assert.equal(posts.at(-1)?.skillId, skill.id);
      assert.equal(posts.at(-1)?.agentId, bot.id);
      assert.equal(posts.at(-1)?.content, 'Review the lesson');
      assert.deepEqual(posts.at(-1)?.appContext, { connectionId: app.id, revision: app.revision });
      await page.waitForFunction(
        () =>
          document.querySelector<HTMLTextAreaElement>('textarea[role="combobox"]')?.value === '',
      );
    }
    await field.fill('@Aster');
    await list.getByRole('option', { name: /Aster.*Bot/ }).waitFor();
    await field.press('Enter');
    await page.keyboard.insertText('Second review');
    const mentioned = page.waitForResponse(messageUrl);
    await field.press('Enter');
    await mentioned;
    assert.equal(posts.at(-1)?.agentId, bot.id);
    assert.equal(posts.at(-1)?.skillId, undefined);
    assert.equal(posts.at(-1)?.appContext, undefined);
    await field.fill('@NoSuchMemberOrTool');
    await page.getByRole('status').filter({ hasText: 'No matching members or skills' }).waitFor();
    await field.press('Escape');
    assert.equal(await field.getAttribute('aria-expanded'), 'false');
    await field.fill('/');
    await list.waitFor();
    for (let i = 0; i < 14; i++) await field.press('ArrowDown');
    const visible = await list.evaluate((el) => {
      const option = el.querySelector('[aria-selected="true"]')!.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return el.scrollTop > 0 && option.top >= bounds.top - 1 && option.bottom <= bounds.bottom + 1;
    });
    assert.equal(visible, true);
    assert.equal(posts.length, 3);
  },
);
