import { AVATAR_MATERIALS, type Conversation } from '../../shared/types';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { starterTemplates, filterStarterTemplates } from '../../web/src/starterTemplates';
import { botProfileProblem, type BotProfileDraft } from '../../web/src/botProfiles';
import { initializeLanguage } from '../../web/src/i18n';
import { isFoundationSkill } from '../../web/src/foundationSkills';
import {
  localPacks,
  starterBotPacks,
  starterTeamMemberPacks,
} from '../../web/src/starterSkillPacks';
import {
  all,
  click,
  component,
  fixture,
  harness,
  json,
  receipt,
  storage,
  text,
  userId,
  workspaceId,
  writes,
  until,
} from './fixtures/creationFlowFixture';

test('bilingual role and capability profiles are valid independent starting points without portable secrets or scheduled work', () => {
  const asset = (path: string) =>
    readFileSync(new URL(`../../${path}/bot-starter-templates.json`, import.meta.url));
  assert.deepEqual(asset('mobile/assets/templates'), asset('shared'));
  const language = initializeLanguage();
  try {
    for (const locale of ['zh-CN', 'en'] as const) {
      language.setLanguage(locale);
      const items = starterTemplates();
      const expanded = items.slice(17);
      assert.deepEqual(
        items.slice(0, 17).map((item) => [item.id, item.profile.avatar, item.profile.color]),
        [
          ['research', 'orb', '#9363ed'],
          ['writing', 'leaf', '#0ac987'],
          ['coordination', 'arch', '#3294f9'],
          ['engineering', 'gem', '#ff871f'],
          ['organization', 'drop', '#e65e91'],
          ['briefing', 'spark', '#b96b22'],
          ['support', 'arch', '#32766d'],
          ['analysis', 'gem', '#187f9a'],
          ['recruitment', 'arch', '#8b5eaa'],
          ['skill-curator', 'spark', '#9363ed'],
          ['connector-builder', 'arch', '#32766d'],
          ['engineering-lead', 'gem', '#ff871f'],
          ['frontend-designer', 'leaf', '#0ac987'],
          ['feishu-assistant', 'drop', '#3294f9'],
          ['dingtalk-assistant', 'arch', '#187f9a'],
          ['wecom-assistant', 'leaf', '#0ac987'],
          ['content-operations', 'spark', '#187f9a'],
        ],
      );
      assert.deepEqual(expanded.map(({ id }) => id).sort(), [
        'design-review',
        'image-alt-text',
        'inbox-triage',
        'interview-coordinator',
        'meeting-recap',
        'product-scope',
        'prospect-research',
        'release-acceptance',
        'sales-call-review',
        'search-content-brief',
      ]);
      assert.ok(new Set(expanded.map(({ profile }) => profile.avatar)).size >= 4);
      assert.ok(new Set(expanded.map(({ profile }) => profile.avatarMaterial)).size >= 4);
      assert.ok(
        expanded.every(({ profile }) => AVATAR_MATERIALS.includes(profile.avatarMaterial!)),
      );
      assert.equal(
        items.find((item) => item.id === 'engineering')?.category,
        locale === 'en' ? 'Engineering' : '编程',
      );
      for (const item of items) {
        assert.equal(botProfileProblem(item.profile), '');
        assert.deepEqual(Object.keys(item.profile).sort(), [
          'avatar',
          'avatarImageId',
          ...(item.profile.avatarMaterial ? ['avatarMaterial'] : []),
          'color',
          'description',
          'instructions',
          'name',
          'role',
        ]);
        assert.equal(item.profile.avatarImageId, null);
        assert.ok(item.profile.instructions.length > 200);
        assert.doesNotMatch(
          JSON.stringify(item),
          /apiKey|token|endpoint|installCount|authorId|https?:\/\//,
        );
      }
      assert.equal(
        filterStarterTemplates(
          items,
          locale === 'en' ? 'evidence' : '证据',
          locale === 'en' ? 'Research' : '研究',
        ).length,
        1,
      );
      assert.equal(filterStarterTemplates(items, 'no-such-template').length, 0);
      assert.deepEqual(
        filterStarterTemplates(items, '', locale === 'en' ? 'Enterprise' : '企业协作').map(
          (item) => item.id,
        ),
        ['feishu-assistant', 'dingtalk-assistant', 'wecom-assistant'],
      );
      items[0].profile.instructions = 'Local edit';
      assert.notEqual(starterTemplates()[0].profile.instructions, 'Local edit');
    }
  } finally {
    language.setLanguage('zh-CN');
  }
});

