import { MAX_GROUP_MENTIONS, type ChatMentions } from '../../shared/chat-mentions';
import type { BotAgent } from '../../shared/types';
import { isSharedBot } from '../../shared/shared-bots';
import { inlineMentionPattern } from './inlineMentions';
import type { ComposerState } from './chatDrafts';

export const mentionBotAvailable = (agent: BotAgent) =>
  !isSharedBot(agent) || agent.sharedBot?.status === 'active';

export function groupMentionsUnavailable(
  mentions: ChatMentions | undefined,
  group: boolean,
  members: BotAgent[],
): boolean {
  if (!mentions) return false;
  if (!group || !members.length) return true;
  if ('everyone' in mentions)
    return (
      members.length > MAX_GROUP_MENTIONS || members.some((agent) => !mentionBotAvailable(agent))
    );
  return mentions.agentIds.some(
    (id) => !members.some((agent) => agent.id === id && mentionBotAvailable(agent)),
  );
}

export function selectBotMention(
  draft: ComposerState,
  agentId: string,
  group: boolean,
  sharedGroup = false,
): ComposerState {
  if (!group || draft.appContext || draft.skillId)
    return { ...draft, agentId, mentions: undefined };
  if (draft.mentions && 'everyone' in draft.mentions) return draft;
  const ids = draft.mentions?.agentIds ?? (draft.agentId ? [draft.agentId] : []);
  if (sharedGroup && draft.agentId === agentId && !draft.mentions)
    return { ...draft, agentId: undefined, mentions: { agentIds: [agentId] } };
  if (ids.includes(agentId) || ids.length >= MAX_GROUP_MENTIONS) return draft;
  const next = [...ids, agentId];
  return next.length === 1 && !sharedGroup
    ? { ...draft, agentId }
    : { ...draft, agentId: undefined, mentions: { agentIds: next } };
}

function removeInlineLabel(text: string, name?: string): string {
  if (!name) return text;
  return text.replace(inlineMentionPattern(name), () => name);
}

export function removeMention(
  draft: ComposerState,
  id: string | undefined,
  name?: string,
  sharedGroup = false,
): ComposerState {
  const text = removeInlineLabel(draft.text, name);
  if (!draft.mentions || 'everyone' in draft.mentions)
    return { ...draft, text, agentId: undefined, mentions: undefined, skillId: undefined };
  const remaining = draft.mentions.agentIds.filter((agentId) => agentId !== id);
  return remaining.length > 1 || (sharedGroup && remaining.length === 1)
    ? { ...draft, text, mentions: { agentIds: remaining } }
    : { ...draft, text, agentId: remaining[0], mentions: undefined };
}
