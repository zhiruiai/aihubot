import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, type Page } from 'playwright-core';
import { KILO_FREE_PROFILE } from '../../../shared/free-model';
import type { AppSettings, ModelProfile } from '../../../shared/types';
import { agent, other, conversation, selected, empty } from '../fixtures/primaryBotFixture';
import { workspaceEventStream } from '../fixtures/browser/workspaceEventStream';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

const purposeTitle = 'What would you like help with first?';
const purposeChoices = [
  'Writing and editing',
  'Organizing my work',
  'Working with my team',
  'Building software',
  'Learning and tutoring',
  'Exploring ideas',
];
const secondWorkspaceId = '33333333-3333-4333-8333-333333333333';

async function workspaceSession(
  page: Page,
  id: string,
  kind: 'team' | 'personal',
  role: 'owner' | 'member',
) {
  await page.route('**/api/account/session', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'owner', name: 'User' },
        workspaces: [{ id, name: 'Onboarding workspace', kind, role, status: 'active' }],
      },
    }),
  );
}

test(
  'desktop first-run model setup respects workspace, credentials, retry and restart',
  { timeout: 90000 },
  async (t) => {
    const browser = await chromium.launch({
      executablePath:
        process.env.CHROME_EXECUTABLE ||
        (process.platform === 'darwin'
          ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
          : undefined),
    });
    t.after(() => browser.close());
    for (const mode of [
      'own',
      'trial',
      'skip',
      'configured',
      'member',
      'existing',
      'team',
    ] as const) {
      await t.test(mode, async () => {
        const compact = mode === 'skip';
        const context = await browser.newContext({
          viewport: compact ? { width: 360, height: 680 } : { width: 1280, height: 800 },
          colorScheme: compact ? 'dark' : 'light',
        });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(6500);
          const settings: AppSettings = {
            profileId: 'initial',
            profileName: 'Default',
            provider: 'anthropic',
            model: 'initial-model',
            configured: mode === 'configured',
            hasApiKey: mode === 'configured',
            runtime: 'pi',
            workspace: '',
            language: 'en',
          };
          const initial: ModelProfile = {
            id: 'initial',
            name: 'Default',
            provider: 'anthropic',
            model: 'initial-model',
            baseUrl: '',
            vision: false,
            configured: settings.configured,
            hasApiKey: settings.hasApiKey,
            credentialSource: 'none',
          };
          const startChat = {
            ...conversation,
            id: 'chat-0',
            title: other.name,
            agentIds: [other.id],
          };
          const home = await workspaceViewportFixture(page, compact ? empty : selected, {
            agents: compact ? [agent] : [agent, other],
            conversations: compact ? [conversation] : [conversation, startChat],
            ...(mode !== 'existing' && { messages: [] }),
            settings,
          });
          const workspaceId = new URL(home).pathname.slice(3);
          const unexpectedWrites: string[] = [];
          page.on('request', (request) => {
            const { pathname } = new URL(request.url());
            if (
              pathname.startsWith('/api/') &&
              ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()) &&
              !pathname.endsWith('/model-profiles')
            )
              unexpectedWrites.push(request.method() + ' ' + pathname);
          });
          const writes: Record<string, unknown>[] = [];
          const profiles: ModelProfile[] = [initial];
          let reads = 0;
          await page.route('**/model-profiles', async (route) => {
            assert.equal(route.request().headers()['x-openbot-expected-user'], 'owner');
            if (route.request().method() === 'GET') {
              reads++;
              return route.fulfill({ json: { activeProfileId: settings.profileId, profiles } });
            }
            const body = route.request().postDataJSON();
            writes.push(body);
            if (mode === 'trial' && writes.length === 1) {
              // A saved profile can outlive a failed response on the way back to the client.
              profiles.push({
                ...initial,
                ...KILO_FREE_PROFILE,
                id: 'saved-trial',
                configured: true,
              });
              return route.fulfill({ status: 503, json: { error: 'Fixture save failed' } });
            }
            assert.equal(body.activate, true);
            Object.assign(settings, {
              configured: true,
              profileId: body.id ?? 'new',
              provider: body.provider,
              model: body.model,
              profileName: body.name,
              baseUrl: body.baseUrl,
            });
            const savedProfile = {
              ...initial,
              ...settings,
              id: settings.profileId,
              name: body.name,
            };
            const index = profiles.findIndex((profile) => profile.id === savedProfile.id);
            if (index < 0) profiles.push(savedProfile);
            else profiles[index] = savedProfile;
            return route.fulfill({ json: { settings, profile: savedProfile } });
          });
          if (mode === 'member' || mode === 'team')
            await workspaceSession(
              page,
              workspaceId,
              'team',
              mode === 'member' ? 'member' : 'owner',
            );
          await page.goto(home);
          const setup = page.getByRole('dialog', { name: 'Connect a model to your workspace' });
          const purposes = page.getByRole('radiogroup', { name: purposeTitle });
          if (mode === 'configured' || mode === 'member') {
            await page.locator('.app-shell').waitFor();
            assert.equal(await setup.count(), 0);
            assert.equal(reads, 0);
            if (mode === 'configured') {
              await page.locator('.sidebar-settings').click();
              const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
              await dialog.getByRole('button', { name: 'Models', exact: true }).click();
              await page.getByRole('dialog', { name: 'Workspace settings', exact: true }).waitFor();
              await page.keyboard.press('Escape');
              await dialog.waitFor();
              await page.keyboard.press('Escape');
              await dialog.waitFor({ state: 'hidden' });
            }
            assert.equal(await purposes.count(), 0);
            return;
          }
          await setup.waitFor();
          if (mode === 'own') {
            await setup.getByRole('button', { name: 'Connect your own model' }).click();
            const editor = page.getByRole('dialog', { name: 'Connect your own model' });
            await editor.locator('select').selectOption('custom');
            await editor.getByLabel('Model ID', { exact: true }).fill('my-model');
            await editor
              .getByLabel('Custom service URL', { exact: true })
              .fill('https://models.example.test/v1');
            await editor.getByRole('button', { name: 'Save and use in chats' }).click();
            assert.equal(writes.length, 1);
            assert.equal(writes[0].model, 'my-model');
            assert.equal(writes[0].baseUrl, 'https://models.example.test/v1');
            assert.ok(!('apiKey' in writes[0]));
          } else if (mode === 'trial') {
            const trial = setup.getByRole('button', { name: 'Try Kilo without a key' });
            await trial.click();
            await setup.getByRole('alert').waitFor();
            assert.equal(await setup.getByRole('alert').innerText(), 'Fixture save failed');
            await trial.click();
            await setup.waitFor({ state: 'hidden' });
            assert.equal(writes.length, 2);
            assert.equal(writes[1].id, 'saved-trial');
            assert.equal(writes[1].provider, KILO_FREE_PROFILE.provider);
            assert.equal(writes[1].baseUrl, KILO_FREE_PROFILE.baseUrl);
            assert.ok(!('apiKey' in writes[1]));
          } else {
            await setup.getByRole('button', { name: 'Set up later' }).click();
            assert.equal(writes.length, 0);
          }
          await setup.waitFor({ state: 'hidden' });
          if (mode === 'team' || mode === 'existing') {
            await page.getByRole('dialog').waitFor({ state: 'hidden' });
            assert.equal(await purposes.count(), 0);
            assert.deepEqual(unexpectedWrites, []);
            return;
          }
          await purposes.waitFor();
          assert.equal(await purposes.getByRole('radio').count(), purposeChoices.length);
          const start = page.getByRole('button', { name: 'Start chatting' });
          assert.equal(await start.isDisabled(), true);
          for (const choice of purposeChoices)
            assert.equal(
              await purposes.getByRole('radio', { name: choice, exact: true }).count(),
              1,
            );
          if (mode === 'own') {
            await page.getByRole('button', { name: 'Back', exact: true }).click();
            await setup.waitFor();
            await setup.getByRole('button', { name: /my-model.*Edit model/ }).click();
            const saved = page.getByRole('dialog', { name: 'Connect your own model' });
            assert.equal(
              await saved.getByLabel('Model ID', { exact: true }).inputValue(),
              'my-model',
            );
            assert.equal(
              await saved.getByLabel('Custom service URL', { exact: true }).inputValue(),
              'https://models.example.test/v1',
            );
            await saved.getByRole('button', { name: 'Back' }).click();
            await setup.getByRole('button', { name: 'Continue', exact: true }).click();
            await purposes.waitFor();
            assert.equal(writes.length, 1);
            await page.reload();
            await purposes.waitFor();
            const writeChoice = purposes.getByRole('radio', { name: 'Writing and editing' });
            await writeChoice.focus();
            await writeChoice.press('Space');
            await writeChoice.press('ArrowRight');
            assert.equal(
              await purposes.getByRole('radio', { name: 'Organizing my work' }).isChecked(),
              true,
            );
            await purposes.getByRole('radio', { name: 'Learning and tutoring' }).check();
            await start.click();
          } else if (compact) {
            // The fixture starts in English. Use the same event as another window changing language.
            await page.evaluate(() => {
              const key = 'openbot-language';
              localStorage.setItem(key, JSON.stringify({ version: 1, locale: 'zh-CN' }));
              window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
            });
            const chinese = page.getByRole('radiogroup', { name: '你想先让 Bot 帮你做什么？' });
            await chinese.getByRole('radio', { name: '学习与辅导' }).check();
            assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
            assert.equal(
              await chinese.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
              true,
            );
            await page.getByRole('button', { name: '进入对话' }).click();
          } else {
            await purposes.getByRole('radio', { name: 'Building software' }).check();
            await page.getByRole('button', { name: 'Skip for now' }).click();
          }
          await page
            .locator('.chat-header')
            .getByText(agent.name, { exact: true })
            .first()
            .waitFor();
          const draft = page.locator('form.composer textarea');
          await draft.waitFor();
          if (mode === 'trial') assert.equal(await draft.inputValue(), '');
          else {
            assert.match(
              await draft.inputValue(),
              compact ? /学会一个知识点/ : /learn|study|tutor/i,
            );
            await draft.fill('My edited question');
            assert.equal(await draft.inputValue(), 'My edited question');
          }
          assert.deepEqual(unexpectedWrites, []);
          await page.reload();
          await page.locator('.app-shell').waitFor();
          assert.equal(await setup.count(), 0);
          assert.equal(await purposes.count(), 0);
          assert.deepEqual(unexpectedWrites, []);
          if (compact) {
            // Same user, device and server, but a fresh personal workspace starts its own setup.
            await workspaceSession(page, secondWorkspaceId, 'personal', 'owner');
            await workspaceEventStream(page, secondWorkspaceId, 'owner', {
              epoch: 'fixture',
              revision: 0,
            });
            await page.goto(home.replace(workspaceId, secondWorkspaceId));
            await setup.getByRole('button', { name: 'Set up later' }).click();
            await purposes.waitFor();
          }
        } finally {
          await context.close();
        }
      });
    }
  },
);
