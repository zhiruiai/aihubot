import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

test('compact rows keep the time and preview usable with mouse, keyboard and touch', async (t) => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });
  t.after(() => browser.close());
  for (const touch of [false, true]) {
    const page = await browser.newPage({ hasTouch: touch, viewport: { width: 1120, height: 760 } });
    try {
      await page.goto(await workspaceViewportFixture(page));
      const row = page.locator('.roster-conversation').first();
      await row.waitFor();
      const menuButton = row.locator('+ .roster-more');
      const name = await row.locator('.conversation-heading > span').boundingBox();
      const time = await row.locator('time').boundingBox();
      const preview = await row.locator('.conversation-preview').boundingBox();
      const icon = await row.locator('.conversation-avatar').boundingBox();
      const rect = await row.boundingBox();
      assert.ok(rect && rect.height >= 44 && rect.height <= 56);
      assert.ok(icon && name && icon.x + icon.width <= name.x);
      assert.ok(time && name.x + name.width <= time.x);
      assert.ok(preview && preview.y >= name.y + name.height);
      assert.ok(preview.width > name.width, 'the summary can use the timestamp column');
      assert.equal(await menuButton.getAttribute('aria-haspopup'), 'menu');
      if (touch) {
        const button = await menuButton.boundingBox();
        assert.ok(
          button && button.y >= time.y + time.height - 1,
          JSON.stringify({ button, time, rect }),
        );
        await menuButton.tap();
      } else {
        assert.equal(await menuButton.evaluate((el) => getComputedStyle(el).opacity), '0');
        await row.hover();
        await menuButton.click();
      }
      const menu = page.getByRole('menu');
      await menu.waitFor();
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
      await row.focus();
      await row.press('Shift+F10');
      await menu.waitFor();
      await page.keyboard.press('Escape');
      assert.ok(await row.evaluate((el) => document.activeElement === el));
      await page.getByRole('button', { name: 'Collapse sidebar' }).click();
      assert.ok((await row.boundingBox())!.width <= 48);
      await row.focus();
      await row.press('Shift+F10');
      await menu.waitFor();
    } finally {
      await page.close();
    }
  }
});
