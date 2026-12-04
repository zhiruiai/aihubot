import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compile,
  json,
  all,
  harness,
  workspaceId,
  userId,
  agents,
  env,
  checkbox,
  plan,
} from './fixtures/groupRecipientsFixture';

test('actual smart-team editor accepts seven members, allows an eighth and preserves legacy one-member plans for explicit correction before commit', async () => {
  for (const initial of [7, 1]) {
    const state = plan(initial),
      writes: any[] = [];
    const ui = await harness(
      'web/src/components/SmartTeamPanel.tsx',
      'SmartTeamContent',
      {
        agents,
        workspaceId,
        userId,
        modelConfigured: true,
        modelLabel: 'GLM',
        initialPlanId: state.id,
        onBusy() {},
        onDirty() {},
        onCreated() {},
      },
      async (url, init) => {
        if (init?.method === 'GET') return json(state);
        writes.push(JSON.parse(String(init?.body)));
        if (String(url).endsWith('/revise'))
          return json({ ...state, revision: 'revised', draft: writes.at(-1).draft });
        return json({
          ...state,
          status: 'committed',
          result: {
            conversationId: 'group-a',
            createdAgentIds: [],
            memberAgentIds: state.draft.members.map((member) => member.agentId),
            leadAgentId: 'bot-1',
          },
        });
      },
      env(),
    );
    try {
      await ui.flush();
      if (initial === 7) {
        const add = ui.button('添加成员');
        assert.equal(add.props.disabled, false);
        ui.button('确认创建协作团队').props.onClick();
        await ui.flush();
        assert.equal(writes.length, 1);
        assert.equal(writes[0].draft.members.length, 7);
      } else {
        ui.button('确认创建协作团队').props.onClick();
        await ui.flush();
        assert.equal(writes.length, 0);
        assert.match(ui.copy, /至少选择 2 位/);
        ui.field('群聊名称').props.onChange({ target: { value: '保留旧的单人成稿' } });
        await ui.flush();
        ui.button('保存草稿').props.onClick();
        await ui.flush();
        assert.equal(writes.length, 1);
        assert.equal(
          writes[0].draft.members.length,
          1,
          'saving the old draft does not create a group',
        );
        ui.button('添加成员').props.onClick();
        await ui.flush();
        assert.equal(
          all(ui.tree, (node) => node.props?.className === 'smart-team-member').length,
          2,
        );
        assert.equal(ui.button('移除成员 1').props.disabled, true);
      }
    } finally {
      ui.dispose();
    }
  }
  const { parseBotTeamProposal } = await compile('web/src/components/BotTeamProposalCard.tsx');
  const ready = plan(7);
  const card = {
    planId: ready.id,
    revision: ready.revision,
    status: ready.status,
    goal: ready.goal,
    ...ready.draft,
    members: ready.draft.members.map((member, index) => ({
      ...member,
      name: agents[index].name,
      role: agents[index].role,
    })),
  };
  assert.ok(parseBotTeamProposal(card));
  assert.equal(
    parseBotTeamProposal({
      ...card,
      members: [...card.members, { ...card.members[0], key: card.members[0].key }],
    }),
    undefined,
  );
});

test('existing seven-Bot groups can change leaders and add an eighth member in one save, and a one-member group stays editable', async () => {
  for (const count of [7, 1]) {
    let stored = {
      id: 'legacy-group',
      title: '既有群',
      agentIds: agents.slice(0, count).map((agent) => agent.id),
      isGroup: true,
      updatedAt: '2026-11-05T00:00:00Z',
      unread: 0,
      pinned: false,
    };
    const bodies: any[] = [];
    const ui = await harness(
      'web/src/components/GroupSettingsDialog.tsx',
      'GroupSettingsContent',
      { conversation: stored, agents, workspaceId, userId, onClose() {}, onSaved() {} },
      async (_url, init) => {
        if (init?.method === 'GET') return json({ conversation: stored, revision: 'a'.repeat(64) });
        const body = JSON.parse(String(init?.body));
        bodies.push(body);
        stored = { ...stored, ...body };
        return json({ conversation: stored, revision: 'b'.repeat(64) });
      },
      env(),
    );
    try {
      await ui.flush();
      if (count === 7) {
        const add = checkbox(ui, '群聊成员 伙伴8');
        assert.equal(add.props.disabled, false);
        add.props.onChange({ target: { checked: true } });
        await ui.flush();
        ui.field('负责人').props.onChange({ target: { value: 'bot-7' } });
        await ui.flush();
        ui.form().props.onSubmit({ preventDefault() {} });
        await ui.flush();
        assert.equal(bodies[0].agentIds.length, 8);
        assert.equal(bodies[0].agentIds[0], 'bot-7');
        assert.equal(bodies[0].agentIds.at(-1), 'bot-8');
      } else {
        ui.field('群聊名称').props.onChange({ target: { value: '继续使用单人工作组' } });
        await ui.flush();
        ui.form().props.onSubmit({ preventDefault() {} });
        await ui.flush();
        assert.equal(bodies[0].agentIds.length, 1);
      }
    } finally {
      ui.dispose();
    }
  }
});
