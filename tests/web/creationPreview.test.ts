import assert from 'node:assert/strict';
import test from 'node:test';
import { createAppearanceStore } from '../../web/src/appearance';
import { generatedAvatarTheme, parseCreationPreview } from '../../web/src/creationPreview';

const synthetic = {
  name: 'Space crew',
  motif: 'elephants',
  colors: ['#F7CE86', '#8062C8', '#50C0A6'],
  badge: 'star',
  backdrop: 'halo',
};

test('accepts only structured creation data and rejects asset or style injection', () => {
  assert.deepEqual(generatedAvatarTheme(synthetic)?.colors, ['#f7ce86', '#8062c8', '#50c0a6']);
  for (const altered of [
    { ...synthetic, backdrop: 'url(https://untrusted.example.test)' },
    { ...synthetic, css: '* { display:none }' },
    { ...synthetic, name: 'https://untrusted.example.test' },
    { ...synthetic, colors: ['#FF0000', '#ff0000', '#FFCCFF'] },
  ])
    assert.equal(generatedAvatarTheme(altered), undefined);
  const profile = {
    name: 'Researcher',
    role: 'Check sources',
    description: 'Verifies references',
    instructions: 'Link dated sources.',
    color: '#8062c8',
    avatar: 'gem',
    avatarImageId: null,
  };
  assert.deepEqual(parseCreationPreview('bot', { kind: 'bot', profile }), { kind: 'bot', profile });
  const skill = { id: 'source-research', name: 'Source-grounded technical research' };
  const proposal = { kind: 'bot', profile, skills: [skill] };
  assert.deepEqual(parseCreationPreview('bot', proposal), proposal);
  const gap = {
    kind: 'bot',
    profile,
    skillGap: 'The owner requested a profile without specialty packages.',
  };
  assert.deepEqual(parseCreationPreview('bot', gap), gap);
  for (const invalid of [
    { ...proposal, skills: [skill, skill] },
    { ...proposal, skillGap: 'Conflicting' },
    { ...gap, skillGap: '  ' },
  ])
    assert.equal(parseCreationPreview('bot', invalid), undefined);
  assert.equal(
    parseCreationPreview('bot', { kind: 'bot', profile: { ...profile, avatarImageId: 'other' } }),
    undefined,
  );
});

test('a generated avatar family remains selectable after choosing another preset and reloading', () => {
  let saved = '';
  const storage = {
    getItem: () => saved || null,
    setItem: (_key: string, value: string) => {
      saved = value;
    },
  };
  const first = createAppearanceStore({ storage });
  const theme = generatedAvatarTheme(synthetic)!;
  first.update({ customAvatarTheme: theme, useCustomAvatarTheme: true });
  assert.equal(first.getSnapshot().useCustomAvatarTheme, true);
  first.update({ avatarTheme: 'chicks', useCustomAvatarTheme: false });
  first.dispose();
  const second = createAppearanceStore({ storage });
  assert.equal(second.getSnapshot().avatarTheme, 'chicks');
  assert.equal(second.getSnapshot().useCustomAvatarTheme, false);
  assert.deepEqual(second.getSnapshot().customAvatarTheme, theme);
  second.update({ useCustomAvatarTheme: true });
  assert.equal(second.getSnapshot().useCustomAvatarTheme, true);
  second.dispose();
});