test('starter roles extend the common capabilities with usable role-specific instructions', () => {
  for (const language of ['en', 'zh-CN'] as const) {
    const base = localPacks([], language);
    assert.equal(base.length, 8);
    for (const [role, ids] of [
      ['engineering', ['systematic-debugging', 'behavior-first']],
      ['engineering-lead', ['release-review']],
      ['frontend-designer', ['website-delivery']],
    ] as const) {
      const skills = starterBotPacks(role, language);
      assert.deepEqual(
        skills.filter(({ id }) => !isFoundationSkill(id)).map(({ id }) => id),
        ids,
      );
      assert.equal(new Set(skills.map(({ id }) => id)).size, ids.length + base.length);
      assert.ok(skills.every(({ instructions }) => instructions.trim().length > 0));
    }
    const tutor = starterTeamMemberPacks('study', 'guide', language);
    assert.deepEqual(
      tutor.filter(({ id }) => !isFoundationSkill(id)).map(({ id }) => id),
      ['guided-learning', 'pep-math-practice'],
    );
    assert.deepEqual(
      localPacks(['frontend-design', 'frontend-design'], language).map(({ id }) => id),
      base.map(({ id }) => id),
    );
  }
});

test('catalog search, category, full instruction preview and explicit selection issue no requests', async () => {
  let requests = 0;
  const chosen: BotProfileDraft[] = [];
  const ui = await harness(
    'web/src/components/StarterTemplateCatalog.tsx',
    'StarterTemplateCatalog',
    { canCreate: true, current: () => true, onChoose: (p: BotProfileDraft) => chosen.push(p) },
    {
      fetch: async () => {
        requests++;
        throw Error('No network expected');
      },
    },
  );
  try {
    await ui.flush();
    assert.equal(all(ui.tree, (n) => n.props?.className?.startsWith('starter-card')).length, 4);
    const search = all(ui.tree, (n) => n.type === 'input')[0];
    search.props.onChange({ target: { value: '不存在的模板' } });
    await ui.flush();
    assert.match(ui.copy, /没有匹配/);
    search.props.onChange({ target: { value: '' } });
    await ui.flush();
    const categories = all(ui.tree, (n) => n.type === 'option');
    assert.equal(categories.filter((item) => item.props.value === '企业协作').length, 1);
    const filter = all(ui.tree, (n) => n.type === 'select')[0];
    filter.props.onChange({ target: { value: '编程' } });
    await ui.flush();
    const cards = all(ui.tree, (n) => n.props?.className?.startsWith('starter-card'));
    assert.equal(cards.length, 1);
    cards[0].props.onClick();
    await ui.flush();
    const preview = component(ui.tree, 'BotTemplatePreview');
    assert.match(preview.props.blueprint.profile.instructions, /代码约定/);
    assert.deepEqual(
      Array.from(preview.props.blueprint.skills, (skill: any) => skill.name),
      starterBotPacks('engineering', 'zh-CN').map((pack) => pack.name),
    );
    assert.deepEqual(Array.from(preview.props.blueprint.routines), []);
    assert.equal(chosen.length, 0);
    await click(ui, '使用模板并编辑');
    assert.equal(chosen.length, 1);
    assert.equal(chosen[0].name, '编程助手');
    assert.equal(requests, 0);
  } finally {
    ui.dispose();
  }
});

