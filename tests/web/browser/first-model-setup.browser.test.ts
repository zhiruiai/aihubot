import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { KILO_FREE_PROFILE } from '../../../shared/free-model';
import type { AppSettings, ModelProfile } from '../../../shared/types';
import { workspaceViewportFixture } from '../fixtures/browser/workspaceViewportFixture';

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
    for (const mode of ['own', 'trial', 'skip', 'configured', 'member'] as const) {
      await t.test(mode, async () => {
        const context = await browser.newContext();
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
          const home = await workspaceViewportFixture(page, undefined, { settings });
          const writes: Record<string, unknown>[] = [];
          const profiles = [initial];
          let reads = 0;
          await page.route('**/model-profiles', async (route) => {
            assert.equal(route.request().headers()['x-openbot-expected-user'], 'owner');
            if (route.request().method() === 'GET') {
              reads++;
              return route.fulfill({ json: { activeProfileId: initial.id, profiles } });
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
            return route.fulfill({
              json: {
                settings,
                profile: { ...initial, ...settings, id: settings.profileId, name: body.name },
              },
            });
          });
          if (mode === 'member')
            await page.route('**/api/account/session', (route) =>
              route.fulfill({
                json: {
                  authenticated: true,
                  user: { id: 'owner', name: 'User' },
                  workspaces: [
                    {
                      id: new URL(home).pathname.slice(3),
                      name: 'Team',
                      kind: 'team',
                      role: 'member',
                      status: 'active',
                    },
                  ],
                },
              }),
            );
          await page.goto(home);
          const setup = page.getByRole('dialog', { name: 'Connect a model to your workspace' });
          if (mode === 'configured' || mode === 'member') {
            await page.locator('.app-shell').waitFor();
            assert.equal(await setup.count(), 0);
            assert.equal(reads, 0);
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
          await page.getByRole('dialog').waitFor({ state: 'hidden' });
          await page.reload();
          await page.locator('.app-shell').waitFor();
          assert.equal(await setup.count(), 0);
          if (mode === 'skip')
            await page
              .getByRole('button', { name: 'Connect a model to get your Bots working' })
              .waitFor();
        } finally {
          await context.close();
        }
      });
    }
  },
);
