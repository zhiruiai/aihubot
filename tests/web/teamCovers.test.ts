import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, render } from './fixtures/botProfilesFixture';
import catalog from '../../shared/team-starter-templates.json';
import type { BotTeamDraft } from '../../shared/bot-team-plans';
import { matchesReviewedTeamStarter } from '../../web/src/components/team/reviewedTeamStarter';
test('a team mosaic uses its exact member profiles, including edits and roster changes', async () => {
  const { GroupAvatar } = await compile('web/src/components/Avatar.tsx');
  const teachers = catalog.en.find((team) => team.id === 'school-grade-07')!.draft.members;
  const themes = (agents: typeof teachers) =>
    [...render(GroupAvatar, { agents }).matchAll(/data-avatar-theme="([^"]+)"/g)].map(
      (entry) => entry[1],
    );
  assert.deepEqual(
    themes(teachers),
    teachers.map((teacher) => teacher.avatarTheme),
  );
  const changed = teachers
    .slice(1)
    .reverse()
    .map((teacher, index) => (index === 0 ? { ...teacher, avatarTheme: 'pandas' } : teacher));
  assert.deepEqual(
    themes(changed),
    changed.map((teacher) => teacher.avatarTheme),
  );
  assert.deepEqual(
    themes([...teachers, ...teachers]),
    [...teachers, ...teachers].slice(0, 9).map((teacher) => teacher.avatarTheme),
  );
});

test('each starter role renders the same distinctive silhouette in both languages', async () => {
  const { Avatar } = await compile('web/src/components/Avatar.tsx');
  const identities = new Set<string>();
  for (const team of catalog.en) {
    const translated = catalog['zh-CN'].find(({ id }) => id === team.id)!;
    const geometry = new Set<string>();
    for (const member of team.draft.members) {
      const local = translated.draft.members.find(({ key }) => key === member.key)!;
      const attributes = (profile: typeof member) => [
        profile.avatarTheme,
        profile.avatar,
        profile.color,
        profile.avatarMaterial,
        profile.avatarEyeColor,
      ];
      assert.deepEqual(attributes(local), attributes(member), member.key);
      const markup = render(Avatar, { agent: member, size: 34 });
      assert.ok(markup.includes(`data-avatar-theme="${member.avatarTheme}"`), member.name);
      assert.ok(markup.includes(`data-avatar-material="${member.avatarMaterial}"`), member.name);
      const path = [...markup.matchAll(/ d="([^"]+)"/g)].map(([, points]) => points).join(' ');
      assert.ok(path && !geometry.has(path), team.id + '/' + member.key);
      geometry.add(path);
      const identity = JSON.stringify(attributes(member));
      assert.ok(!identities.has(identity), member.name);
      identities.add(identity);
    }
  }
});

test('direct adoption checks the exact appearance previewed for each teacher', () => {
  const draft = catalog.en.find((team) => team.id === 'school-grade-07')!.draft as BotTeamDraft;
  assert.equal(matchesReviewedTeamStarter(draft, structuredClone(draft)), true);
  for (const field of [
    'avatarTheme',
    'avatarMaterial',
    'avatarEyeColor',
    'avatarBodyColor',
  ] as const) {
    const changed = structuredClone(draft);
    const member = changed.members[0];
    assert.equal(member.kind, 'create');
    if (field === 'avatarBodyColor') member.avatarBodyColor = '#ff0000';
    else delete member[field];
    assert.equal(matchesReviewedTeamStarter(draft, changed), false, field);
  }
});