test('read-only viewers can inspect while stale or unmounted catalog callbacks cannot apply a profile', async () => {
  let live = true,
    selected = 0;
  const ui = await harness(
    'web/src/components/StarterTemplateCatalog.tsx',
    'StarterTemplateCatalog',
    {
      canCreate: false,
      current: () => live,
      onChoose: () => {
        selected++;
      },
    },
  );
  try {
    await ui.flush();
    all(ui.tree, (n) => n.props?.className?.startsWith('starter-card'))[0].props.onClick();
    await ui.flush();
    assert.match(ui.copy, /只有空间拥有者/);
    assert.equal(
      all(ui.tree, (n) => n.type === 'button' && text(n) === '使用模板并编辑').length,
      0,
    );
    ui.setProps({ canCreate: true });
    await ui.flush();
    const apply = ui.button('使用模板并编辑').props.onClick;
    live = false;
    apply();
    assert.equal(selected, 0);
    live = true;
    ui.setProps({ canCreate: false });
    await ui.flush();
    apply();
    assert.equal(selected, 0);
    ui.setProps({ canCreate: true });
    await ui.flush();
    const final = ui.button('使用模板并编辑').props.onClick;
    ui.dispose();
    final();
    assert.equal(selected, 0);
  } finally {
    ui.dispose();
  }
});

test('selecting a starter fills editable profile fields; only the existing confirmed durable creation submits it', async () => {
  const f = await fixture();
  try {
    const oldSubmit = all(f.ui.tree, (n) => n.type === 'form')[0].props.onSubmit;
    await click(f.ui, '从原创模板开始');
    oldSubmit({ preventDefault() {} });
    await f.ui.flush();
    assert.equal(writes(f.calls).length, 0);
    const picker = component(f.ui.tree, 'StarterTemplateCatalog');
    const engineering = starterTemplates().find((item) => item.id === 'engineering-lead')!;
    const origin = { id: engineering.id, language: 'zh-CN' } as const;
    picker.props.onChoose(engineering.profile, origin);
    await f.ui.flush();
    const fields = f.profile();
    assert.equal(fields.props.draft.name, engineering.profile.name);
    assert.equal(fields.props.draft.instructions, engineering.profile.instructions);
    const capabilities = component(f.ui.tree, 'StarterCapabilitySummary');
    assert.deepEqual(
      Array.from(capabilities.props.skills, (pack: { id: string }) => pack.id),
      starterBotPacks(origin.id, origin.language).map((pack) => pack.id),
    );
    assert.equal(writes(f.calls).length, 0);
    fields.props.onChange({ ...fields.props.draft, name: 'My reviewed researcher' });
    await f.ui.flush();
    await f.submit();
    await until(f.ui, () => writes(f.calls).length === 1);
    assert.equal(writes(f.calls).length, 1);
    assert.equal(writes(f.calls)[0].body.kind, 'bot');
    assert.equal(writes(f.calls)[0].body.profile.name, 'My reviewed researcher');
    assert.deepEqual(writes(f.calls)[0].body.starter, origin);
    await until(f.ui, () => f.opened.length === 1);
    assert.equal(f.opened[0].conversation.title, 'My reviewed researcher');
    assert.ok(f.calls.every((c) => c.headers.get('X-OpenBot-Expected-User') === userId));
    assert.doesNotMatch(
      f.calls.map((c) => c.path).join(' '),
      /routines|messages|connections|\/agents/,
    );
  } finally {
    f.ui.dispose();
  }
});

test('choosing another template preserves an edited draft until discard confirmation and unknown creation stays locked', async () => {
  const f = await fixture({
    transport(call, fallback) {
      if (call.method === 'POST') throw new TypeError('Synthetic lost response');
      return fallback();
    },
  });
  try {
    await f.fill('Preserved edit');
    await click(f.ui, '从原创模板开始');
    component(f.ui.tree, 'StarterTemplateCatalog').props.onChoose(starterTemplates()[1].profile);
    await f.ui.flush();
    assert.equal(f.profile().props.draft.name, 'Preserved edit');
    assert.match(f.ui.copy, /未保存|放弃|更改|修改/);
    const leaveButtons = all(f.ui.tree, (n) => n.type === 'button' && text(n).includes('放弃'));
    assert.ok(leaveButtons.length);
    leaveButtons[0].props.onClick();
    await f.ui.flush();
    assert.equal(f.profile().props.draft.name, '写作编辑');
    await f.submit();
    await until(f.ui, () => writes(f.calls).length === 1);
    assert.equal(writes(f.calls).length, 1);
    assert.ok(f.ui.button('从原创模板开始').props.disabled);
    const retained = component(f.ui.tree, 'BotProfileFields').props.onChange;
    retained({ ...f.profile().props.draft, name: 'Should not replace pending' });
    await f.ui.flush();
    assert.equal(f.profile().props.draft.name, '写作编辑');
  } finally {
    f.ui.dispose();
  }
});

