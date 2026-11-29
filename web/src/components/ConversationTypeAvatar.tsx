import { Bot, Layers2, UsersRound } from 'lucide-react';
import type { ConversationKind } from '../groupCollaboration';
import { PersonInitial } from './PersonInitial';
import './ConversationTypeAvatar.css';

const icons = { bot: Bot, 'bot-group': Layers2, 'human-group': UsersRound };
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
}: {
  kind: ConversationKind;
  title: string;
  visualId?: string;
}) {
  const group = kind === 'bot-group' || kind === 'human-group';
  const monogram = group ? groupMonogram(title) : '';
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

export function ConversationHumanMark({ kind }: { kind: ConversationKind }) {
  if (kind !== 'human-group') return null;
  return (
    <span className="conversation-human-mark" aria-hidden="true">
      <UsersRound size={11} strokeWidth={2.1} />
    </span>
  );
}
