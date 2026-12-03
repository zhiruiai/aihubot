import { isFoundationSkill } from './foundationSkills';
import { AVATAR_SHAPES } from './avatarThemeCatalog';
import { botProfileProblem, type BotProfileDraft } from './botProfiles';
import {
  exactRecord,
  generatedAvatarTheme,
  type GeneratedAvatarTheme,
} from './generatedAvatarTheme';
export {
  generatedAvatarTheme,
  THEME_BADGES,
  THEME_BACKDROPS,
  type GeneratedAvatarTheme,
} from './generatedAvatarTheme';

type RecommendedSkill = { id: string; name: string };
export type ReviewedBotDraft = {
  profile: BotProfileDraft;
  skills?: RecommendedSkill[];
  skillGap?: string;
};

export function recommendedStarter(draft: ReviewedBotDraft, language: 'en' | 'zh-CN') {
  const skillIds = draft.skills?.map(({ id }) => id).filter((id) => !isFoundationSkill(id));
  return skillIds?.length ? { skillIds, language } : undefined;
}

export type CreationPreview =
  ({ kind: 'bot' } & ReviewedBotDraft) | { kind: 'theme'; theme: GeneratedAvatarTheme };
export function parseCreationPreview(
  kind: CreationPreview['kind'],
  value: unknown,
): CreationPreview | undefined {
  const response =
    exactRecord(value, ['kind', kind === 'bot' ? 'profile' : 'theme']) ??
    (kind === 'bot'
      ? (exactRecord(value, ['kind', 'profile', 'skills']) ??
        exactRecord(value, ['kind', 'profile', 'skillGap']))
      : undefined);
  if (!response || response.kind !== kind) return;
  if (kind === 'theme') {
    const theme = generatedAvatarTheme(response.theme);
    return theme && { kind, theme };
  }
  const profile = exactRecord(response.profile, [
    'name',
    'role',
    'description',
    'instructions',
    'avatar',
    'color',
    'avatarImageId',
  ]);
  if (
    !profile ||
    profile.avatarImageId !== null ||
    !['name', 'role', 'description', 'instructions', 'avatar', 'color'].every(
      (key) => typeof profile[key] === 'string',
    ) ||
    !AVATAR_SHAPES.includes(profile.avatar as BotProfileDraft['avatar'])
  )
    return;
  const draft = profile as BotProfileDraft;
  if (botProfileProblem(draft)) return;
  if ('skillGap' in response) {
    const gap = response.skillGap;
    if (typeof gap !== 'string' || !gap.trim() || gap.length > 360) return;
    return { kind, profile: { ...draft }, skillGap: gap };
  }
  if (!('skills' in response)) return { kind, profile: { ...draft } };
  if (!Array.isArray(response.skills) || response.skills.length > 6) return;
  const skills: RecommendedSkill[] = [];
  for (const item of response.skills) {
    const skill = exactRecord(item, ['id', 'name']);
    if (
      !skill ||
      typeof skill.id !== 'string' ||
      !/^[a-z][a-z0-9-]{0,79}$/.test(skill.id) ||
      typeof skill.name !== 'string' ||
      !skill.name.trim() ||
      skill.name.length > 160 ||
      skills.some(({ id }) => id === skill.id)
    )
      return;
    skills.push({ id: skill.id, name: skill.name });
  }
  return { kind, profile: { ...draft }, skills };
}
