import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const origin = 'https://group-composer.example.test';
const fixture = `
  import './web/src/styles.css';
  import './web/src/platform/SharedGroupPage.css';
  import { createRoot } from 'react-dom/client';
  import { useState } from 'react';
  import { initializeLanguage } from './web/src/i18n';
  import { SharedGroupComposer } from './web/src/platform/groupChat/SharedGroupComposer';
  import { SharedGroupTimeline } from './web/src/platform/groupChat/SharedGroupTimeline';
  initializeLanguage().setLanguage('en');
  const group = { workspaceId: 'workspace', conversationId: 'conversation' };
  const members = [
    { userId: 'you', name: 'You', role: 'member' },
    { userId: 'person', name: 'Zoe', role: 'member' },
  ];
  const agents = [
    { id: 'delivery', name: 'Delivery bot', status: 'idle' },
    { id: 'review', name: 'Review bot', status: 'idle', ownership: { userId: 'person', name: 'Zoe · Sales', source: 'recorded' } },
  ];
  const message = { id: 'bot-original', conversationId: 'conversation', role: 'assistant', agentId: 'review',
    kind: 'text', content: 'First note', createdAt: '2026-11-12T02:00:00.000Z', status: 'done' };
  const messages = [message, {
    ...message, id: 'bot-follow-up', content: 'Second note', createdAt: '2026-11-12T02:01:00.000Z',
  }, {
    ...message, id: 'human-reply', role: 'user', agentId: 'review', userId: 'person', content: 'Acknowledged.',
    createdAt: '2026-11-12T02:02:00.000Z', metadata: { author: { name: 'Earlier name' } },
    replyTo: { id: message.id, author: 'Review bot', content: message.content },
  }, {
    ...message, id: 'my-reply', role: 'user', agentId: undefined, userId: 'you', content: 'Sent from this account.',
    createdAt: '2026-11-12T02:03:00.000Z',
  }, { ...message, id: 'website-project', kind: 'website_project', content: 'Draft website',
    createdAt: '2026-11-12T02:04:00.000Z' }, {
    ...message, id: 'ex-member', role: 'user', userId: 'departed', content: 'Saved before leaving',
    metadata: { author: { name: 'Mira' } }, createdAt: '2026-11-12T02:05:00.000Z',
  }, {
    ...message, id: 'former-bot', agentId: 'archived-bot', content: 'Archived review',
    metadata: { author: { name: 'Old reviewer' } }, createdAt: '2026-11-12T02:06:00.000Z',
  }];
  function Fixture() {
    const [reply, setReply] = useState();
    const running = location.search === '?running';
    const direct = location.pathname === '/direct';
    const snapshot = {
      conversation: { isHumanDirect: direct }, agents: direct ? [] : agents, members,
      messages: direct ? messages.filter((entry) => entry.id === 'human-reply' || entry.id === 'my-reply')
        : running ? [message, { ...messages[1], status: 'running' }] : messages,
      runningRequests: running ? [{ conversationId: group.conversationId }] : [],
    };
    return <main className="app-shell mobile-chat-open"><section className="chat-panel shared-group-chat">
      <SharedGroupTimeline group={group} userId="you" timelineId="fixture" snapshot={snapshot}
        onOpenWebsite={() => {}} onForwarded={() => {}} onReply={setReply} />
      <SharedGroupComposer userId="you" agents={agents} members={members} busy={false} reply={reply}
        humanDirect={location.pathname === '/direct'}
        onCancelReply={() => setReply(undefined)} upload={async () => {}}
        send={async (value) => { document.body.dataset.sent = JSON.stringify(value); return true; }} />
    </section></main>;
  }
  createRoot(document.getElementById('root')).render(<Fixture />);
`;

