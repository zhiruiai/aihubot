import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, render } from './fixtures/botProfilesFixture';
import catalog from '../../shared/team-starter-templates.json';
import type { BotTeamDraft } from '../../shared/bot-team-plans';
import { matchesReviewedTeamStarter } from '../../web/src/components/team/reviewedTeamStarter';
test('a team mosaic follows the actual role colors through edits and roster changes', async () => {
  const { GroupAvatar } = await compile('web/src/components/Avatar.tsx');
  const teachers = catalog.en.find((team) => team.id === 'school-grade-07')!.draft.members;
  const verify = (agents: typeof teachers) => {
    const markup = render(GroupAvatar, { agents });
    const tiles = markup.split('class="bot-mosaic-tile"').slice(1);
    assert.equal(tiles.length, agents.length > 4 ? 3 : agents.length);
    const remainder = agents.length > 4 ? '+' + (agents.length - 3) : undefined;
    assert.equal(markup.match(/<text[^>]*>([^<]*)<\/text>/)?.[1], remainder);
    for (const [index, tile] of tiles.entries()) {
      assert.ok(tile.includes('data-avatar-shape="orb"'));
      assert.ok(tile.includes(agents[index].color), agents[index].name);
    }
  };
  for (const size of [1, 2, 3, 4, 5, teachers.length]) verify(teachers.slice(0, size));
  verify(
    teachers
      .slice(1)
      .reverse()
      .map((teacher, index) => (index === 0 ? { ...teacher, color: '#445566' } : teacher)),
  );
  verify([...teachers, ...teachers]);
});

test('summary portraits distinguish a real owner seat from implicit personal-space ownership', async () => {
  const { ConversationTypeAvatar } = await compile('web/src/components/ConversationTypeAvatar.tsx');
  const cover = {
    kind: 'bot-group',
    title: 'Desk',
    avatarMembers: [{ id: 'owner', name: 'Test Owner', avatarVersion: 'photo' }],
    avatarBots: [{ avatar: 'orb', color: '#226688' }],
  };
  const shared = render(ConversationTypeAvatar, { ...cover, avatarMemberCount: 2 });
  assert.ok(shared.includes('/api/account/avatars/owner/photo'));
  assert.ok(shared.includes('#226688'));
  assert.ok(!shared.includes('compact-group-remainder'));
  const personal = render(ConversationTypeAvatar, { ...cover, avatarMemberCount: 1 });
  assert.ok(personal.includes('data-count="1"'));
  assert.ok(personal.includes('#226688'));
  assert.ok(!personal.includes('group-person-initial'));
  assert.ok(!personal.includes('compact-group-remainder'));
});

test('every starter uses the global look and has distinct role colors in both languages', () => {
  for (const team of catalog.en) {
    const local = catalog['zh-CN'].find(({ id }) => id === team.id)!;
    const colors = new Set();
    for (const member of team.draft.members) {
      const translated = local.draft.members.find(({ key }) => key === member.key)!;
      assert.equal(translated.color, member.color);
      for (const profile of [member, translated]) {
        assert.equal(profile.avatar, 'orb');
        for (const field of [
          'avatarTheme',
          'avatarBodyColor',
          'avatarMaterial',
          'avatarEyeColor',
        ]) {
          assert.ok(!(field in profile), team.id + '/' + member.key + '/' + field);
        }
      }
      assert.ok(!colors.has(member.color), team.id + '/' + member.key);
      colors.add(member.color);
    }
  }
});

test('direct adoption checks the exact appearance previewed for each teacher', () => {
  const draft = catalog.en.find((team) => team.id === 'school-grade-07')!.draft as BotTeamDraft;
  assert.equal(matchesReviewedTeamStarter(draft, structuredClone(draft)), true);
  for (const edit of [
    { avatarTheme: 'pandas' },
    { avatarMaterial: 'metal' },
    { avatarEyeColor: '#dd3344' },
    { avatarBodyColor: '#ff0000' },
    { color: '#333333' },
    { avatar: 'gem' },
  ]) {
    const changed = structuredClone(draft);
    Object.assign(changed.members[0], edit);
    assert.equal(matchesReviewedTeamStarter(draft, changed), false, Object.keys(edit)[0]);
  }
});
