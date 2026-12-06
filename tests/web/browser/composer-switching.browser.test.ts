import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';
import { bot, peer, skill } from '../fixtures/composerCommandsFixture';

test('switching between the primary Bot and a Bot group owns exactly one input and draft', async (t) => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  const direct = {
    id: 'chat-0',
    title: '小欧',
    agentIds: [bot.id],
    isGroup: false,
    unread: 0,
    pinned: false,
    updatedAt: skill.createdAt,
  };
  const team = {
    ...direct,
    id: 'school-team',
    title: '七年级辅导组',
    isGroup: true,
    agentIds: [bot.id, peer.id],
  };
  await page.goto(
    await workspaceViewportFixture(
      page,
      {
        available: true,
        revision: 'ready',
        agentId: bot.id,
        conversationId: direct.id,
        checkIn: { enabled: false, time: '09:00' },
      },
      {
        conversations: [direct, team],
        agents: [{ ...bot, name: direct.title }, peer],
        messages: [],
      },
    ),
  );
  const primary = page.locator('.primary-bot-tile');
  const group = page
    .locator('.workspace-sidebar')
    .getByRole('button', { name: /七年级辅导组/ })
    .first();
  const input = page.locator('form.composer textarea');
  for (let i = 0; i < 6; i++) {
    for (const [entry, title] of [
      [primary, direct.title],
      [group, team.title],
    ] as const) {
      await entry.click();
      const heading = page.getByRole('heading', { level: 1, name: title, exact: true });
      await heading.waitFor();
      assert.equal(await input.count(), 1);
      assert.equal(await input.getAttribute('placeholder'), 'Message ' + title);
      const draft = title + '的草稿';
      assert.equal(await input.inputValue(), i === 0 ? '' : draft);
      if (i === 0) await input.fill(draft);
      const capsule = heading.getByRole('button');
      assert.ok(
        await capsule.evaluate((el) => {
          const header = el.closest('header')!;
          return (
            header.hasAttribute('data-floating') &&
            getComputedStyle(el).borderTopWidth === '0px' &&
            el.getBoundingClientRect().top - header.getBoundingClientRect().top <= 4
          );
        }),
      );
    }
  }
});
