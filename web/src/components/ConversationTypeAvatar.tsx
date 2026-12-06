import { Bot, Layers2, MessagesSquare } from 'lucide-react';
import type { ComponentProps } from 'react';
import type { BotAgent, Conversation, ConversationCover } from '../../../shared/types';
import { Avatar, GroupAvatar } from './Avatar';
import { useAccount } from '../AccountContext';
import type { ConversationKind } from '../groupCollaboration';
import { CompactGroupPortrait } from './CompactGroupPortrait';
import { PersonInitial } from './PersonInitial';
import './ConversationTypeAvatar.css';

const icons = { bot: Bot, 'bot-group': Layers2, 'human-group': MessagesSquare };
const groupTones = ['teal', 'blue', 'violet', 'rose', 'amber', 'slate'] as const;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function groupMonogram(title: string) {
  const [firstWord = '', secondWord] = title.match(/[\p{L}\p{N}\p{M}\u200d]+/gu) ?? [];
  const [first = '', next = ''] = [...graphemes.segment(firstWord)].map(({ segment }) => segment);
  const second = secondWord ? (graphemes.segment(secondWord).containing(0)?.segment ?? '') : next;
  return (first + second).toUpperCase();
}

function groupTone(id: string) {
  let hash = 0;
  for (const character of id) hash = Math.imul(31, hash) + character.codePointAt(0)!;
  return groupTones[(hash >>> 0) % groupTones.length];
}

export function ConversationTypeAvatar({
  kind,
  title,
  visualId = title,
  size,
  avatarPeople = [],
  avatarMembers,
  avatarMemberCount,
  workspaceId,
  viewerId,
  avatarBot,
  avatarBots = avatarBot ? [avatarBot] : [],
}: ConversationCover & {
  kind: ConversationKind;
  title: string;
  visualId?: string;
  size?: number;
  workspaceId?: string;
  viewerId?: string;
}) {
  const account = useAccount();
  const actor = viewerId ?? account?.session.user?.id;
  const workspace = workspaceId ?? account?.workspace.id;
  const room = workspace ? { workspaceId: workspace, conversationId: visualId } : undefined;
  const people =
    avatarMembers ?? avatarPeople.map((name) => ({ id: '', name, avatarVersion: undefined }));
  const direct = kind === 'direct' ? avatarMembers?.find((p) => p.id !== actor) : undefined;
  const group = kind === 'bot-group' || kind === 'human-group';
  if (kind === 'bot' && avatarBots.length)
    return <Avatar agent={avatarBots[0]} size={size ?? 40} still />;
  const includesPerson =
    people.length > 0 && avatarMemberCount !== undefined && avatarMemberCount > avatarBots.length;
  if (kind === 'bot-group' && avatarBots.length && !includesPerson) {
    return (
      <GroupAvatar
        agents={avatarBots}
        size={size}
        group={room}
        total={avatarMemberCount}
        partial={avatarMemberCount === undefined && avatarBots.length >= 9}
      />
    );
  }
  if (group) {
    // Interleave both rosters so a large team can see people and Bots at a glance.
    const tiles = [];
    const limit = 4;
    for (
      let index = 0;
      tiles.length < limit && index < Math.max(people.length, avatarBots.length);
      index++
    ) {
      const person = people[index];
      if (person)
        tiles.push(
          <span key={`person-${person.id || index}`}>
            <PersonInitial
              name={person.name}
              userId={person.id}
              avatarVersion={person.avatarVersion}
            />
          </span>,
        );
      const bot = avatarBots[index];
      if (bot && tiles.length < limit) {
        tiles.push(
          <span className="conversation-mosaic-bot" key={`bot-${bot.id || index}`}>
            <Avatar agent={bot} group={room} userId={actor} still />
          </span>,
        );
      }
    }
    if (tiles.length) {
      return (
        <CompactGroupPortrait
          size={size}
          className="conversation-type-avatar conversation-mosaic"
          items={tiles}
          total={avatarMemberCount ?? people.length + avatarBots.length}
          partial={
            avatarMemberCount === undefined && (people.length >= 9 || avatarBots.length >= 9)
          }
        />
      );
    }
  }
  const monogram = kind === 'bot-group' ? groupMonogram(title) : '';
  const Icon = kind === 'direct' ? undefined : icons[kind];
  return (
    <span
      className="conversation-type-avatar"
      data-kind={kind}
      style={size ? { width: size, height: size } : undefined}
      data-group-tone={group ? groupTone(visualId) : undefined}
      aria-hidden="true"
    >
      {monogram ||
        (Icon ? (
          <Icon size={19} />
        ) : (
          <PersonInitial
            name={direct?.name ?? title}
            userId={direct?.id}
            avatarVersion={direct?.avatarVersion}
          />
        ))}
    </span>
  );
}

export function ConversationGroupAvatar({
  kind,
  ...props
}: Omit<ComponentProps<typeof GroupAvatar>, 'agents'> & {
  agents: BotAgent[];
  kind?: ConversationKind;
  conversation?: Conversation;
}) {
  const { agents, conversation, size } = props;
  const shared = kind === 'human-group' || conversation?.hasOtherPeople;
  const account = useAccount();
  const projected =
    conversation?.avatarBots ?? (conversation?.avatarBot ? [conversation.avatarBot] : []);
  const profiles = agents.length ? agents : projected;
  const visiblePeople = conversation?.avatarMembers ?? conversation?.avatarPeople;
  const includesOwner =
    !!visiblePeople?.length &&
    conversation?.avatarMemberCount !== undefined &&
    conversation.avatarMemberCount > profiles.length;
  if (conversation && (shared || includesOwner || !profiles.length))
    return (
      <ConversationTypeAvatar
        kind={shared ? 'human-group' : 'bot-group'}
        title={conversation.title}
        visualId={conversation.id}
        size={size}
        avatarMemberCount={conversation.avatarMemberCount}
        avatarPeople={conversation.avatarPeople}
        avatarMembers={conversation.avatarMembers}
        avatarBots={profiles}
      />
    );
  const room =
    !agents.length && conversation && account?.workspace.id
      ? { workspaceId: account.workspace.id, conversationId: conversation.id }
      : undefined;
  return (
    <GroupAvatar
      {...props}
      agents={profiles}
      group={room}
      total={
        conversation?.avatarMemberCount ??
        Math.max(conversation?.agentIds.length ?? 0, profiles.length)
      }
    />
  );
}
