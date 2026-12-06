import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, type Locator } from 'playwright-core';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

function measure(composer: Locator) {
  return composer.evaluate((form) => {
    const geometry = {
      rect(element: Element) {
        const { top, bottom, left, right, width, height } = element.getBoundingClientRect();
        return { top, bottom, left, right, width, height };
      },
    };
    const input = form.querySelector('textarea')!;
    const buttons = [...form.querySelectorAll<HTMLButtonElement>('button')].filter(
      (button) => button.getBoundingClientRect().width && !button.closest('[role="dialog"]'),
    );
    return {
      form: geometry.rect(form),
      input: geometry.rect(input),
      limit: parseFloat(getComputedStyle(input).maxHeight),
      background: getComputedStyle(form).backgroundColor,
      attach: geometry.rect(form.querySelector('.composer-attach')!),
      emoji: geometry.rect(form.querySelector('.composer-emoji-trigger')!),
      record: geometry.rect(form.querySelector('.composer-voice-recording')!),
      send: geometry.rect(form.querySelector('.send-button')!),
      buttons: buttons.map((button) => ({
        ...geometry.rect(button),
        name: button.getAttribute('aria-label'),
      })),
    };
  });
}

test('Bot and shared chats give the draft its own growing row and keep tools reachable', async (t) => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });
  t.after(() => browser.close());
  const workspace = '22222222-2222-4222-8222-222222222222';
  const room = '33333333-3333-4333-8333-333333333333';
  for (const width of [1000, 320]) {
    const touch = width === 320;
    const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: touch });
    try {
      const page = await context.newPage();
      const home = await workspaceViewportFixture(page);
      await page.route(`**/conversations/${room}/shared`, (route) =>
        route.fulfill({
          json: {
            conversation: { id: room, title: 'Review room', isGroup: true },
            members: [
              { userId: 'owner', name: 'Owner', role: 'owner' },
              { userId: 'reviewer', name: 'Reviewer', role: 'member' },
            ],
            agents: [],
            messages: [],
            shared: true,
            canManage: false,
          },
        }),
      );
      for (const [url, selector] of [
        [home, 'form.composer'],
        [new URL(home).origin + `/group/${workspace}/${room}`, '.shared-group-composer'],
      ]) {
        await page.goto(url);
        const form = page.locator(selector);
        const draft = form.locator('textarea');
        await draft.fill('Hello');
        const colors = new Set<string>();
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          await page.waitForFunction(
            (theme) => document.documentElement.dataset.theme === theme,
            colorScheme,
          );
          const layout = await measure(form);
          colors.add(layout.background);
          const where = `${selector} at ${width}px in ${colorScheme}`;
          assert.ok(
            layout.input.width >= layout.form.width - 28,
            where + ' draft spans the first row',
          );
          assert.ok(
            layout.attach.left < layout.emoji.left &&
              layout.emoji.right <= layout.record.left &&
              layout.record.right <= layout.send.left,
            where + ' left/right actions',
          );
          for (const button of layout.buttons) {
            assert.ok(
              Math.abs(
                button.top + button.height / 2 - (layout.send.top + layout.send.height / 2),
              ) <= 1,
              where + ' bottom toolbar aligns ' + button.name,
            );
            assert.ok(
              button.left >= layout.form.left &&
                button.right <= layout.form.right + 1 &&
                button.top >= layout.input.bottom &&
                button.bottom <= layout.form.bottom,
              where + ' button ' + button.name + ' is inside toolbar',
            );
            if (touch)
              assert.ok(
                button.width >= 44 && button.height >= 44,
                where + ' touch target ' + button.name + ' ' + JSON.stringify(button),
              );
          }
          assert.ok(layout.form.left >= 0 && layout.form.right <= width, where + ' fits viewport');
        }
        assert.equal(colors.size, 2, 'composer surface follows the active theme');
        const short = await measure(form);
        await draft.focus();
        await page.keyboard.insertText(
          ' Check the delivery dates.'.repeat(Math.ceil(short.input.width / 80)),
        );
        const grown = await measure(form);
        assert.ok(
          grown.input.height > short.input.height && grown.input.height < grown.limit,
          'draft grows before reaching its cap',
        );
        assert.ok(
          grown.form.height > short.form.height && grown.send.top >= grown.input.bottom,
          'toolbar follows the growing draft',
        );
      }
    } finally {
      await context.close();
    }
  }
});
