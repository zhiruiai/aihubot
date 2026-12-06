import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import type { PrimaryBotState, UpdatePrimaryBot } from '../../../shared/primary-bot';
import type { Bootstrap } from '../../../shared/types';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

test(
  'primary Bot setup retries, cancels edits, and delivers the selected or newly created private chat',
  { timeout: 90_000 },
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
    for (const mode of ['select', 'create'] as const) {
      await t.test(mode, async () => {
        const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(6000);
          const initial: PrimaryBotState = {
            available: true,
            revision: 'initial',
            agentId: null,
            conversationId: null,
            checkIn: { enabled: false, time: '09:00', timeZone: 'UTC' },
          };
          const home = await workspaceViewportFixture(page, initial);
          const root = new URL(home).pathname.replace('/w/', '/api/workspaces/');
          const writes: UpdatePrimaryBot[] = [];
          let snapshot: Bootstrap;
          let failRead = true;
          await page.route('**/primary-bot', async (route) => {
            const request = route.request();
            assert.equal(new URL(request.url()).pathname, root + '/primary-bot');
            assert.equal(request.headers()['x-openbot-expected-user'], 'owner');
            if (request.method() === 'GET') {
              if (failRead)
                return route.fulfill({ status: 503, json: { error: 'Retry this synthetic read' } });
              return route.fulfill({ json: snapshot.primaryBot });
            }
            const write = request.postDataJSON() as UpdatePrimaryBot;
            assert.equal(request.method(), 'PUT');
            assert.ok(write.mode !== 'clear');
            if (write.mode === 'select') assert.equal(write.agentId, snapshot.agents[0].id);
            if (write.mode === 'create') assert.equal(write.bot.role, 'Review contracts');
            writes.push(write);
            const agent =
              write.mode === 'create'
                ? { ...snapshot.agents[0], ...write.bot, id: 'new-bot' }
                : snapshot.agents[0];
            const conversation = {
              ...snapshot.conversations[0],
              id: 'dm-confirmed',
              title: agent.name,
              agentIds: [agent.id],
            };
            const next = {
              ...initial,
              revision: 'saved',
              agentId: agent.id,
              conversationId: conversation.id,
              checkIn: write.checkIn,
            };
            snapshot = {
              ...snapshot,
              primaryBot: next,
              conversations: [conversation, ...snapshot.conversations],
              agents: write.mode === 'create' ? [...snapshot.agents, agent] : snapshot.agents,
            };
            return route.fulfill({ json: next });
          });
          const guestRoom = {
            workspaceId: '22222222-2222-4222-8222-222222222222',
            conversationId: '33333333-3333-4333-8333-333333333333',
          };
          const roomUrl = new URL(
            '/group/' + guestRoom.workspaceId + '/' + guestRoom.conversationId,
            home,
          ).href;
          if (mode === 'create') {
            await page.route('**/conversations/*/shared', (route) =>
              route.fulfill({
                json: {
                  conversation: {
                    id: guestRoom.conversationId,
                    title: 'Shared contract room',
                    isGroup: true,
                  },
                  agents: [],
                  members: [{ userId: 'owner', name: 'Test Owner', role: 'member' }],
                  messages: [],
                  canManage: false,
                  shared: true,
                },
              }),
            );
          }
          const boot = page.waitForResponse(
            (r) => new URL(r.url()).pathname === root + '/bootstrap',
          );
          await page.goto(mode === 'create' ? roomUrl : home);
          snapshot = await (await boot).json();
          await page.route('**/bootstrap', (route) => route.fulfill({ json: snapshot }));
          await page.route('**/model-profiles', (route) =>
            route.fulfill({ json: { profiles: [] } }),
          );
          const opener = page.getByRole('button', { name: 'Set up your primary Bot', exact: true });
          const dialog = page.getByRole('dialog', { name: 'Your primary Bot', exact: true });
          const retry = dialog.getByRole('button', { name: 'Check current settings', exact: true });
          const trigger = () => opener.press('Enter');
          const dismissed = async () => {
            await dialog.waitFor({ state: 'detached' });
            assert.ok(
              await opener.evaluate((node) => node === document.activeElement),
              'closing returns keyboard focus to setup',
            );
            assert.equal(writes.length, 0);
          };
          await trigger();
          await dialog.getByText('Retry this synthetic read').waitFor();
          assert.equal(
            await dialog.getByRole('button', { name: 'Create and set as primary Bot' }).count(),
            0,
          );
          await page.keyboard.press('Escape');
          await dismissed();
          await trigger();
          await retry.waitFor();
          failRead = false;
          await retry.click();
          const nameField = dialog.getByRole('textbox', { name: 'Bot name', exact: true });
          await nameField.fill('Discard this name');
          await nameField.press('Escape');
          const keep = dialog.getByRole('button', { name: 'Keep editing' });
          await keep.waitFor();
          assert.ok(
            await keep.evaluate((node) => node === document.activeElement),
            'keep editing has focus',
          );
          await keep.press('Enter');
          assert.equal(await nameField.inputValue(), 'Discard this name');
          assert.ok(
            await nameField.evaluate((node) => node === document.activeElement),
            'editing resumes where Escape was pressed',
          );
          await nameField.press('Escape');
          await dialog.getByRole('button', { name: 'Discard changes and continue' }).click();
          await dismissed();
          await trigger();
          assert.equal(await nameField.inputValue(), '');
          const botName = mode === 'create' ? 'Contract reviewer' : snapshot.agents[0].name;
          if (mode === 'create') {
            await nameField.fill(botName);
            await dialog.locator('.bot-create-options > summary').click();
            await dialog
              .getByRole('textbox', { name: 'Work role', exact: true })
              .fill('Review contracts');
          } else {
            await dialog.getByRole('tab', { name: 'Choose existing Bot' }).click();
            await dialog.getByRole('button', { name: new RegExp(botName) }).click();
          }
          if (mode === 'create') await page.setViewportSize({ width: 390, height: 740 });
          const save = dialog.locator('button[type=submit]');
          assert.ok(
            await save.evaluate((node) => {
              const box = node.getBoundingClientRect();
              return node.contains(
                document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
              );
            }),
            'submit visible without scrolling',
          );
          await save.click();
          await dialog.waitFor({ state: 'detached' });
          await page.getByRole('heading', { name: botName, exact: true, level: 1 }).waitFor();
          assert.equal(writes.length, 1);
          assert.equal(writes[0].mode, mode);
          assert.equal(writes[0].expectedRevision, 'initial');
          assert.equal(snapshot.primaryBot?.conversationId, 'dm-confirmed');
          if (mode === 'select') {
            const tile = page.locator('.primary-bot-tile');
            await tile.waitFor();
            assert.equal(await tile.getAttribute('aria-current'), 'true');
            const decoration = await tile.evaluate((node) => {
              const { borderWidth, boxShadow } = getComputedStyle(node);
              return { borderWidth, boxShadow };
            });
            assert.deepEqual(decoration, { borderWidth: '0px', boxShadow: 'none' });
            const portrait = await tile.locator('.primary-bot-portrait').boundingBox();
            const name = await tile.locator('.primary-bot-name').boundingBox();
            assert.ok(portrait && name && name.y >= portrait.y + portrait.height - 1);
            assert.ok((await tile.boundingBox())!.width < 100);
            const sidebar = page.locator('.conversation-sidebar');
            await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
            assert.ok(!(await tile.locator('.primary-bot-name').isVisible()));
            await tile.focus();
            await tile.press('Shift+F10');
            const menu = sidebar.getByRole('menu');
            await menu.waitFor();
            await page.keyboard.press('Escape');
            await menu.waitFor({ state: 'detached' });
            assert.ok(await tile.evaluate((node) => node === document.activeElement));
            assert.ok(
              await tile.evaluate((node) => getComputedStyle(node).outlineStyle !== 'none'),
            );
            await tile.press('Enter');
            await page.getByRole('heading', { name: botName, exact: true, level: 1 }).waitFor();
          }
          if (mode === 'create') {
            const heading = (name: string) =>
              page.getByRole('heading', { name, level: 1, exact: true });
            await page.goBack();
            await page.waitForURL(roomUrl);
            await heading('Shared contract room').waitFor();
            await page.goForward();
            await heading(botName).waitFor();
            await page.reload();
            await heading(botName).waitFor();
            await page.goBack();
            await heading('Shared contract room').waitFor();
          }
        } finally {
          await context.close();
        }
      });
    }
  },
);
