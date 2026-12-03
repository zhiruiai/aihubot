import { workspaceEventStream } from '../fixtures/browser/workspaceEventStream';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import type { Message } from '../../../shared/types';

const workspace = '11111111-1111-4111-8111-111111111111';
const group = '33333333-3333-4333-8333-333333333333';
const api = `/api/workspaces/${workspace}`;
const publicMedia = 'https://media.example.com';
const bot = { id: 'designer', name: 'Designer', role: 'Design', color: '#347688', avatar: 'orb' };
const person = { id: 'owner', name: 'Member', email: 'member@example.test' };
const date = '2026-09-01T10:00:00Z';
function messages(conversationId: string): Message[] {
  const base = {
    conversationId,
    createdAt: date,
    role: 'assistant',
    agentId: bot.id,
    status: 'done',
  } as const;
  const review = {
    version: 1,
    subject: 'lunar-phases',
    outcome: 'repaired',
    sampledFrames: 9,
    source: 'phase-simulation',
  };
  return [
    {
      ...base,
      role: 'user',
      userId: person.id,
      id: 'original',
      kind: 'text',
      content: 'Make a Moon phase diagram and a video for class.',
    },
    {
      ...base,
      id: 'gallery',
      kind: 'text',
      content: [
        ...Array.from({ length: 7 }, (_, i) => `![Study ${i}](${publicMedia}/study-${i}.png)`),
        `![Repeat](${publicMedia}/study-0.png)`,
      ].join('\n\n'),
    },
    {
      ...base,
      id: 'links',
      kind: 'text',
      content: `[![Diagram](${publicMedia}/diagram.png)](https://example.org/design)\n\n${publicMedia}/walkthrough.mp4\n\n![Missing](${publicMedia}/missing.png)\n\n\`https://example.org/code.png\`\n\n![private](https://127.0.0.1/private.png)`,
    },
    {
      ...base,
      id: 'image',
      kind: 'file',
      content: 'handout.png',
      metadata: {
        name: 'handout.png',
        fileId: 'picture',
        size: 1024,
        mimeType: 'image/png',
        mediaReview: {
          version: 1,
          subject: 'lunar-phases',
          outcome: 'passed',
          source: 'phase-simulation',
        },
      },
    },
    {
      ...base,
      id: 'forwarded',
      kind: 'file',
      content: 'See the second example',
      metadata: {
        name: 'examples.mp4',
        fileId: 'examples',
        size: 4096,
        sharedDelivery: true,
        mediaReview: review,
      },
    },
    {
      ...base,
      role: 'user',
      userId: person.id,
      id: 'video',
      kind: 'file',
      content: 'lesson.mp4',
      metadata: { name: 'lesson.mp4', fileId: 'movie', size: 4096, mediaReview: review },
    },
  ];
}
test(
  'Bot and collaboration timelines display scoped deliverables and load public media only on demand',
  { timeout: 90_000 },
  async (t) => {
    const [bundle, picture, movie] = await Promise.all([
      build({
        stdin: {
          contents: `
      import './web/src/styles.css'; import './web/src/theme.css';
      import {createRoot} from 'react-dom/client';
      import {initializeLanguage} from './web/src/i18n';
      import {LocalizedRoot} from './web/src/i18n/LocalizedRoot';
      initializeLanguage().setLanguage('en');
      createRoot(document.getElementById('root')).render(<LocalizedRoot/>);`,
          resolveDir: process.cwd(),
          loader: 'tsx',
        },
        bundle: true,
        write: false,
        outdir: 'fixture-dist',
        format: 'iife',
        jsx: 'automatic',
        platform: 'browser',
        define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
        logLevel: 'silent',
      }),
      readFile('web/public/icon-192.png'),
      readFile('docs/showcase-work/editorial/film.mp4'),
    ]);
    const js = bundle.outputFiles!.find((f) => f.path.endsWith('.js'))!.text;
    const css = bundle.outputFiles!.find((f) => f.path.endsWith('.css'))!.text;
    const browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        (process.platform === 'darwin'
          ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
          : undefined),
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await workspaceEventStream(page, workspace, 'owner', { epoch: 'fixture', revision: 0 });
    page.setDefaultTimeout(8500);
    const requests: string[] = [];
    const actors: string[] = [];
    const resumes: string[] = [];
    const files = createServer((req, res) => {
      const path = req.url || '';
      if (!path.endsWith('/download')) {
        res.writeHead(404).end();
        return;
      }
      requests.push(path);
      const actor = req.headers['x-openbot-expected-user'];
      if (Array.isArray(actor) || actor) actors.push(String(actor));
      const video = path.endsWith('/movie/download');
      res
        .writeHead(200, {
          'Content-Type': video ? 'video/mp4' : 'image/png',
          'Content-Disposition': 'attachment; filename="fixture"',
        })
        .end(video ? movie : picture);
    });
    files.listen(0, '127.0.0.1');
    await once(files, 'listening');
    t.after(() => {
      files.close();
    });
    const bound = files.address();
    assert.ok(bound && typeof bound === 'object');
    const origin = 'http://127.0.0.1:' + bound.port;
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === publicMedia) {
        requests.push(url.pathname);
        assert.equal(req.headers().referer, undefined);
        assert.equal(req.headers().cookie, undefined);
        if (url.pathname === '/missing.png') return route.abort();
        const video = url.pathname.endsWith('.mp4');
        return route.fulfill({
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Content-Type': video ? 'video/mp4' : 'image/png',
          },
          body: video ? movie : picture,
        });
      }
      if (url.origin !== origin) throw Error('Unexpected request: ' + url.origin);
      if (req.resourceType() === 'document' && !url.pathname.startsWith('/api/'))
        return route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><link rel="icon" href="data:,"><style>${css}</style><div id="root"></div><script src="/fixture.js"></script>`,
        });
      if (url.pathname === '/fixture.js')
        return route.fulfill({ contentType: 'text/javascript', body: js });
      if (url.pathname === '/api/account/session')
        return route.fulfill({
          json: {
            authenticated: true,
            user: person,
            workspaces: [
              { id: workspace, name: 'Studio', kind: 'personal', role: 'owner', status: 'active' },
            ],
          },
        });
      const conversation = {
        id: 'chat',
        title: bot.name,
        agentIds: [bot.id],
        isGroup: false,
        updatedAt: date,
        unread: 0,
      };
      if (url.pathname === api + '/bootstrap')
        return route.fulfill({
          json: {
            sync: { epoch: 'fixture', revision: 0 },
            agents: [bot],
            conversations: [conversation],
            messages: messages('chat'),
            files: [],
            skills: [],
            routines: [],
            memories: [],
            apps: [],
            settings: { configured: true },
            computer: { status: 'disconnected' },
            runningRequests: [],
            runningConversationIds: [],
          },
        });
      if (url.pathname === api + '/conversations/' + group + '/shared')
        return route.fulfill({
          json: {
            conversation: {
              ...conversation,
              id: group,
              title: 'Studio group',
              isGroup: true,
              hasOtherPeople: true,
            },
            agents: [bot],
            members: [{ ...person, userId: person.id, role: 'owner' }],
            messages: messages(group),
            canManage: true,
            shared: true,
          },
        });
      if (url.pathname.endsWith('/lunar-lessons/pending')) {
        assert.equal(req.headers()['x-openbot-expected-user'], person.id);
        return route.fulfill({
          json: { items: [{ inputMessageId: 'original', agentId: bot.id, state: 'retryable' }] },
        });
      }
      if (url.pathname.endsWith('/lunar-lessons/original/retry')) {
        assert.equal(req.method(), 'POST');
        assert.equal(req.headers()['x-openbot-expected-user'], person.id);
        assert.deepEqual(req.postDataJSON(), { agentId: bot.id });
        resumes.push(url.pathname);
        return route.fulfill({ status: 202, json: { state: 'running' } });
      }
      if (url.pathname.endsWith('/download')) return route.continue();
      return route.fulfill({ status: 404, json: {} });
    });
    for (const [path, base] of [
      [`/w/${workspace}?conversation=chat`, api],
      [`/group/${workspace}/${group}`, api + '/conversations/' + group],
    ]) {
      requests.length = 0;
      await page.goto(origin + path);
      const image = page.getByRole('button', { name: 'Enlarge handout.png' });
      await page.locator('.chat-media-file-image').scrollIntoViewIfNeeded();
      await image.waitFor();
      const reviews = page.locator('.chat-media-review');
      assert.equal(await reviews.count(), 2);
      assert.match(await reviews.first().innerText(), /Scientific diagram/);
      const review = reviews.last();
      assert.match(await review.innerText(), /Lunar phase corrected and rechecked/);
      assert.match(await review.innerText(), /9 frames checked/);
      assert.match(await review.innerText(), /Scientific animation/);
      const resume = page.getByRole('button', { name: 'Resume this lesson' });
      await resume.click();
      await resume.waitFor({ state: 'detached' });
      assert.ok(
        resumes.includes(
          api +
            '/conversations/' +
            (base === api ? 'chat' : group) +
            '/lunar-lessons/original/retry',
        ),
      );
      if (base === api) {
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 844 });
          for (const [id, edge] of [
            ['image', 'left'],
            ['video', 'right'],
          ] as const) {
            const geometry = await page.locator('#message-' + id).evaluate((row, edge) => {
              const bubble = row.querySelector('.message-bubble')!;
              const card = bubble.querySelector('.chat-media-delivery')!;
              const content = row.querySelector('.message-content')!;
              return {
                bubble: bubble.getBoundingClientRect().width,
                card: card.getBoundingClientRect().width,
                position: Math.abs(
                  card.getBoundingClientRect()[edge] - content.getBoundingClientRect()[edge],
                ),
                padding: getComputedStyle(bubble).padding,
                background: getComputedStyle(bubble).backgroundColor,
              };
            }, edge);
            assert.ok(geometry.card > 180);
            assert.ok(Math.abs(geometry.bubble - geometry.card) < 1);
            assert.ok(geometry.position < 1);
            assert.equal(geometry.padding, '0px');
            assert.equal(geometry.background, 'rgba(0, 0, 0, 0)');
          }
          const forwarded = page.locator('#message-forwarded .message-bubble');
          assert.match(await forwarded.innerText(), /See the second example/);
          assert.ok(
            await forwarded.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft) > 0),
          );
        }
      }
      assert.ok(requests.includes(base + '/files/picture/download'));
      assert.ok(
        !requests.some(
          (url) => url.endsWith('.png') || url.includes('movie') || url.endsWith('.mp4'),
        ),
      );
      assert.equal(await page.getByRole('button', { name: /Load image · Study / }).count(), 6);
      assert.equal(
        await page.getByRole('link', { name: 'Study 6', exact: true }).getAttribute('href'),
        publicMedia + '/study-6.png',
      );
      assert.equal(
        await page.getByRole('link', { name: 'Repeat', exact: true }).getAttribute('href'),
        publicMedia + '/study-0.png',
      );
      const imageButton = page.getByRole('button', { name: 'Load image · Diagram' });
      await imageButton.click();
      const remote = page.getByRole('button', { name: 'Enlarge Diagram' });
      await remote.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Diagram' });
      await dialog.locator('img').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await dialog.count(), 0);
      assert.ok(await remote.evaluate((el) => el === document.activeElement));
      const downloadLink = page.getByRole('link', { name: 'Download handout.png' });
      assert.equal(await downloadLink.getAttribute('href'), base + '/files/picture/download');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        downloadLink.press('Enter'),
      ]);
      const file = await download.path();
      assert.ok(file);
      assert.deepEqual(await readFile(file), picture);
      assert.ok(
        await page
          .locator('.chat-media-delivery')
          .first()
          .evaluate((tile) => {
            const media = tile.querySelector('.chat-media-file')!.getBoundingClientRect();
            const controls = tile.querySelector('.file-card')!.getBoundingClientRect();
            return (
              Math.abs(media.width - controls.width) < 1 &&
              Math.abs(
                controls.top -
                  tile.querySelector('.chat-media-review')!.getBoundingClientRect().bottom,
              ) < 1 &&
              Math.abs(
                tile.querySelector('.chat-media-review')!.getBoundingClientRect().top -
                  media.bottom,
              ) < 1
            );
          }),
      );
      const sourceFooter = page.locator('.chat-media-footer').filter({
        has: page.getByRole('link', { name: 'example.org', exact: true }),
      });
      assert.equal(
        await sourceFooter.getByRole('link').getAttribute('href'),
        'https://example.org/design',
      );
      await sourceFooter.getByRole('button', { name: 'Copy source link' }).click();
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        'https://example.org/design',
      );
      await page.getByRole('button', { name: 'Play video · walkthrough.mp4' }).click();
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll('video')).some(
          (el) => el.controls && el.videoWidth > 0 && el.currentTime > 0,
        ),
      );
      await page.getByRole('button', { name: 'Load image · Missing' }).click();
      await page.getByRole('button', { name: 'Preview unavailable · Retry · Missing' }).waitFor();
      assert.ok(!requests.includes(base + '/files/movie/download'));
      await page.getByRole('button', { name: 'Play video · lesson.mp4' }).click();
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll('video')).some(
          (el) => el.src.startsWith('blob:') && el.videoWidth > 0 && el.currentTime > 0,
        ),
      );
      for (const el of await page.locator('.chat-media').all())
        assert.ok(await el.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    }
    assert.ok(actors.length >= 4 && actors.every((v) => v === person.id));
    assert.deepEqual(errors, []);
  },
);
