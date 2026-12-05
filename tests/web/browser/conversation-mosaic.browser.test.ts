import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

const launchBrowser = () =>
  chromium.launch({
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });

test('collaboration covers fit each real member into separate tiles at full and rail sizes', async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 920 } });
  const home = await workspaceViewportFixture(page);
  const groups = Array.from({ length: 11 }, (_, total) => ({
    conversationId: 'sheet-' + total,
    workspaceId: '22222222-2222-4222-8222-222222222222',
    title: 'Cover ' + total,
    updatedAt: '2026-11-25T12:00:00Z',
    hasOtherPeople: true,
    avatarPeople: Array.from({ length: Math.ceil(total / 2) }, (_, i) => 'Colleague ' + i),
    avatarBots: Array.from({ length: Math.floor(total / 2) }, () => ({
      avatar: 'leaf',
      color: '#238365',
    })),
  }));
  await page.route('**/api/group-memberships', (route) => route.fulfill({ json: { groups } }));
  await page.goto(home);
  const sidebar = page.locator('.sidebar');
  await sidebar.getByRole('button', { name: 'Collaboration', exact: true }).click();
  const covers = sidebar.locator('.conversation-mosaic');
  await covers.last().waitFor({ state: 'attached' });
  assert.equal(await covers.count(), 10);
  for (const mode of ['light', 'dark'] as const) {
    if (mode === 'dark') {
      await page.emulateMedia({ colorScheme: mode });
      await sidebar.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
    }
    for (const { title, avatarPeople, avatarBots } of groups.slice(1)) {
      const cover = sidebar
        .getByRole('link', { name: new RegExp('^' + title + ' ·') })
        .locator('.conversation-mosaic');
      const sizes = await cover.evaluate((node) => {
        const outer = node.getBoundingClientRect();
        const tiles = Array.from(node.children, (child) => child.getBoundingClientRect());
        const inBounds = tiles.every(
          (r) =>
            r.width >= 8 &&
            r.height >= 8 &&
            r.left >= outer.left &&
            r.right <= outer.right &&
            r.top >= outer.top &&
            r.bottom <= outer.bottom,
        );
        const apart = tiles.every((a, i) =>
          tiles
            .slice(i + 1)
            .every(
              (b) =>
                a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
            ),
        );
        return { count: tiles.length, inBounds, apart };
      });
      assert.deepEqual(
        sizes,
        {
          count: Math.min(9, avatarPeople.length + avatarBots.length),
          inBounds: true,
          apart: true,
        },
        title + ' ' + mode,
      );
    }
    const empty = sidebar.getByRole('link', { name: /^Cover 0 ·/ });
    assert.equal(await empty.locator('.conversation-mosaic').count(), 0);
    await empty.locator('.conversation-type-avatar > svg').waitFor({ state: 'attached' });
  }
});

