import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

const hostWorkspace = '22222222-2222-4222-8222-222222222222';
const group = (conversationId: string, title: string) => ({
  workspaceId: hostWorkspace,
  conversationId,
  title,
  updatedAt: '2026-11-25T12:00:00Z',
});
const cover = {
  avatarPeople: ['Test Owner', 'Dana Collins'],
  avatarBot: { color: '#27967c', avatar: 'leaf' },
};
const contract = { ...group('33333333-3333-4333-8333-333333333333', 'Contract review'), ...cover };
const budget = group('44444444-4444-4444-8444-444444444444', 'Budget review');
const direct = {
  ...group('55555555-5555-4555-8555-555555555555', 'Dana Collins'),
  isHumanDirect: true,
};
const groupPath = ({ workspaceId, conversationId }: ReturnType<typeof group>) =>
  `/group/${workspaceId}/${conversationId}`;

const launchBrowser = () =>
  chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_EXECUTABLE ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });

test(
  'shared chats and contact messages navigate inside one browser document',
  { timeout: 60_000 },
  async (t) => {
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1440, height: 880 } });
    page.setDefaultTimeout(5000);
    const home = await workspaceViewportFixture(page);
    const origin = new URL(home).origin;
    let releaseBudget!: () => void;
    const pendingBudget = new Promise<void>((resolve) => {
      releaseBudget = resolve;
    });
    let directCreated = false;
    let directStatus = 200;
    let documentRequests = 0;
    page.on('request', (request) => {
      if (request.resourceType() === 'document') documentRequests += 1;
    });
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.dataset.documentWitness = crypto.randomUUID();
      });
    });
    await page.route(`${origin}/api/**`, async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      const matched = [contract, budget, direct].find(
        ({ workspaceId, conversationId }) =>
          pathname === `/api/workspaces/${workspaceId}/conversations/${conversationId}/shared`,
      );
      if (matched) {
        assert.equal(request.headers()['x-openbot-expected-user'], 'owner');
        if (matched === budget) await pendingBudget;
        const isHumanDirect = matched === direct;
        if (isHumanDirect && directStatus !== 200)
          return route.fulfill({ status: directStatus, json: { error: 'Room access required' } });
        return route.fulfill({
          json: {
            conversation: {
              id: matched.conversationId,
              title: matched.title,
              isGroup: true,
              isHumanDirect,
              updatedAt: matched.updatedAt,
            },
            members: [
              { userId: 'owner', name: 'Test Owner', role: 'owner' },
              { userId: 'dana', name: 'Dana Collins', role: 'member' },
            ],
            agents:
              matched === contract
                ? [{ id: 'writer', name: 'Contract writer', ...cover.avatarBot }]
                : [],
            messages: [],
            canManage: false,
            shared: true,
          },
        });
      }
      if (pathname === '/api/group-memberships') {
        assert.equal(request.headers()['x-openbot-expected-user'], 'owner');
        return route.fulfill({
          json: { groups: directCreated ? [contract, budget, direct] : [contract, budget] },
        });
      }
      if (pathname === '/api/account/contacts') {
        return route.fulfill({
          json: { enabled: true, contacts: [{ userId: 'dana', name: direct.title }] },
        });
      }
      if (pathname === '/api/account/contacts/dana/direct' && request.method() === 'POST') {
        assert.equal(request.headers()['x-openbot-expected-user'], 'owner');
        directCreated = true;
        return route.fulfill({
          json: { workspaceId: direct.workspaceId, conversationId: direct.conversationId },
        });
      }
      if (pathname.endsWith('/conversations'))
        return route.fulfill({ json: { conversations: [] } });
      return route.fallback();
    });

    const heading = (name: string) => page.getByRole('heading', { name, exact: true, level: 1 });
    const witness = () => page.locator('html').getAttribute('data-document-witness');
    const sidebar = page.locator('.sidebar');
    const list = sidebar.locator('.conversation-list');
    const search = sidebar.locator('.search-box input');
    const roomComposer = page.locator('.shared-group-composer textarea');
    const botComposer = page.locator('.composer textarea');
    const botTitle = 'International research and engineering team 0';
    const sidebarWitness = () => sidebar.getAttribute('data-sidebar-witness');
    const scroll = () => list.evaluate((element) => element.scrollTop);
    const details = page.getByRole('complementary', { name: 'Conversation details', exact: true });
    const hideDetails = page.getByRole('button', { name: 'Hide details', exact: true });
    const showDetails = page.getByRole('button', { name: 'Show details', exact: true });
    await page.goto(home);
    const firstDocument = await witness();
    assert.ok(firstDocument);
    await botComposer.fill('Draft for the Bot chat');
    await sidebar.evaluate((element) => element.setAttribute('data-sidebar-witness', 'same'));
    await sidebar.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
    await sidebar.getByRole('button', { name: 'Conversation type', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'All', exact: true }).click();
    const contractLink = sidebar.getByRole('link', { name: /Contract review/ });
    await contractLink.waitFor();
    await contractLink.locator('.conversation-member-back .group-person-initial').waitFor();
    await contractLink.locator('.conversation-member-front .avatar').waitFor();
    await list.evaluate((element) => (element.scrollTop = 160));
    const previousScroll = await scroll();
    assert.ok(previousScroll > 0);
    await contractLink.evaluate((link) =>
      (link as HTMLAnchorElement).focus({ preventScroll: true }),
    );
    await contractLink.press('Enter');
    await page.waitForURL(origin + groupPath(contract));
    await heading(contract.title).waitFor();
    const roomCover = page.locator('.shared-group-chat .chat-header .conversation-member-pair');
    const botOutline = roomCover.locator('.conversation-member-front .avatar > svg > path');
    await botOutline.waitFor();
    assert.equal(await botOutline.evaluate((path) => getComputedStyle(path).fill), 'none');
    assert.notEqual(await botOutline.evaluate((path) => getComputedStyle(path).stroke), 'none');
    assert.equal(
      await roomCover.locator('.group-person-initial').getAttribute('data-person-tone'),
      await contractLink.locator('.group-person-initial').getAttribute('data-person-tone'),
    );
    assert.equal(await witness(), firstDocument, 'opening an invited chat preserves the document');
    assert.equal(await sidebarWitness(), 'same');
    assert.equal(await scroll(), previousScroll, 'the first room switch preserves list scroll');
    assert.equal(await sidebar.getAttribute('data-sidebar-collapsed'), 'true');
    await sidebar.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
    await contractLink.hover();
    assert.equal(
      await contractLink.locator('.conversation-preview').innerText(),
      'Test Owner, Dana Collins',
    );
    assert.equal(
      await contractLink.evaluate((link) => getComputedStyle(link).textDecorationLine),
      'none',
      'hover keeps the room name, avatar and timestamp free of link underlines',
    );
    await details.waitFor();
    await details
      .locator('.detail-identity .conversation-member-front [data-avatar-shape="leaf"]')
      .waitFor();
    await hideDetails.click();
    await details.waitFor({ state: 'detached' });
    await roomComposer.fill('Private draft for the contract room');

    await search.fill('review');
    const requestBudget = page.waitForRequest((request) =>
      new URL(request.url()).pathname.includes(budget.conversationId),
    );
    const legacyLink = sidebar.getByRole('link', { name: /Budget review/ });
    await legacyLink.locator('.conversation-type-avatar[data-kind="human-group"] > svg').waitFor();
    await legacyLink.click();
    await page.waitForURL(origin + groupPath(budget));
    await requestBudget;
    try {
      assert.equal(await sidebarWitness(), 'same');
      assert.equal(await search.inputValue(), 'review');
      assert.equal(
        await heading(contract.title).count(),
        0,
        'the old room is no longer active during loading',
      );
    } finally {
      releaseBudget();
    }
    await heading(budget.title).waitFor();
    assert.equal(await roomCover.locator('.group-person-initial').count(), 2);
    assert.equal(await roomComposer.inputValue(), '', 'drafts do not leak into another room');
    assert.equal(await details.count(), 0, 'details stay closed when switching conversations');
    await heading(budget.title).getByRole('button').click();
    await details.getByRole('tab', { name: 'Details', exact: true }).waitFor();
    await details.getByRole('tab', { name: 'Library', exact: true }).click();
    await details.getByRole('tabpanel', { name: 'Library', exact: true }).waitFor();

    await sidebar.getByRole('button', { name: 'Personal contacts', exact: true }).click();
    const contacts = page.getByRole('dialog', { name: 'Personal contacts', exact: true });
    await contacts.getByRole('button', { name: `Message ${direct.title}`, exact: true }).click();
    await page.waitForURL(origin + groupPath(direct));
    await heading(direct.title).waitFor();
    await contacts.waitFor({ state: 'detached' });
    assert.equal(await sidebarWitness(), 'same');
    assert.equal(
      await roomComposer.inputValue(),
      '',
      'the private chat does not inherit a group draft',
    );
    assert.equal(await search.inputValue(), 'review');
    await search.clear();
    await sidebar
      .locator('[aria-current="page"]')
      .getByText(direct.title, { exact: true })
      .waitFor();

    await page.goBack();
    await heading(budget.title).waitFor();
    assert.equal(new URL(page.url()).pathname, groupPath(budget));
    await page.goForward();
    await heading(direct.title).waitFor();
    assert.equal(new URL(page.url()).pathname, groupPath(direct));

    await search.fill('International research');
    await sidebar.getByRole('button', { name: 'Bots', exact: true }).click();
    await sidebar
      .getByRole('button', { name: /^International research and engineering team 0\b/ })
      .click();
    await page.waitForURL((url) => url.pathname === new URL(home).pathname);
    await heading(botTitle).waitFor();
    assert.equal(await sidebarWitness(), 'same');
    assert.equal(await search.inputValue(), 'International research');
    assert.equal(await botComposer.inputValue(), 'Draft for the Bot chat');
    await hideDetails.click();
    await details.waitFor({ state: 'detached' });
    await showDetails.click();
    await details.waitFor();
    assert.equal(
      await witness(),
      firstDocument,
      'returning to the workspace preserves the document',
    );
    assert.equal(documentRequests, 1);

    await search.clear();
    await sidebar.getByRole('button', { name: 'Collaboration', exact: true }).click();
    await contractLink.click();
    await heading(contract.title).waitFor();
    await sidebar.getByRole('button', { name: 'Bots', exact: true }).click();
    const otherTitle = 'International research and engineering team 1';
    await sidebar
      .getByRole('button', { name: /^International research and engineering team 1\b/ })
      .click();
    await heading(otherTitle).waitFor();
    await page.goBack();
    await heading(contract.title).waitFor();
    await page.goBack();
    await heading(botTitle).waitFor();
    await details.waitFor();
    await page.goForward();
    await heading(contract.title).waitFor();
    await page.goForward();
    await heading(otherTitle).waitFor();
    await details.waitFor();
    assert.equal(await witness(), firstDocument);
    await sidebar.getByRole('button', { name: 'Collaboration', exact: true }).click();
    await contractLink.click();
    await heading(contract.title).waitFor();
    await page.setViewportSize({ width: 390, height: 760 });
    await details.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Back to chats', exact: true }).click();
    await contractLink.click();
    await heading(contract.title).waitFor();
    assert.equal(await sidebarWitness(), 'same');
    assert.equal(documentRequests, 1);
    await page.setViewportSize({ width: 1440, height: 880 });

    await t.test('direct URLs load and clear the room when access is lost', async () => {
      await page.goto(origin + groupPath(direct));
      await heading(direct.title).waitFor();
      const deepLinkDocument = await witness();
      assert.notEqual(deepLinkDocument, firstDocument);
      assert.equal(documentRequests, 2);

      directStatus = 403;
      const revalidate = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await revalidate();
      await page.getByRole('alert').getByText('Room access required', { exact: false }).waitFor();
      await heading(direct.title).waitFor({ state: 'detached' });
      await roomComposer.waitFor({ state: 'detached' });
      assert.equal(await witness(), deepLinkDocument);

      directStatus = 401;
      await revalidate();
      await page.waitForURL(
        (url) => url.pathname === '/login' && url.searchParams.get('next') === groupPath(direct),
      );
      await page.locator('input[type="email"]').waitFor();
      assert.equal(await witness(), deepLinkDocument);
      assert.equal(documentRequests, 2);
    });
  },
);

