import { avatarEyeColor, avatarMaterial, isAvatarTheme } from './avatarThemeCatalog';
import { uiText } from './i18n';
import type { BotAgent, Message } from '../../shared/types';
import { validAvatarImageId } from './avatarImages';
import { botShapes as shapes } from './botProfiles';

export function workspaceMessageName(message: Message, own: boolean) {
  if (own) return uiText('workspace:text_b70bb4acc048');
  const author = message.metadata?.author as { name?: unknown } | undefined;
  return typeof author?.name === 'string' ? author.name : uiText('workspace:text_2e6bfec616ad');
}

export function removedAuthor(id: string): BotAgent {
  return {
    id,
    name: uiText('workspace:text_0583e9855b7b'),
    role: '',
    description: '',
    color: '#a59caa',
    avatar: 'orb',
    instructions: '',
    status: 'idle',
  };
}

export function historicalAuthor(message: Message): BotAgent | undefined {
  const value = message.metadata?.author;
  if (!value || typeof value !== 'object') return;
  const author = value as Record<string, unknown>;
  if (typeof author.name !== 'string') return;
  const base = removedAuthor(message.agentId || String(author.id || 'removed'));
  return {
    ...base,
    name: author.name,
    role: typeof author.role === 'string' ? author.role : '',
    color:
      typeof author.color === 'string' && /^#[\da-f]{6}$/i.test(author.color)
        ? author.color
        : base.color,
    avatar: shapes.includes(author.avatar as BotAgent['avatar'])
      ? (author.avatar as BotAgent['avatar'])
      : base.avatar,
    ...(isAvatarTheme(author.avatarTheme) && { avatarTheme: author.avatarTheme }),
    avatarMaterial: avatarMaterial(author.avatarMaterial),
    avatarBodyColor: avatarEyeColor(author.avatarBodyColor),
    avatarEyeColor: avatarEyeColor(author.avatarEyeColor),
    avatarImageId: validAvatarImageId(author.avatarImageId) ? author.avatarImageId : null,
  };
}
