import assert from 'node:assert/strict';
import test from 'node:test';
import type { BotAgent, EditableBotProfile } from '../../shared/types';
import { botProfileDraft, botProfileProblem } from '../../web/src/botProfiles';
import { all, agent, harness, json, settingsProps } from './fixtures/botProfilesFixture';
import { fixture, until, writes } from './fixtures/creationFlowFixture';

test('ordinary creation seeds the body color for new Bots and keeps independent material and eyes', async () => {
  const f = await fixture({ avatarBodyColor: '#5232cc' });
  try {
    await f.fill();
    f.profile().props.onAvatarChange({ avatarMaterial: 'matte', avatarEyeColor: '#E9AA46' });
    await f.ui.flush();
    await f.submit();
    await until(f.ui, () => f.opened.length === 1);
    const [created] = writes(f.calls);
    assert.equal(created.body.profile.color, '#5232cc');
    assert.equal(created.body.profile.avatarBodyColor, '#5232cc');
    assert.equal(created.body.profile.avatarMaterial, 'matte');
    assert.equal(created.body.profile.avatarEyeColor, '#E9AA46');
  } finally {
    f.ui.dispose();
  }
});

test('existing Bot settings reload both overrides and can clear either independently', async () => {
  let saved: BotAgent = agent;
  for (const patch of [
    { avatarMaterial: 'glass', avatarEyeColor: '#AD38C4' },
    { avatarMaterial: null },
    { avatarEyeColor: null },
  ] satisfies Partial<EditableBotProfile>[]) {
    const before = saved;
    let submitted = false;
    const ui = await harness(
      'web/src/components/AgentDialog.tsx',
      'AgentSettingsContent',
      { ...settingsProps(), agent: before },
      async (url, init) => {
        assert.equal(String(url), '/api/workspaces/space-a/agents/bot-a');
        assert.equal(init?.method, 'PATCH');
        const body = JSON.parse(String(init.body));
        assert.equal(body.expectedRevision, before.configRevision);
        assert.equal(
          body.avatarMaterial,
          'avatarMaterial' in patch ? patch.avatarMaterial : (before.avatarMaterial ?? undefined),
        );
        assert.equal(
          body.avatarEyeColor,
          'avatarEyeColor' in patch ? patch.avatarEyeColor : before.avatarEyeColor,
        );
        saved = { ...before, ...body, configRevision: crypto.randomUUID() };
        submitted = true;
        return json(saved);
      },
    );
    try {
      await ui.flush();
      const fields = all(ui.tree, (node) => node.type?.name === 'BotProfileFields')[0];
      assert.equal(fields.props.draft.avatarMaterial ?? null, before.avatarMaterial ?? null);
      assert.equal(fields.props.draft.avatarEyeColor ?? null, before.avatarEyeColor ?? null);
      fields.props.onAvatarChange(patch);
      await ui.flush();
      ui.form().props.onSubmit({ preventDefault() {} });
      await ui.flush();
      assert.equal(submitted, true);
    } finally {
      ui.dispose();
    }
  }
  assert.equal(saved.avatarMaterial, null);
  assert.equal(saved.avatarEyeColor, null);
  assert.equal(botProfileDraft(agent).avatarMaterial, undefined);
  assert.equal(botProfileDraft(agent).avatarEyeColor, undefined);
  assert.ok(botProfileProblem({ ...agent, avatarEyeColor: 'not-a-color' }));
});
