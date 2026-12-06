import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, type Page } from 'playwright-core';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

async function withinViewport(page: Page, selector: string) {
  const target = page.locator(selector);
  const bounds = await target.boundingBox();
  const viewport = page.viewportSize()!;
  assert.ok(
    bounds &&
      bounds.x >= 0 &&
      bounds.y >= 0 &&
      bounds.x + bounds.width <= viewport.width + 1 &&
      bounds.y + bounds.height <= viewport.height + 1,
    `${selector}: ${JSON.stringify(bounds)}`,
  );
}

test('Bot group actions open from a compact desktop capsule or full-size touch targets', async (t) => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });
  t.after(() => browser.close());
  for (const hasTouch of [false, true]) {
    const context = await browser.newContext({
      hasTouch,
      viewport: { width: hasTouch ? 390 : 1280, height: 844 },
    });
    try {
      const page = await context.newPage();
      const url = await workspaceViewportFixture(page, undefined, {
        conversations: [
          {
            id: 'chat-0',
            title: 'Review group',
            isGroup: true,
            agentIds: ['reviewer'],
            updatedAt: '2026-11-25T10:00:00Z',
            unread: 0,
            pinned: false,
          },
        ],
      });
      await page.goto(url);
      const toolbar = page.locator('.chat-header[data-group][data-floating] .chat-header-actions');
      const more = toolbar.getByRole('button', { name: 'More chat options' });
      await more.waitFor();
      assert.equal((await toolbar.boundingBox())?.height, hasTouch ? 48 : 32);
      assert.equal((await more.boundingBox())?.height, hasTouch ? 44 : 28);
      if (hasTouch) {
        assert.equal((await more.boundingBox())?.width, 44);
        await more.tap();
      } else {
        await toolbar.getByRole('button', { name: 'View computer' }).press('Tab');
        assert.ok(
          await more.evaluate(
            (button) =>
              button.matches(':focus-visible') && getComputedStyle(button).outlineWidth === '2px',
          ),
        );
        await more.press('Enter');
      }
      await toolbar.locator('.dropdown-menu button').first().waitFor();
    } finally {
      await context.close();
    }
  }
});