test('dismissing primary Bot setup preserves an invited group and its unsent draft', async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.setDefaultTimeout(5000);
  const home = await workspaceViewportFixture(page, {
    available: true,
    agentId: null,
    conversationId: null,
    revision: '1',
    checkIn: { enabled: false, time: '09:00' },
  });

  const path = groupPath(contract) + '/';
  await page.route('**/api/workspaces/*/conversations/*/shared', (route) =>
    route.fulfill({
      json: {
        conversation: {
          id: contract.conversationId,
          title: contract.title,
          isGroup: true,
          updatedAt: contract.updatedAt,
        },
        members: [{ userId: 'owner', name: 'Test Owner', role: 'member' }],
        messages: [],
        agents: [],
        canManage: false,
        shared: true,
      },
    }),
  );
  await page.goto(new URL(path, home).href);
  const sidebar = page.locator('.sidebar');
  const roomComposer = page.locator('.shared-group-composer textarea');
  const heading = (name: string) => page.getByRole('heading', { name, exact: true, level: 1 });
  await heading(contract.title).waitFor();
  await roomComposer.fill('Private draft for the contract room');
  const primarySettings = page.getByRole('dialog', { name: 'Your primary Bot', exact: true });
  const readPrimary = page.waitForRequest((request) => request.url().endsWith('/primary-bot'));
  await sidebar.getByRole('button', { name: 'Set up your primary Bot', exact: true }).click();
  assert.equal(
    new URL((await readPrimary).url()).pathname,
    new URL(home).pathname.replace('/w/', '/api/workspaces/') + '/primary-bot',
  );
  await primarySettings.getByRole('tab').first().waitFor();
  assert.equal(new URL(page.url()).pathname, path);
  await page.keyboard.press('Escape');
  await primarySettings.waitFor({ state: 'detached' });
  await heading(contract.title).waitFor();
  assert.equal(await roomComposer.inputValue(), 'Private draft for the contract room');
});

