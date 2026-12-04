import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import type { BotAgent, Conversation, Message } from '../../../shared/types';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

test(
  'both group timelines display only settled device receipts from the server',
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
    const bot: BotAgent = {
      id: 'reviewer',
      name: 'Reviewer',
      role: 'Review',
      ownerUserId: 'member',
      avatar: 'orb',
      color: '#248acc',
      instructions: '',
      description: '',
      status: 'idle',
    };
    const conversation: Conversation = {
      id: '33333333-3333-4333-8333-333333333333',
      title: 'Review room',
      agentIds: [bot.id],
      isGroup: true,
      hasOtherPeople: true,
      updatedAt: '2026-12-01T00:00:00Z',
      pinned: false,
      unread: 0,
    };
    const receipt = {
      id: 'task',
      ownerUserId: 'member',
      operation: 'read',
      executionLocation: 'client',
      status: 'done',
    };
    function message(id: string, overrides: Partial<Message>): Message {
      return {
        id,
        conversationId: conversation.id,
        agentId: bot.id,
        role: 'assistant',
        status: 'done',
        kind: 'text',
        content: 'Update ' + id,
        createdAt: '2026-12-01T00:00:00Z',
        metadata: { deviceFolderReceipt: receipt },
        ...overrides,
      };
    }
    const messages = [
      message('confirmed', {}),
      message('past-member', {
        metadata: {
          deviceFolderReceipt: { ...receipt, id: 'previous-task', ownerUserId: 'former-member' },
        },
      }),
      message('human', { role: 'user', userId: 'owner' }),
      message('streaming', { status: 'running' }),
      message('failed', { status: 'error' }),
      message('server', {
        metadata: { deviceFolderReceipt: { ...receipt, executionLocation: 'server' } },
      }),
      message('text-only', { metadata: {}, content: JSON.stringify(receipt) }),
    ];
    for (const host of [true, false]) {
      const page = await browser.newPage();
      page.setDefaultTimeout(6000);
      const home = new URL(
        await workspaceViewportFixture(page, undefined, {
          agents: [bot],
          conversations: [conversation],
          messages,
        }),
      );
      const wid = host ? home.pathname.split('/')[2] : '22222222-2222-4222-8222-222222222222';
      const base = home.origin + '/api/workspaces/' + wid + '/conversations/' + conversation.id;
      const group = {
        canManage: host,
        shared: true,
        members: [
          { userId: 'owner', name: 'Room host', role: 'owner' },
          { userId: 'member', name: 'Lin', role: 'member' },
        ],
      };
      await page.route(base + '/people', (route) => route.fulfill({ json: group }));
      await page.route(base + '/shared', (route) =>
        route.fulfill({ json: { ...group, conversation, agents: [bot], messages } }),
      );
      home.searchParams.set('conversation', conversation.id);
      await page.goto(host ? home.href : home.origin + '/group/' + wid + '/' + conversation.id);
      const receipts = page.locator('.shared-group-device-receipt');
      await page.getByText('Completed on Lin’s computer', { exact: true }).waitFor();
      assert.deepEqual(await receipts.allTextContents(), [
        'Completed on Lin’s computer',
        'Completed on the requester’s computer',
      ]);
      await page.close();
    }
  },
);