test(
  'attachments keep chat, input and navigation usable in narrow desktop viewports',
  { timeout: 120_000 },
  async (t) => {
    const browser = await chromium.launch({
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless: true,
    });
    t.after(() => browser.close());
    for (const platform of ['Macintosh; Intel Mac OS X 10_15_7', 'Windows NT 10.0; Win64; x64']) {
      // CSS viewport reductions exercise the reflow caused by native page zoom.
      for (const [width, height] of [
        [1280, 800],
        [960, 540],
        [800, 540],
        [640, 360],
        [390, 844],
        [320, 360],
      ]) {
        await t.test(`${platform} ${width}x${height}`, async () => {
          const context = await browser.newContext({
            viewport: { width, height },
            userAgent: `Mozilla/5.0 (${platform}) AppleWebKit/537.36 Chrome/158.0 Safari/537.36`,
          });
          try {
            const page = await context.newPage();
            page.setDefaultTimeout(8000);
            const errors: string[] = [];
            page.on('pageerror', (error) => errors.push(error.message));
            await page.goto(await workspaceViewportFixture(page));
            const capsule = page.locator('.chat-header[data-floating] .chat-title');
            await capsule.waitFor();
            const titleLayout = await capsule.evaluate((button) => {
              const header = button.closest('header')!;
              const title = button.getBoundingClientRect();
              const bounds = header.getBoundingClientRect();
              const toolbar = header.querySelector('.chat-header-actions')!;
              const actions = toolbar.getBoundingClientRect();
              return {
                radius: parseFloat(getComputedStyle(button).borderTopLeftRadius),
                titleBorder: getComputedStyle(button).borderTopWidth,
                height: title.height,
                topGap: title.top - bounds.top,
                offset: Math.abs(title.left + title.width / 2 - bounds.left - bounds.width / 2),
                fits: title.right <= actions.left + 1 && title.left >= bounds.left,
                transparent: getComputedStyle(header).backgroundColor === 'rgba(0, 0, 0, 0)',
                borderless: getComputedStyle(header).borderBottomWidth === '0px',
                roundedActions:
                  parseFloat(getComputedStyle(toolbar).borderRadius) >= actions.height / 2,
                toolbarHeight: actions.height,
                controls: toolbar.querySelectorAll('.icon-button').length,
              };
            });
            assert.ok(titleLayout.radius >= titleLayout.height / 2 && titleLayout.fits);
            assert.equal(titleLayout.titleBorder, '0px');
            assert.ok(titleLayout.topGap >= 0 && titleLayout.topGap <= 4);
            assert.ok(
              titleLayout.transparent && titleLayout.borderless && titleLayout.roundedActions,
            );
            assert.equal(titleLayout.controls, 2);
            assert.equal(titleLayout.toolbarHeight, 32);
            if (width > 480) assert.ok(titleLayout.offset <= 2, 'Bot title is centered');
            const input = page.locator('.composer textarea');
            const draft = Array.from(
              { length: 12 },
              () => 'Keep these important details in the draft.',
            ).join('\n');
            await input.fill(draft);
            const names = Array.from(
              { length: 8 },
              (_, i) => `quarterly-reconciliation-${i}-${'long-reference-'.repeat(8)}.csv`,
            );
            await page.locator('.composer input[type=file]').setInputFiles(
              names.map((name) => ({
                name,
                mimeType: 'text/csv',
                buffer: Buffer.from('a,b\n1,2'),
              })),
            );
            await page.waitForFunction(
              () => document.querySelectorAll('.composer-attachments button').length === 8,
            );
            for (const selector of ['.chat-header', '.composer-area', '.composer', '.send-button'])
              await withinViewport(page, selector);
            assert.ok(
              await page.locator('.messages-scroll').evaluate((el) => el.clientHeight >= 48),
              'uploaded files leave readable conversation space',
            );
            assert.equal(
              await page
                .locator('.composer-area')
                .evaluate((el) => el.scrollWidth > el.clientWidth + 1),
              false,
            );
            assert.equal(
              await page.locator('html').evaluate((el) => el.scrollWidth > innerWidth + 1),
              false,
            );
            const tray = page.locator('.composer-attachments');
            assert.ok(
              await tray.evaluate((el) => el.scrollHeight > el.clientHeight),
              'only the file list scrolls when many files are attached',
            );
            assert.equal(
              await tray.locator('.attachment-name').first().getAttribute('title'),
              names[0],
            );
            await page.locator('.send-button').click({ trial: true });
            const removeLast = tray.getByRole('button', {
              name: new RegExp(names[7].replaceAll('.', '\\.')),
            });
            await removeLast.click();
            assert.equal(await tray.locator('button').count(), 7);
            assert.equal(await input.inputValue(), draft);
            await withinViewport(page, '.send-button');
            if (width <= 760) {
              await page.getByRole('button', { name: 'Back to chats', exact: true }).click();
              await withinViewport(page, '.mobile-home-header');
              await withinViewport(page, '.sidebar-contacts-compact');
              await page.getByRole('button', { name: 'Personal contacts', exact: true }).click();
              const contacts = page.getByRole('dialog', { name: 'Personal contacts', exact: true });
              await contacts.getByRole('heading', { name: 'No contacts yet' }).waitFor();
              await contacts.getByRole('button', { name: 'Close', exact: true }).click();
            }
            const filters = page.getByRole('group', { name: 'Conversation type', exact: true });
            assert.deepEqual(await filters.getByRole('button').allTextContents(), [
              'Bots',
              'Collaboration',
              'All',
            ]);
            const bots = filters.getByRole('button', { name: 'Bots', exact: true });
            assert.equal(await bots.getAttribute('aria-pressed'), 'true');
            const collaboration = filters.getByRole('button', {
              name: 'Collaboration',
              exact: true,
            });
            await withinViewport(page, '.conversation-sidebar-filters');
            const collaborationTextFits = await collaboration.evaluate(
              (button) => button.scrollWidth <= button.clientWidth,
            );
            assert.equal(collaborationTextFits, true);
            if (width > 760) {
              const sidebar = page.locator('.workspace-sidebar');
              if (width === 960) {
                const search = sidebar.getByRole('searchbox', { name: 'Filter conversations' });
                await withinViewport(page, '.conversation-sidebar-search');
                await search.fill('Unavailable conversation title');
                await sidebar
                  .getByText('No matching conversations found', { exact: true })
                  .waitFor();
                await sidebar.getByRole('button', { name: 'Clear search', exact: true }).click();
                assert.equal(await search.inputValue(), '');
                assert.ok(await search.evaluate((element) => document.activeElement === element));
                await search.fill('International research');
                await search.press('Escape');
                assert.equal(await search.inputValue(), '');
              }
              const collapse = sidebar.getByRole('button', { name: 'Collapse sidebar' });
              const expand = sidebar.getByRole('button', { name: 'Expand sidebar' });
              const expandedWidth = (await sidebar.boundingBox())!.width;
              await collapse.click();
              assert.equal(await expand.getAttribute('aria-expanded'), 'false');
              assert.equal((await sidebar.boundingBox())!.width, 56);
              assert.equal(
                await sidebar.locator('.sidebar-toolbar .app-wordmark').isVisible(),
                false,
              );
              assert.equal(await filters.isVisible(), false);
              assert.ok(
                (await sidebar.locator('.conversation-copy').first().boundingBox())!.width <= 1,
              );
              await sidebar
                .getByRole('button', { name: /International research/ })
                .first()
                .click({ trial: true });
              const railFilter = sidebar.getByRole('button', {
                name: 'Conversation type',
                exact: true,
              });
              const filterMenu = page.getByRole('menu', { name: 'Conversation type', exact: true });
              await railFilter.press('Enter');
              await filterMenu.waitFor();
              assert.equal(
                await filterMenu
                  .getByRole('menuitemradio', { name: 'Bots' })
                  .getAttribute('aria-checked'),
                'true',
              );
              assert.ok((await filterMenu.boundingBox())!.x >= 56);
              const collaborationItem = filterMenu.getByRole('menuitemradio', {
                name: 'Collaboration',
              });
              await collaborationItem.click();
              await filterMenu.waitFor({ state: 'hidden' });
              await sidebar.getByRole('link', { name: /Contract review/ }).click({ trial: true });
              await sidebar.getByRole('button', { name: 'Shortcuts' }).click();
              const shortcuts = page.getByRole('menu', { name: 'Shortcuts' });
              assert.deepEqual(await shortcuts.getByRole('menuitem').allTextContents(), [
                'Personal contacts',
                'Open invitation',
                'Bot Gallery',
                'Connect apps',
                'Settings',
              ]);
              await shortcuts.getByRole('menuitem', { name: 'Personal contacts' }).click();
              await page
                .getByRole('dialog', { name: 'Personal contacts' })
                .getByRole('button', { name: 'Close' })
                .click();
              await expand.click();
              assert.equal(await collapse.getAttribute('aria-expanded'), 'true');
              assert.equal((await sidebar.boundingBox())!.width, expandedWidth);
              assert.equal(await input.inputValue(), draft, 'the rail preserves the chat draft');
            }
            await collaboration.click();
            await page.getByRole('link', { name: /Contract review/ }).waitFor();
            assert.equal(await collaboration.getAttribute('aria-pressed'), 'true');
            assert.equal(await page.locator('.roster-conversation').count(), 0);
            await bots.click();
            assert.equal(await page.getByRole('link', { name: /Contract review/ }).count(), 0);
            if (width <= 760) {
              await page.locator('.conversation-row').first().click();
              assert.equal(await input.inputValue(), draft, 'navigation retains the draft');
            } else {
              await page.locator('.chat-title').click();
              await withinViewport(page, '.chat-header');
              await withinViewport(page, '.composer-area');
              await page.locator('.send-button').click({ trial: true });
            }
            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        });
      }
    }
  },
);