test('a mixed room preserves the same roster and public Bot appearance on the rail, in the header and in details', async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 880 } });
  page.setDefaultTimeout(5000);
  const first = {
    id: 'first-in-room',
    name: 'Reviewer',
    role: 'Review',
    description: '',
    instructions: '',
    avatar: 'leaf' as const,
    color: '#247653',
    avatarMaterial: 'glass' as const,
    avatarEyeColor: '#C8AB51',
    status: 'idle' as const,
    avatarImageId: '1faaf778-4cc2-4a76-ba02-35e3bb9dcea0',
  };
  const second = {
    ...first,
    id: 'first-in-workspace',
    avatarTheme: 'open-avatar-rocket' as const, // Stored by an older client.
    color: '#8b728d',
    avatar: 'orb' as const,
    avatarImageId: null,
    avatarMaterial: 'matte' as const,
    avatarEyeColor: '#110055',
  };
  const conversation = {
    id: 'chat-0',
    title: 'Local review room',
    teamBrief: {
      starterTemplateId: 'school-grade-07',
      goal: 'Study together',
      leadAgentId: first.id,
      summary: '',
      assignments: [],
    },
    isGroup: true,
    hasOtherPeople: true,
    agentIds: [first.id, second.id],
    avatarPeople: ['Test Owner', 'Dana Collins'],
    avatarMembers: [
      { id: 'person-a', name: 'Test Owner', avatarVersion: 'photo-1' },
      { id: 'person-b', name: 'Dana Collins' },
    ],
    unread: 0,
    pinned: false,
    updatedAt: '2026-11-25T10:00:00Z',
  };
  const home = await workspaceViewportFixture(page, undefined, {
    agents: [second, first],
    conversations: [
      conversation,
      ...[first, second].map((agent) => ({
        ...conversation,
        id: agent.id,
        title: agent.id,
        isGroup: false,
        hasOtherPeople: false,
        agentIds: [agent.id],
      })),
    ],
  });
  const photo = Buffer.from(
    'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEABUB8JYwAA3AA/vuxAAA=',
    'base64',
  );
  await page.route('**/api/account/avatars/person-a/photo-1', (route) =>
    route.fulfill({ contentType: 'image/webp', body: photo }),
  );
  const received: string[] = [];
  await page.route('**/bot-avatars/*', (route) => {
    received.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      contentType: 'image/webp',
      body: photo,
    });
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('aihubot:conversation-view:user:owner', 'all');
    localStorage.setItem(
      'openbot-appearance',
      JSON.stringify({
        version: 1,
        theme: 'dark',
        accent: 'neutral',
        spellCheck: true,
        avatarTheme: 'pandas',
        useCustomAvatarTheme: true,
        customAvatarTheme: {
          name: 'Test theme',
          motif: 'pandas',
          colors: ['#447733', '#332255', '#115599'],
          badge: 'star',
          backdrop: 'solid',
        },
      }),
    );
  });
  await page.goto(home);
  const mark = '.conversation-mosaic-bot';
  const row = page.locator('.roster-conversation').filter({ hasText: conversation.title });
  const header = page.locator('.chat-header');
  const details = page.locator('.detail-identity');
  for (const container of [row, header, details]) {
    const memberPhoto = container.locator('.conversation-mosaic .group-person-initial img');
    await memberPhoto.waitFor();
    assert.equal(await memberPhoto.getAttribute('src'), '/api/account/avatars/person-a/photo-1');
    assert.equal(
      await container.locator('.conversation-mosaic .group-person-initial > svg').count(),
      1,
    );
    const tiles = container.locator(mark);
    await tiles.first().locator('img.avatar-image').waitFor();
    assert.ok(
      await tiles
        .first()
        .locator('img')
        .evaluate(async (img) => {
          if (!(img instanceof HTMLImageElement)) return false;
          await img.decode();
          return img.naturalWidth > 0;
        }),
    );
    const generated = tiles.nth(1).locator('[data-avatar-theme="pandas"]');
    assert.equal(await generated.getAttribute('data-avatar-shape'), 'orb');
    assert.equal(await generated.getAttribute('data-avatar-eye-color'), '#110055');
    assert.equal(await generated.locator('stop').nth(1).getAttribute('stop-color'), second.color);
    assert.equal(
      await tiles.nth(1).locator('svg > circle').first().getAttribute('fill'),
      '#447733',
    );
    assert.equal(await tiles.locator('[data-avatar-orbit]').count(), 0);
  }
  assert.ok(
    received.some((path) => path.endsWith('/conversations/chat-0/bot-avatars/first-in-room')),
  );
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  await row.locator(mark).first().locator('img.avatar-image').waitFor();
  const botRow = (id: string) => page.locator('.roster-conversation').filter({ hasText: id });
  await botRow(first.id).locator('img.avatar-image').waitFor();
  const secondAvatar = botRow(second.id).locator('svg svg[data-avatar-theme="pandas"]');
  await secondAvatar.waitFor();
  assert.equal(await secondAvatar.getAttribute('data-avatar-material'), 'matte');
  assert.equal(await secondAvatar.getAttribute('data-avatar-eye-color'), '#110055');
  // A settings change from another window must immediately reach every existing tile.
  await page.evaluate(() => {
    const key = 'openbot-appearance';
    const next = {
      ...JSON.parse(localStorage.getItem(key)!),
      avatarTheme: 'classic',
      useCustomAvatarTheme: false,
    };
    localStorage.setItem(key, JSON.stringify(next));
    window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
  });
  for (const container of [row, header, details]) {
    const tiles = container.locator(mark);
    await tiles.first().locator('img.avatar-image').waitFor();
    const classic = tiles.nth(1).locator('svg[data-avatar-theme="classic"]');
    await classic.waitFor();
    assert.equal(await classic.getAttribute('data-avatar-source-theme'), 'grokbot-blob');
    assert.equal(await classic.locator('stop').nth(1).getAttribute('stop-color'), '#5c4e5e');
  }
});

test('an adopted classroom shows its actual Bot roster across the list, header, welcome and details', async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const conversation = {
    id: 'chat-0',
    title: 'Renamed family classroom',
    isGroup: true,
    hasOtherPeople: false,
    avatarMembers: [{ id: 'owner', name: 'Test Owner' }],
    agentIds: ['reviewer'],
    teamBrief: {
      starterTemplateId: 'school-grade-08',
      goal: 'Study together',
      summary: 'One step at a time',
      leadAgentId: 'reviewer',
      assignments: [],
    },
    updatedAt: '2026-11-25T10:00:00Z',
    unread: 0,
    pinned: false,
  };
  const home = await workspaceViewportFixture(page, undefined, {
    conversations: [conversation],
    messages: [],
  });
  await page.goto(home);
  for (const area of [
    '.roster-conversation',
    '.chat-header',
    '.empty-conversation',
    '.detail-identity',
  ]) {
    const cover = page.locator(`${area} .bot-member-mosaic`);
    await cover.waitFor();
    assert.equal(await cover.getAttribute('data-count'), '1', area);
    assert.equal(await cover.locator('.bot-mosaic-tile .avatar > svg').count(), 1, area);
    assert.equal(await cover.locator('.group-person-initial').count(), 0, area);
  }
});