test(
  'group members can choose people and multiple Bots and reply without accidentally starting a task',
  { timeout: 30_000 },
  async (t) => {
    const bundle = await build({
      stdin: { contents: fixture, resolveDir: process.cwd(), loader: 'tsx' },
      bundle: true,
      write: false,
      outdir: 'fixture-dist',
      format: 'iife',
      jsx: 'automatic',
      platform: 'browser',
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    });
    const javascript = bundle.outputFiles.find((file) => file.path.endsWith('.js'))!.text;
    const css = bundle.outputFiles.find((file) => file.path.endsWith('.css'))!.text;
    const executablePath = process.env.CHROME_EXECUTABLE;
    const browser = await chromium
      .launch({ headless: true, executablePath })
      .catch((error: Error) => {
        if (
          executablePath ||
          process.platform !== 'darwin' ||
          !error.message.includes("Executable doesn't exist")
        )
          throw error;
        return chromium.launch({
          headless: true,
          executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        });
      });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 375, height: 690 } });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/' || url.pathname === '/direct')
        return route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/fixture.js"></script>`,
        });
      if (url.pathname === '/fixture.js')
        return route.fulfill({ contentType: 'application/javascript', body: javascript });
      return route.abort();
    });
    await page.goto(origin);
    const editor = page.getByRole('combobox', { name: 'Message the group' });
    const mention = page.getByRole('button', { name: 'Mention a member' });
    const submit = page.getByRole('button', { name: 'Send' });
    const destination = page.locator('.composer-destination');
    const payload = () =>
      page
        .locator('body')
        .getAttribute('data-sent')
        .then((value) => JSON.parse(value!));
    await destination.getByText('Group message', { exact: true }).waitFor();
    await mention.click();
    await page.getByRole('option', { name: 'Zoe Person' }).waitFor();
    await editor.press('Enter');
    await editor.pressSequentially('@Del');
    await page.getByRole('option', { name: 'Delivery bot Bot' }).click();
    await mention.click();
    await page.getByRole('option', { name: 'Review bot Bot' }).click();
    await editor.pressSequentially('Double-check the purchase.');
    await destination.getByText('Mention Zoe', { exact: true }).waitFor();
    await destination
      .getByText('Assign work to Delivery bot and Review bot', { exact: true })
      .waitFor();
    assert.equal(await destination.evaluate((row) => row.scrollWidth <= row.clientWidth), true);
    await submit.click();
    assert.deepEqual(await payload(), {
      content: '@Zoe @Delivery bot @Review bot Double-check the purchase.',
      mentions: { agentIds: ['delivery', 'review'] },
      mentionedUserIds: ['person'],
    });

    const original = page
      .locator('article')
      .filter({ has: page.getByText('First note', { exact: true }) })
      .first();
    const followUp = page.locator('article').filter({ hasText: 'Second note' });
    const human = page.locator('article').filter({ hasText: 'Acknowledged.' });
    const own = page.locator('article').filter({ hasText: 'Sent from this account.' });
    assert.equal(await original.locator('.message-author > span').textContent(), 'Review bot');
    assert.equal(await original.locator('.message-author > small').textContent(), 'Zoe’s Bot');
    assert.equal(await original.locator('.message-avatar .avatar').count(), 1);
    assert.equal(await original.locator('time').count(), 0);
    assert.equal(await followUp.locator('.message-author').count(), 0);
    assert.equal(await followUp.locator('.message-avatar .avatar').count(), 0);
    assert.equal(await followUp.locator('time').count(), 1);
    assert.equal(await human.locator('.message-author').textContent(), 'Zoe');
    assert.equal(await human.locator('.message-avatar [data-portrait]').count(), 1);
    const departed = page.getByRole('article', { name: 'Mira', exact: true });
    assert.equal(await departed.locator('.message-author').textContent(), 'Mira');
    const archived = page.getByRole('article', { name: 'Old reviewer', exact: true });
    assert.equal(await archived.locator('.removed-author').textContent(), 'Removed');
    assert.equal(await archived.locator('.message-author small').count(), 0);
    assert.equal(await own.locator('.message-avatar, .message-author').count(), 0);
    assert.equal(await own.evaluate((row) => row.classList.contains('outgoing')), true);
    assert.equal(await page.locator('.message-date-divider').count(), 1);
    await human.getByTitle('Jump to original message').click();
    assert.equal(await original.evaluate((element) => document.activeElement === element), true);
    await original.getByRole('button', { name: 'Reply to this message' }).click();
    await editor.fill('Thanks for the update.');
    assert.equal(await destination.textContent(), 'Group message');
    await submit.click();
    assert.deepEqual(await payload(), {
      content: 'Thanks for the update.',
      replyToMessageId: 'bot-original',
    });

    await page
      .locator('article')
      .filter({ hasText: 'Draft website' })
      .getByRole('button', { name: 'Reply to this message' })
      .click();
    await editor.fill('Make the heading shorter.');
    await destination.getByText('Assign work to Review bot', { exact: true }).waitFor();
    await submit.click();
    assert.deepEqual(await payload(), {
      content: 'Make the heading shorter.',
      agentId: 'review',
      replyToMessageId: 'website-project',
    });

    await page.goto(`${origin}/?running`);
    await followUp.locator('.message-avatar .avatar').waitFor();
    assert.equal(await followUp.locator('.message-author').count(), 0);
    assert.equal(await followUp.locator('[aria-busy="true"]').count(), 1);

    await page.goto(`${origin}/direct`);
    await destination.getByText('Direct message', { exact: true }).waitFor();
    assert.equal(await mention.count(), 0);
    assert.equal(await human.locator('.message-author').count(), 0);
    assert.equal(await human.locator('.message-avatar .group-person-initial').count(), 1);
  },
);
