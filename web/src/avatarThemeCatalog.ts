import { AVATAR_MATERIALS, type AvatarMaterial, type AvatarThemeId } from '../../shared/types';
import catalog from '../../shared/avatar-packs/catalog.json';
import classic from '../../shared/avatar-classic.json';
import { AVATAR_ROLE_COLORS, displayAvatarColor } from '../../shared/avatar-palette';

export const ORIGINAL_AVATAR_THEMES = [
  'companions',
  'pandas',
  'dinosaurs',
  'chicks',
  'elephants',
] as const;
export type OriginalAvatarTheme = (typeof ORIGINAL_AVATAR_THEMES)[number];
export type CommunityAvatarTheme = `open-avatar-${string}` | `grokbot-${string}`;
export const DEFAULT_AVATAR_THEME = 'colorful' as const;
export const CLASSIC_AVATAR = classic;
export type AvatarTheme = AvatarThemeId;
export const BUILTIN_AVATAR_THEMES = [
  DEFAULT_AVATAR_THEME,
  'classic',
  ...ORIGINAL_AVATAR_THEMES,
] as const;
export const COMMUNITY_AVATAR_PACKS = catalog.packs;
export const AVATAR_THEMES: readonly AvatarTheme[] = [
  ...BUILTIN_AVATAR_THEMES,
  ...catalog.packs.flatMap((pack) => pack.themes.map((theme) => theme.id as CommunityAvatarTheme)),
];
export const AVATAR_SHAPES = ['orb', 'drop', 'leaf', 'spark', 'gem', 'arch'] as const;
export type AvatarShape = (typeof AVATAR_SHAPES)[number];
export function isOriginalAvatarTheme(value: AvatarTheme): value is OriginalAvatarTheme {
  return (ORIGINAL_AVATAR_THEMES as readonly string[]).includes(value);
}
export function isAvatarTheme(value: unknown): value is AvatarTheme {
  return AVATAR_THEMES.includes(value as AvatarTheme);
}
export function avatarTheme(value: unknown): AvatarTheme {
  return isAvatarTheme(value) ? value : DEFAULT_AVATAR_THEME;
}
export function avatarShape(value: unknown): AvatarShape {
  return AVATAR_SHAPES.includes(value as AvatarShape) ? (value as AvatarShape) : 'orb';
}
export function avatarColor(value: unknown, shape?: string): string {
  return displayAvatarColor(value, AVATAR_ROLE_COLORS[avatarShape(shape)]);
}
export function avatarMaterial(value: unknown) {
  return AVATAR_MATERIALS.find((material) => material === value);
}
export function avatarEyeColor(value: unknown) {
  return typeof value === 'string' && /^#[a-f\d]{6}$/i.test(value) ? value : undefined;
}

export type AvatarThemeFinish = {
  avatarMaterial?: AvatarMaterial;
  avatarEyeColor?: string;
  avatarBodyColor?: string;
};

export function parseAvatarThemeFinish(
  value: Record<string, unknown>,
): AvatarThemeFinish | undefined {
  const material = avatarMaterial(value.avatarMaterial);
  const body = avatarEyeColor(value.avatarBodyColor)?.toLowerCase();
  const eyes = avatarEyeColor(value.avatarEyeColor)?.toLowerCase();
  if (
    (value.avatarBodyColor !== undefined && !body) ||
    (value.avatarMaterial !== undefined && !material) ||
    (value.avatarEyeColor !== undefined && !eyes)
  )
    return;
  return {
    ...(material && { avatarMaterial: material }),
    ...(body && { avatarBodyColor: body }),
    ...(eyes && { avatarEyeColor: eyes }),
  };
}