test('library separates originals from published templates and hands a fixed profile to the original bot-only form', async () => {
  let live = true,
    requests = 0,
    opened = 0;
  const scope = {
    ticket: () => 1,
    current: () => live,
    request: async () => {
      requests++;
      return [];
    },
  };
  const props = {
    owner: true,
    team: false,
    workspaceId,
    userId,
    scope,
    onClose() {},
    onBack() {},
    onManage() {},
    onCreated() {
      opened++;
    },
    onChanged() {},
    onOpenPublic() {},
  };
  const ui = await harness(
    'web/src/components/templates/TemplateLibrary.tsx',
    'TemplateLibrary',
    props,
    {
      fetch: async () => {
        requests++;
        return json([]);
      },
    },
  );
  try {
    await ui.flush();
    assert.equal(requests, 0);
    assert.ok(ui.button('用户发布'));
    assert.equal(ui.button('aihubot 原创').props['aria-selected'], true);
    const choose = component(ui.tree, 'StarterTemplateCatalog').props.onChoose;
    choose(starterTemplates()[2].profile, { id: 'coordination', language: 'zh-CN' });
    await ui.flush();
    const starter = component(ui.tree, 'StarterTemplateCreate');
    assert.equal(starter.props.profile.name, '项目协调员');
    assert.equal(starter.props.starter.id, 'coordination');
    assert.equal(starter.props.starter.language, 'zh-CN');
    assert.equal(opened, 0);
    assert.equal(requests, 0);
    starter.props.onBack();
    await ui.flush();
    live = false;
    choose(starterTemplates()[1].profile);
    await ui.flush();
    assert.equal(all(ui.tree, (n) => n.type?.name === 'StarterTemplateCreate').length, 0);
  } finally {
    ui.dispose();
  }
});

test('a library starter uses the existing create receipt and never offers unrelated group or planning modes', async () => {
  const calls: any[] = [];
  let opened = '';
  const ui = await harness(
    'web/src/components/CreateDialog.tsx',
    'CreateDialogContent',
    {
      agents: [],
      canCreateBot: true,
      botOnly: true,
      initialProfile: starterTemplates()[4].profile,
      initialStarter: { id: 'organization', language: 'zh-CN' },
      userId,
      workspaceId,
      onClose() {},
      onCreated(chat: Conversation) {
        opened = chat.title;
      },
    },
    {
      window: { location: { pathname: `/w/${workspaceId}/` }, dispatchEvent() {} },
      sessionStorage: storage(),
      TextEncoder,
      Event,
      fetch: async (path: string, init: any) => {
        const body = JSON.parse(init.body);
        calls.push({ path, body });
        return json(receipt(body));
      },
    },
  );
  try {
    await ui.flush();
    assert.equal(all(ui.tree, (n) => n.props?.role === 'tab').length, 0);
    assert.equal(component(ui.tree, 'BotProfileFields').props.draft.name, '日程整理员');
    all(ui.tree, (n) => n.type === 'form')[0].props.onSubmit({ preventDefault() {} });
    await ui.flush();
    await until(ui, () => calls.length === 1);
    await until(ui, () => opened === '日程整理员');
    assert.equal(calls.length, 1, ui.copy);
    assert.equal(calls[0].path, `/api/workspaces/${workspaceId}/creation-requests`);
    assert.equal(calls[0].body.kind, 'bot');
    assert.deepEqual(calls[0].body.starter, { id: 'organization', language: 'zh-CN' });
  } finally {
    ui.dispose();
  }
});
