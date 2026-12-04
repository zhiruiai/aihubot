import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import type { BotAgent, Conversation } from '../../../shared/types';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

test(
  'a host or a visiting member can bring their own Bot into a shared group',
  {
    skip: process.env.OPENBOT_BROWSER_TEST !== '1',
    timeout: 60_000,
  },
  async (t) => {
    const browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        (process.platform === 'darwin'
          ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
          : undefined),
    });
    t.after(() => browser.close());
    for (const host of [false, true]) {
      const conversation: Conversation = {
        id: '33333333-3333-4333-8333-333333333333',
        title: 'Delivery review',
        agentIds: [],
        isGroup: true,
        updatedAt: '2026-12-01T00:00:00Z',
        pinned: false,
        unread: 0,
      };
      const agents: BotAgent[] = [];
      const page = await browser.newPage();
      page.setDefaultTimeout(6000);
      const home = new URL(
        await workspaceViewportFixture(page, undefined, {
          agents,
          conversations: [conversation],
        }),
      );
      const workspaceId = host
        ? home.pathname.split('/')[2]
        : '22222222-2222-4222-8222-222222222222';
      const base =
        home.origin + '/api/workspaces/' + workspaceId + '/conversations/' + conversation.id;
      let added = false;
      const roster = {
        shared: true,
        canManage: host,
        members: [{ userId: 'owner', name: 'Workspace tester', role: host ? 'owner' : 'member' }],
      };
      await page.route(base + '/people', (route) => route.fulfill({ json: roster }));
      await page.route(base + '/shared', (route) =>
        route.fulfill({
          json: { ...roster, conversation, agents, messages: [] },
        }),
      );
      await page.route(base + '/member-bots', (route) => {
        const request = route.request();
        assert.equal(request.headers()['x-openbot-expected-user'], 'owner');
        if (request.method() === 'POST') {
          assert.deepEqual(request.postDataJSON(), { agentId: 'my-reviewer' });
          assert.equal(added, false);
          added = true;
          agents.push({
            id: 'group-reviewer',
            ownerUserId: 'owner',
            name: 'Delivery reviewer',
            role: 'Milestone verification',
            avatar: 'orb',
            color: '#218591',
            status: 'idle',
            instructions: '',
            description: '',
          });
          conversation.agentIds.push('group-reviewer');
          return route.fulfill({ status: 201, json: { agentId: 'group-reviewer', added } });
        }
        return route.fulfill({
          json: {
            items: [
              {
                id: 'my-reviewer',
                name: 'Delivery reviewer',
                role: 'Milestone verification',
                added,
              },
            ],
          },
        });
      });
      home.searchParams.set('conversation', conversation.id);
      await page.goto(
        host ? home.href : home.origin + '/group/' + workspaceId + '/' + conversation.id,
      );
      await page.getByRole('button', { name: 'Group members', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Group members' });
      await dialog.getByRole('button', { name: 'Bring my Bot' }).click();
      await dialog.getByRole('button', { name: 'Add Delivery reviewer to this group' }).click();
      await dialog.getByText('In group', { exact: true }).waitFor();
      await dialog.getByRole('button', { name: 'Back to group members' }).click();
      await dialog.getByText('Workspace tester’s Bot · Milestone verification').waitFor();
      await dialog.getByRole('button', { name: 'Bring my Bot' }).click();
      await dialog.getByText('In group', { exact: true }).waitFor();
      assert.equal(
        await dialog.getByRole('button', { name: 'Add Delivery reviewer to this group' }).count(),
        0,
      );
      assert.equal(added, true);
      await page.close();
    }
  },
);
