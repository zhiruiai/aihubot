import assert from 'node:assert/strict';
import test from 'node:test';
import { systemBotReceipt } from '../../web/src/systemBots';
import type { ConfirmedBotInstall } from '../../web/src/botTemplates';
import {
  all,
  component,
  harness,
  storage,
  userId,
  workspaceId,
} from './fixtures/creationFlowFixture';
import { starterBotPacks, starterTeamMemberPacks } from '../../web/src/starterSkillPacks';
import { starterTemplates } from '../../web/src/starterTemplates';
import teamTemplates from '../../shared/team-starter-templates.json';

const catalogFile = 'web/src/components/templates/TemplateLibrary.tsx';
const teamFile = 'web/src/components/team/TeamStarterPicker.tsx';

test('every built-in Bot and newly created team role previews localized real skill packs', () => {
  for (const language of ['zh-CN', 'en'] as const) {
    for (const bot of starterTemplates()) {
      const packs = starterBotPacks(bot.id, language);
      assert.ok(packs.length, bot.id);
      assert.equal(new Set(packs.map((pack) => pack.id)).size, packs.length);
      assert.ok(packs.every((pack) => pack.name && pack.description && pack.instructions));
    }
    for (const team of teamTemplates[language])
      for (const member of team.draft.members)
        assert.ok(starterTeamMemberPacks(team.id, member.key, language).length, member.key);
  }
});

test('Bot Gallery exposes built-in Bots, read-only teams and published templates in one place', async () => {
  const ui = await harness(catalogFile, 'TemplateLibrary', {
    owner: false,
    scope: { ticket: () => 1, current: () => true },
    onClose() {},
  });
  const picker = await harness(teamFile, 'TeamStarterPicker', { disabled: false });
  try {
    await ui.flush();
    assert.equal(component(ui.tree, 'Dialog').props.title, 'Bot 广场');
    assert.equal(ui.button('aihubot 原创').props['aria-selected'], true);
    ui.button('系统 Bot').props.onClick();
    await ui.flush();
    assert.equal(component(ui.tree, 'SystemBotDirectory').props.canOpen, false);
    ui.button('aihubot 原创').props.onClick();
    await ui.flush();
    assert.ok(component(ui.tree, 'StarterTemplateCatalog'));
    ui.button('团队模板').props.onClick();
    await ui.flush();
    assert.ok(component(ui.tree, 'TeamStarterPicker'));
    await picker.flush();
    picker.button('产品发布小组').props.onClick();
    await picker.flush();
    assert.match(picker.copy, /岗位专长/);
    assert.match(
      picker.copy,
      new RegExp(
        starterTeamMemberPacks('launch', teamTemplates['zh-CN'][0].draft.members[0].key, 'zh-CN')[0]
          .name,
      ),
    );
    assert.equal(
      all(picker.tree, (node) => node.props?.className === 'smart-team-actions').length,
      0,
    );
    assert.ok(ui.button('用户发布'));
  } finally {
    picker.dispose();
    ui.dispose();
  }
});

test('a grade template reopens the chosen existing group without creating another team', async () => {
  const rooms = [
    {
      id: 'one',
      title: '晨读小组',
      isGroup: true,
      teamBrief: { starterTemplateId: 'school-grade-07' },
    },
    {
      id: 'two',
      title: '晚间辅导',
      isGroup: true,
      teamBrief: { starterTemplateId: 'school-grade-07' },
    },
    {
      id: 'other',
      title: '高三复习',
      isGroup: true,
      teamBrief: { starterTemplateId: 'school-grade-12' },
    },
  ];
  const opened: string[] = [];
  const picker = await harness(teamFile, 'TeamStarterPicker', {
    disabled: false,
    existingTeams: { conversations: rooms, open: (chat: { id: string }) => opened.push(chat.id) },
    onUseAndOpen: () => assert.fail('Opening an existing room must not install the template again'),
  });
  try {
    await picker.flush();
    picker.button('初中').props.onClick();
    await picker.flush();
    picker
      .button(teamTemplates['zh-CN'].find((item) => item.id === 'school-grade-07')!.draft.title)
      .props.onClick();
    await picker.flush();
    assert.ok(picker.button('打开已有群聊 · 晨读小组'));
    assert.doesNotMatch(picker.copy, /高三复习/);
    picker.button('打开已有群聊 · 晚间辅导').props.onClick();
    assert.deepEqual(opened, ['two']);
  } finally {
    picker.dispose();
  }
});

