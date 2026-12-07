import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { chromium, type Page } from 'playwright-core';
import type { BotAgent, Conversation, Message } from '../../../shared/types';
import { agent, conversation, selected } from '../fixtures/primaryBotFixture';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

function scene(zh: boolean) {
  const authors = zh
    ? ['小欧', '交付顾问', '发布编辑']
    : ['Eli', 'Delivery lead', 'Release editor'];
  const roles = zh
    ? ['工作搭档', '交付与验收', '产品沟通']
    : ['Work partner', 'Delivery and acceptance', 'Product communications'];
  const agents: BotAgent[] = authors.map((name, index) => ({
    ...agent,
    id: 'bot-' + index,
    name,
    role: roles[index],
    color: ['#62718A', '#268CB1', '#BE7A4E'][index],
  }));
  const conversations: Conversation[] = [
    {
      ...conversation,
      id: 'chat-0',
      updatedAt: '2026-12-07T09:15:00+08:00',
      title: zh ? '产品发布评审' : 'Product release review',
      isGroup: true,
      agentIds: ['bot-1', 'bot-2'],
    },
    ...agents.map((bot) => ({
      ...conversation,
      id: bot.id + '-chat',
      updatedAt: '2026-12-06T16:30:00+08:00',
      title: bot.name,
      agentIds: [bot.id],
    })),
  ];
  const date = '2026-12-07T09:';
  const fileName = zh ? '上线验收清单.pdf' : 'Release acceptance checklist.pdf';
  const messages: Message[] = [
    {
      id: 'request',
      conversationId: 'chat-0',
      userId: 'owner',
      role: 'user',
      kind: 'text',
      createdAt: date + '12:00+08:00',
      content: zh
        ? '周五可以发布吗？请把最后两项验收列出来，我来确认。'
        : 'Are we ready for Friday? List the two remaining checks so I can sign off.',
    },
    {
      id: 'review',
      conversationId: 'chat-0',
      agentId: 'bot-1',
      role: 'assistant',
      kind: 'text',
      status: 'done',
      createdAt: date + '13:00+08:00',
      content: zh
        ? '还剩两项。建议在周四下午完成验收，给周五发布留出余量。\n\n1. **账号迁移** — 用两个测试账号核对历史数据。\n2. **失败恢复** — 在预发布环境演练一次回滚。'
        : 'Two checks remain. Let’s finish them on Thursday afternoon so Friday’s release has some breathing room.\n\n1. **Account migration** — Compare the history of two test accounts.\n2. **Recovery** — Rehearse one rollback in staging.',
    },
    {
      id: 'attachment',
      conversationId: 'chat-0',
      agentId: 'bot-2',
      role: 'assistant',
      kind: 'file',
      status: 'done',
      createdAt: date + '15:00+08:00',
      content: fileName,
      metadata: {
        name: fileName,
        size: 182416,
        fileId: '0d76d584-d7aa-47e1-8a4b-657d989355ac',
        mimeType: 'application/pdf',
      },
    },
  ];
  const direct = { conversationId: 'bot-1-chat', agentId: 'bot-1' };
  const review = messages[1];
  messages.push(
    {
      ...review,
      ...direct,
      id: 'direct-review',
      content:
        review.content +
        '\n\n' +
        (zh
          ? '验收记录请保留每一步的预期结果、实际结果和复测状态。说明要足够清楚，确保其他同事能按同样的步骤复现。'
          : 'Record both the expected and observed results for each step. Include the retest status so another reviewer can repeat the same checks independently.'),
    },
    { ...messages[2], ...direct, id: 'direct-file' },
    {
      ...review,
      ...direct,
      id: 'direct-final',
      createdAt: date + '16:00+08:00',
      content: zh ? '可以开始交接。' : 'Ready for handoff.',
    },
  );
  return {
    agents,
    conversations,
    messages,
    sidebarRoster: { revision: 'fixture', sections: [], entries: [] },
  };
}

