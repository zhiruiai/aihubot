import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import type { BotAgent, Conversation, Message } from '../../../shared/types';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

test(
  'a workspace host selecting one Bot with Enter posts a verified mention in the shared group',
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
    const bot: BotAgent = {
      id: 'sales-bot',
      ownerUserId: 'owner',
      name: '商务交接核验员',
      role: 'Review',
      avatar: 'orb',
      color: '#248acc',
      instructions: '',
      description: '',
      status: 'idle',
    };
    const conversation: Conversation = {
      id: '33333333-3333-4333-8333-333333333333',
      title: 'Sales handover',
      agentIds: [bot.id],
      isGroup: true,
      hasOtherPeople: true,
      updatedAt: '2026-12-01T00:00:00Z',
      pinned: false,
      unread: 0,
    };
    const messages: Message[] = [];
    const url = new URL(
      await workspaceViewportFixture(page, undefined, {
        agents: [bot],
        conversations: [conversation],
        messages,
      }),
    );
    const base =
      url.origin +
      '/api/workspaces/' +
      url.pathname.split('/')[2] +
      '/conversations/' +
      conversation.id;
    await page.route(base + '/people', (route) =>
      route.fulfill({
        json: {
          shared: true,
          canManage: true,
          members: [
            { userId: 'owner', name: 'Host', role: 'owner' },
            { userId: 'member', name: 'Member', role: 'member' },
          ],
        },
      }),
    );
    await page.route(base + '/messages', (route) => {
      const body = route.request().postDataJSON();
      const message: Message = {
        id: body.clientId,
        role: 'user',
        userId: 'owner',
        kind: 'text',
        conversationId: conversation.id,
        content: body.content,
        createdAt: conversation.updatedAt,
        mentions: body.mentions,
        delivery: { clientId: body.clientId, state: 'delivered', mode: body.mode },
      };
      messages.push(message);
      return route.fulfill({ status: 202, json: { message } });
    });
    url.searchParams.set('conversation', conversation.id);
    await page.goto(url.href);
    const field = page.locator('textarea[role="combobox"]');
    await field.fill('@商务');
    await page.getByRole('option', { name: /商务交接核验员/ }).waitFor();
    await field.press('Enter');
    await page.keyboard.insertText('请核对我电脑上的交接清单。');
    const posted = page.waitForRequest(
      (req) => req.url() === base + '/messages' && req.method() === 'POST',
    );
    await field.press('Enter');
    const request = await posted;
    assert.equal(request.headers()['x-openbot-expected-user'], 'owner');
    assert.deepEqual(request.postDataJSON().mentions, { agentIds: [bot.id] });
    assert.equal(request.postDataJSON().agentId, undefined);
    assert.match(request.postDataJSON().content, /^@商务交接核验员\s+请核对/);
    await page.waitForFunction(
      () => document.querySelector<HTMLTextAreaElement>('textarea[role="combobox"]')?.value === '',
    );
    await field.fill('合同里提到 @商务交接核验员。');
    const plain = page.waitForRequest(
      (req) => req.url() === base + '/messages' && req.method() === 'POST',
    );
    await field.press('Enter');
    const plainBody = (await plain).postDataJSON();
    assert.equal(plainBody.agentId, undefined);
    assert.equal(plainBody.mentions, undefined);
  },
);