test('a mixed room uses its first Bot on the home rail, in the header and in details', async (t) => {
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
    avatar: 'orb' as const,
    avatarImageId: null,
    avatarMaterial: 'matte' as const,
    avatarEyeColor: '#110055',
  };
  const conversation = {
    id: 'chat-0',
    title: 'Local review room',
    isGroup: true,
    hasOtherPeople: true,
    agentIds: [first.id, second.id],
    avatarPeople: cover.avatarPeople,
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
  await page.route('**/bot-avatars/*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><circle cx="2" cy="2" r="2"/></svg>',
    }),
  );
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
  const mark = '.conversation-member-front .avatar > svg';
  const row = page.locator('.roster-conversation').filter({ hasText: conversation.title });
  const header = page.locator('.chat-header');
  const details = page.locator('.detail-identity');
  for (const container of [row, header, details]) {
    const svg = container.locator(mark);
    await svg.waitFor();
    assert.equal(await svg.getAttribute('data-avatar-shape'), 'leaf');
    assert.equal(await svg.getAttribute('data-avatar-material'), 'glass');
    assert.equal(
      await svg
        .locator('[data-avatar-eye]')
        .first()
        .evaluate((p) => getComputedStyle(p).fill),
      'rgb(200, 171, 81)',
    );
    assert.match(
      await svg.locator(':scope > path').evaluate((p) => getComputedStyle(p).stroke),
      /url\(/,
    );
    assert.equal(
      await svg.locator(':scope > path').evaluate((p) => getComputedStyle(p).fill),
      'none',
    );
  }
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  await row.locator(mark).waitFor();
  assert.equal(await row.locator(mark).getAttribute('data-avatar-shape'), 'leaf');
  const botRow = (id: string) => page.locator('.roster-conversation').filter({ hasText: id });
  await botRow(first.id).locator('img.avatar-image').waitFor();
  const secondAvatar = botRow(second.id).locator('svg svg[data-avatar-theme="pandas"]');
  await secondAvatar.waitFor();
  assert.equal(await secondAvatar.getAttribute('data-avatar-material'), 'matte');
  assert.equal(await secondAvatar.getAttribute('data-avatar-eye-color'), '#110055');
});
