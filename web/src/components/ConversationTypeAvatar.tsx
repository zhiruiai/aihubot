import { Bot, Layers2, MessagesSquare } from 'lucide-react';
import type { ConversationCover } from '../../../shared/types';
import { Avatar, type AvatarMotion } from './Avatar';
import type { ConversationKind } from '../groupCollaboration';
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
  avatarPeople = [],
  avatarBot,
  motion,
  sustain,
}: ConversationCover & {
  kind: ConversationKind;
  title: string;
  visualId?: string;
  motion?: AvatarMotion;
  sustain?: boolean;
}) {
  const group = kind === 'bot-group' || kind === 'human-group';
  const first = avatarPeople[0];
  if (kind === 'human-group' && first && (avatarBot || avatarPeople[1])) {
    return (
      <span
        className="conversation-type-avatar conversation-member-pair"
        data-kind={kind}
        data-mixed={avatarBot ? '' : undefined}
        aria-hidden="true"
      >
        <span className="conversation-member-back">
          <PersonInitial name={first} />
        </span>
        <span className="conversation-member-front">
          {avatarBot ? (
            <Avatar
              agent={{
                avatar: avatarBot.avatar,
                color: avatarBot.color,
                avatarMaterial: avatarBot.avatarMaterial,
                avatarBodyColor: avatarBot.avatarBodyColor,
                avatarEyeColor: avatarBot.avatarEyeColor,
              }}
              groupMark
              size={32}
              motion={motion}
              sustain={sustain}
            />
          ) : (
            <PersonInitial name={avatarPeople[1]} />
          )}
        </span>
      </span>
    );
  }
  const monogram = kind === 'bot-group' ? groupMonogram(title) : '';
  const Icon = kind === 'direct' ? undefined : icons[kind];
  return (
    <span
      className="conversation-type-avatar"
      data-kind={kind}
      data-group-tone={group ? groupTone(visualId) : undefined}
      aria-hidden="true"
    >
      {monogram || (Icon ? <Icon size={19} /> : <PersonInitial name={title} />)}
    </span>
  );
}