test('direct use retries the same stock request across reopening and keeps authoritative skill rows', async () => {
  const packs = starterBotPacks('research', 'zh-CN');
  const profile = starterTemplates().find((entry) => entry.id === 'research')!.profile;
  const agent = { ...profile, id: 'created-bot', status: 'idle' as const };
  const result: ConfirmedBotInstall = {
    agent,
    conversation: {
      id: 'created-chat',
      title: agent.name,
      agentIds: [agent.id],
      isGroup: false,
      pinned: false,
      unread: 0,
      updatedAt: '',
    },
    skills: packs.map((pack, index) => ({
      id: `skill-${index}`,
      agentId: agent.id,
      name: pack.id,
      description: pack.description,
      content: pack.instructions,
      status: 'active',
      version: 1,
      createdAt: '',
      skillPackage: {
        format: 'agent-skills',
        root: pack.id,
        frontmatter: {
          name: pack.id,
          description: pack.description,
          metadata: { title: pack.name },
        },
        files: [],
      },
    })),
  };
  const submitted: unknown[] = [];
  const opened: ConfirmedBotInstall[] = [];
  const sessionStorage = storage();
  const props = {
    workspaceId,
    userId,
    owner: true,
    scope: {
      ticket: () => 1,
      current: () => true,
      async request(path: string, method: string, body: unknown) {
        assert.equal(path, '/starter-bots');
        assert.equal(method, 'POST');
        submitted.push(JSON.parse(JSON.stringify(body)));
        if (submitted.length === 1) throw new Error('Response lost');
        return result;
      },
    },
    onCreated: (value: ConfirmedBotInstall) => opened.push(value),
    onClose() {},
  };
  for (const attempt of [1, 2]) {
    const ui = await harness(catalogFile, 'TemplateLibrary', props, { window: { sessionStorage } });
    try {
      await ui.flush();
      ui.button('aihubot 原创').props.onClick();
      await ui.flush();
      const install = component(ui.tree, 'StarterTemplateCatalog').props.onInstall;
      await install('research', 'zh-CN');
      await ui.flush();
      assert.equal(opened.length, attempt === 1 ? 0 : 1);
      if (attempt === 1)
        assert.match(component(ui.tree, 'StarterTemplateCatalog').props.installError, /重试/);
    } finally {
      ui.dispose();
    }
  }
  assert.deepEqual(submitted[0], submitted[1]);
  assert.match((submitted[0] as { requestId: string }).requestId, /^[a-f0-9-]{36}$/);
  assert.deepEqual(opened, [result]);
});

test('old and current skill assistant receipts resolve to one identity', () => {
  for (const role of ['skill-creator', 'skill-finder'] as const) {
    const receipt = {
      systemBot: role,
      agentId: 'a',
      conversationId: 'c',
      agent: { id: 'a', name: 'Skill Assistant', role: 'Skills', systemBot: role },
      conversation: { id: 'c', title: 'Skills', isGroup: false, agentIds: ['a'] },
    };
    assert.equal(systemBotReceipt(receipt, 'skill-finder').agent.systemBot, 'skill-finder');
    assert.equal(systemBotReceipt(receipt, 'skill-creator').conversation.id, 'c');
    assert.throws(() =>
      systemBotReceipt({ ...receipt, agent: { ...receipt.agent, systemBot: 'recruiter' } }, role),
    );
    assert.throws(() => systemBotReceipt({ ...receipt, systemBot: 'recruiter' }, role));
  }
});