async function verifyDirectCluster(page: Page, home: string, expectWide: boolean) {
  const url = new URL(home);
  url.searchParams.set('conversation', 'bot-1-chat');
  await page.goto(url.toString());
  const first = page.locator('#message-direct-review');
  await first.locator('.message-bubble p').first().waitFor();
  assert.equal(await first.locator('.message-avatar .avatar').count(), 1);
  const avatar = (await first.locator('.message-avatar .avatar').boundingBox())!;
  const bubble = (await first.locator('.message-bubble').boundingBox())!;
  assert.ok(
    bubble.height > avatar.height * 2 && Math.abs(bubble.y - avatar.y) <= 4,
    JSON.stringify({ avatar, bubble }),
  );
  for (const id of ['direct-file', 'direct-final']) {
    assert.equal(await page.locator('#message-' + id + ' .message-avatar .avatar').count(), 0);
  }
  for (const id of ['direct-review', 'direct-file']) {
    const row = page.locator('#message-' + id);
    const more = row.locator('.message-action-buttons button').last();
    await row.scrollIntoViewIfNeeded();
    await row.hover();
    await more.focus();
    const geometry = await row.evaluate((article) => {
      const bubble = article.querySelector('.message-bubble')!.getBoundingClientRect();
      const buttons = article.querySelector('.message-action-buttons')!.getBoundingClientRect();
      const viewport = article.closest('.messages-scroll')!.getBoundingClientRect();
      const lane = article.closest('.message-stack')!.getBoundingClientRect();
      return {
        wide: matchMedia('(hover: hover) and (pointer: fine)').matches && lane.width >= 640,
        lane: lane.width,
        bubble: [bubble.left, bubble.right, bubble.bottom],
        actions: [buttons.left, buttons.right, buttons.top],
        beside: buttons.left >= bubble.right - 1 || buttons.right <= bubble.left + 1,
        below: buttons.top >= bubble.bottom - 1,
        inside:
          buttons.width > 0 &&
          buttons.left >= viewport.left - 1 &&
          buttons.right <= viewport.right + 1,
      };
    });
    assert.equal(geometry.wide, expectWide, JSON.stringify(geometry));
    assert.ok(
      geometry.inside && (geometry.wide ? geometry.beside : geometry.below),
      id + ' ' + JSON.stringify(geometry),
    );
    if (id === 'direct-file') {
      await row.locator('.file-card-open').click({ trial: true });
      await row.locator('a.file-card-download').click({ trial: true });
    }
  }
}

async function capture(page: Page, name: string) {
  const directory = process.env.BAMBOOSHIFT_TYPOGRAPHY_CAPTURE;
  if (!directory) return;
  const png = await page.screenshot({ animations: 'disabled', scale: 'device' });
  const viewport = page.viewportSize()!;
  assert.equal(png.readUInt32BE(16), viewport.width * 2);
  assert.equal(png.readUInt32BE(20), viewport.height * 2);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, name + '.png'), png);
}

