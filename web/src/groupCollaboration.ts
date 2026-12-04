import type {
  Bootstrap,
  BotAgent,
  Conversation,
  ConversationCover,
  Message,
} from '../../shared/types';
import { platformApi } from './platform/platformApi';
import type { VoiceFile } from './voiceMemo';

export interface GroupPerson {
  avatarVersion?: string;
  userId: string;
  name: string;
  role: string;
}
export interface GroupPeople {
  members: GroupPerson[];
  canManage: boolean;
  /** A generated invitation enables shared routing even before a coworker joins. */
  shared?: boolean;
}
export interface GroupAccess {
  workspaceId: string;
  conversationId: string;
}
export interface JoinedGroup extends GroupAccess, ConversationCover {
  title: string;
  updatedAt?: string;
  isHumanDirect?: boolean;
  hasOtherPeople?: boolean;
}
export interface GroupInvitePreview {
  title: string;
  available: boolean;
  expiresAt: string;
}
export interface GroupInvite {
  token: string;
  expiresAt: string;
}
export interface HumanVoiceCallHistory {
  id: string;
  callerId: string;
  calleeId: string;
  status: 'ended' | 'declined' | 'missed';
  createdAt: string;
  answeredAt?: string;
  endedAt: string;
}
export interface SharedGroup extends GroupPeople {
  conversation: Conversation;
  agents: (BotAgent & {
    ownership?: { userId: string; name: string; source: 'recorded' | 'workspace' };
  })[];
  messages: Message[];
  voiceFiles?: VoiceFile[];
  voiceCalls?: HumanVoiceCallHistory[];
  runningRequests?: Bootstrap['runningRequests'];
  followUp?: GroupFollowUp | null;
}

export interface GroupFollowUp {
  id: string;
  title: string;
  botId: string;
  assigneeId: string;
  sourceMessageId: string;
  createdBy: string;
  createdAt: string;
  dueAt: string;
  status: 'waiting' | 'confirmed' | 'cancelled';
  remindedAt?: string;
}
export type ConversationKind = 'bot' | 'bot-group' | 'human-group' | 'direct';
export type ConversationIdentity = Pick<
  Conversation,
  'isGroup' | 'isHumanDirect' | 'hasOtherPeople'
>;

export function conversationKind(conversation: ConversationIdentity): ConversationKind {
  if (conversation.isHumanDirect) return 'direct';
  if (!conversation.isGroup) return 'bot';
  return conversation.hasOtherPeople ? 'human-group' : 'bot-group';
}

export const conversationKindLabel = {
  bot: 'collaboration:botConversation',
  'bot-group': 'collaboration:botGroupConversation',
  'human-group': 'collaboration:humanGroupConversation',
  direct: 'collaboration:directConversation',
} as const;

export const groupPath = (group: GroupAccess) =>
  `/group/${encodeURIComponent(group.workspaceId)}/${encodeURIComponent(group.conversationId)}`;
export const groupInvitePath = (token: string) => `/join/${encodeURIComponent(token)}`;
export const groupApiPath = (group: GroupAccess) =>
  `/workspaces/${encodeURIComponent(group.workspaceId)}/conversations/${encodeURIComponent(group.conversationId)}`;
export const groupInvitationApiPath = (token: string) =>
  `/group-invitations/${encodeURIComponent(token)}`;

export function groupInvitationPathFromLink(value: string, origin: string): string | undefined {
  try {
    const url = new URL(value.trim());
    if (url.origin !== origin || url.href !== url.origin + url.pathname) return;
    const token = /^\/join\/([A-Za-z0-9_-]{43})\/?$/.exec(url.pathname)?.[1];
    return token ? groupInvitePath(token) : undefined;
  } catch {
    return undefined;
  }
}

export function readGroupPeople(group: GroupAccess, userId: string, signal?: AbortSignal) {
  return platformApi<GroupPeople>(`${groupApiPath(group)}/people`, 'GET', undefined, {
    expectedUser: userId,
    signal,
  });
}