test(
  'chat text, attachment labels and navigation remain readable across themes and widths',
  { timeout: process.env.BAMBOOSHIFT_TYPOGRAPHY_CAPTURE ? 300000 : 180000 },
  async (t) => {
    const browser = await chromium.launch({
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        (process.platform === 'darwin'
          ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
          : undefined),
    });
    t.after(() => browser.close());
    for (const [variant, zh, dark, touch] of [
      ['desktop-zh-light', true, false, false],
      ['desktop-en-dark', false, true, false],
      ['mobile-zh-dark', true, true, true],
    ] as const) {
      await t.test(variant, async (t) => {
        const context = await browser.newContext({
          viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
          hasTouch: touch,
          deviceScaleFactor: 2,
          colorScheme: dark ? 'dark' : 'light',
          timezoneId: 'Asia/Shanghai',
        });
        t.after(() => context.close());
        const page = await context.newPage();
        const home = await workspaceViewportFixture(
          page,
          { ...selected, agentId: 'bot-0', conversationId: 'bot-0-chat' },
          scene(zh),
        );
        const workspaceId = new URL(home).pathname.slice(3);
        await page.route('**/api/account/session', (route) =>
          route.fulfill({
            json: {
              authenticated: true,
              user: { id: 'owner', name: zh ? '林祎' : 'Alex Lin' },
              workspaces: [
                {
                  id: workspaceId,
                  name: zh ? '林祎的工作空间' : 'Alex’s workspace',
                  kind: 'personal',
                  role: 'owner',
                  status: 'active',
                },
              ],
            },
          }),
        );
        await page.goto(home);
        const paragraph = page.locator('#message-review .message-bubble p').first();
        const composer = page.locator('form.composer textarea');
        const file = page.locator('#message-attachment .file-copy strong');
        await paragraph.waitFor();
        if (zh) {
          await page.evaluate(() => {
            const key = 'openbot-language';
            localStorage.setItem(key, JSON.stringify({ version: 1, locale: 'zh-CN' }));
            window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
          });
          await page.waitForFunction(() => document.documentElement.lang === 'zh-CN');
        }
        await file.waitFor();
        const metrics = await page.evaluate(async () => {
          await document.fonts.ready;
          const dom = {
            node(selector: string) {
              const result = document.querySelector(selector);
              if (!result) throw new Error('Missing ' + selector);
              return result;
            },
            size(element: Element) {
              return parseFloat(getComputedStyle(element).fontSize);
            },
          };
          const paragraph = dom.node('#message-review .message-bubble p');
          const file = dom.node('#message-attachment .file-copy strong');
          const input = dom.node('form.composer textarea');
          const form = input.closest('form')!;
          const area = form.closest('.composer-area')!;
          const style = getComputedStyle(area);
          const width =
            area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          const buttons = [...form.querySelectorAll('button')]
            .map((el) => el.getBoundingClientRect())
            .filter((rect) => rect.width > 0);
          const rect = input.getBoundingClientRect();
          const withinViewport = [paragraph, file, input].every((el) => {
            const box = el.getBoundingClientRect();
            return box.width > 0 && box.left >= 0 && box.right <= innerWidth + 1;
          });
          return {
            theme: document.documentElement.dataset.theme,
            body: [
              dom.size(paragraph),
              dom.size(dom.node('#message-request .message-bubble p')),
              dom.size(dom.node('#message-review .message-bubble li')),
            ],
            lineHeight: parseFloat(getComputedStyle(paragraph).lineHeight),
            secondary: [
              dom.size(dom.node('#message-review time')),
              dom.size(dom.node('#message-attachment .file-copy small')),
            ],
            file: dom.size(file),
            input: dom.size(input),
            withinViewport,
            noOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
            wide: matchMedia('(pointer: fine)').matches && width >= 600,
            inline: buttons.every((button) => button.top < rect.bottom && button.bottom > rect.top),
            separate: buttons.every((button) => button.top >= rect.bottom - 1),
          };
        });
        await capture(page, variant);
        assert.equal(metrics.theme, dark ? 'dark' : 'light');
        assert.deepEqual(metrics.body, [15, 15, 15]);
        assert.equal(metrics.lineHeight, 24);
        assert.equal(metrics.input, touch ? 16 : 15);
        assert.ok(
          metrics.secondary.every((px) => px >= 12 && px < 15),
          JSON.stringify(metrics),
        );
        assert.ok(
          metrics.file >= 13 && metrics.withinViewport && metrics.noOverflow,
          JSON.stringify(metrics),
        );
        assert.ok(metrics.wide ? metrics.inline : metrics.separate, JSON.stringify(metrics));
        if (touch) {
          await verifyDirectCluster(page, home, false);
          return;
        }
        const sidebar = page.locator('.app-shell > .sidebar');
        const width = (await sidebar.boundingBox())!.width;
        assert.ok(width >= 208 && width <= 280, String(width));
        await sidebar
          .getByRole('button', { name: zh ? '收起侧栏' : 'Collapse sidebar', exact: true })
          .click();
        assert.equal((await sidebar.boundingBox())!.width, 56);
        assert.equal(await paragraph.evaluate((p) => getComputedStyle(p).fontSize), '15px');
        assert.ok(await composer.isVisible());
        if (zh) await capture(page, 'desktop-zh-rail');
        if (!zh) {
          await sidebar.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
          await verifyDirectCluster(page, home, true);
        }
      });
    }
  },
);
