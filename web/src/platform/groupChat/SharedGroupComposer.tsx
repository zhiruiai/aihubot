import { ArrowUp, AtSign, Loader2, Plus, Reply, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { MAX_GROUP_MENTIONS, type ChatMentions } from '../../../../shared/chat-mentions';
import type { BotAgent, Message } from '../../../../shared/types';
import { Avatar } from '../../components/Avatar';
import { ComposerDestination } from '../../components/ComposerDestination';
import {
  ComposerEmoji,
  insertComposerEmoji,
  restoreComposerCaret,
} from '../../components/ComposerEmoji';
import { quoteText } from '../../components/MessageExtras';
import { PersonInitial } from '../../components/PersonInitial';
import type { useVoiceRecording } from '../../components/VoiceRecordingControls';
import { hasInlineMention } from '../../inlineMentions';
import type { GroupAccess, GroupPerson } from '../../groupCollaboration';
import { uiText } from '../../i18n';
import { mentionToken, replaceCommand, startMention } from '../../workspace/composerCommands';
import '../../workspace/composerCommands.css';
import './SharedGroupComposer.css';

type Choice =
  | { id: string; name: string; bot: BotAgent; person?: never }
  | { id: string; name: string; person: GroupPerson; bot?: never };

export interface SharedGroupSubmission {
  content: string;
  agentId?: string;
  mentions?: ChatMentions;
  mentionedUserIds?: string[];
  replyToMessageId?: string;
}

export function SharedGroupComposer({
  group,
  members,
  agents,
  userId,
  humanDirect = false,
  reply,
  onCancelReply,
  send,
  upload,
  busy,
  voiceRecording,
}: {
  group?: GroupAccess;
  members: GroupPerson[];
  agents: BotAgent[];
  userId: string;
  humanDirect?: boolean;
  reply?: Message;
  onCancelReply: () => void;
  send: (submission: SharedGroupSubmission) => Promise<boolean>;
  upload: (file: File) => Promise<void>;
  busy: boolean;
  voiceRecording?: ReturnType<typeof useVoiceRecording>;
}) {
  const [draft, setDraft] = useState('');
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [activeIndex, setActiveIndex] = useState(0);
  const [focus, setFocus] = useState(false);
  const [composing, setComposing] = useState(false);
  const [dismissed, setDismissed] = useState('');
  const [botIds, setBotIds] = useState<string[]>([]);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const imeEnding = useRef(false);
  const imeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const listId = useId();
  const destinationId = `${listId}-destination`;
  const token = mentionToken(draft, selection.start, selection.end);
  const key = token ? `${draft}:${token.start}` : '';
  const bots = agents.filter((bot) => !bot.sharedBot || bot.sharedBot.status === 'active');
  const coworkers = members.filter((person) => person.userId !== userId);
  const pickedBots = botIds.flatMap((id) => {
    const bot = bots.find((candidate) => candidate.id === id);
    return bot && hasInlineMention(draft, bot.name) ? [bot] : [];
  });
  const pickedPeople = Object.entries(people).filter(
    ([id, name]) =>
      coworkers.some((person) => person.userId === id) && hasInlineMention(draft, name),
  );
  const websiteBotId = reply?.kind === 'website_project' ? reply.agentId : undefined;
  const botNames = pickedBots.length
    ? pickedBots.map(({ name }) => name)
    : websiteBotId
      ? [bots.find(({ id }) => id === websiteBotId)?.name ?? 'Bot']
      : [];
  const canMention = !humanDirect && !!(coworkers.length || bots.length);
  const prompt = uiText(
    humanDirect ? 'collaboration:directMessagePrompt' : 'collaboration:message',
  );
  const recording = voiceRecording?.pending === true;
  const menuOpen =
    !!token && canMention && focus && !composing && !busy && !recording && dismissed !== key;
  const choices: Choice[] = menuOpen
    ? [
        ...coworkers.map((person) => ({
          id: `person-${person.userId}`,
          name: person.name,
          person,
        })),
        ...bots
          .filter(
            (bot) =>
              pickedBots.length < MAX_GROUP_MENTIONS ||
              pickedBots.some((picked) => picked.id === bot.id),
          )
          .map((bot) => ({ id: `bot-${bot.id}`, name: bot.name, bot })),
      ].filter((item) => item.name.toLocaleLowerCase().includes(token.query.toLocaleLowerCase()))
    : [];
  const active = choices[Math.min(choices.length - 1, activeIndex)];
  const activeId = active && `${listId}-${active.id}`;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  useEffect(() => () => clearTimeout(imeTimer.current), []);

  function placeCaret(value: string, caret: number) {
    setDraft(value);
    setSelection({ start: caret, end: caret });
    restoreComposerCaret(textarea, value, caret);
  }
  function openMentions() {
    const field = textarea.current;
    if (!field || composing || imeEnding.current) return;
    setDismissed('');
    setActiveIndex(0);
    const next = startMention(draft, field.selectionStart, field.selectionEnd);
    placeCaret(next.text, next.caret);
  }
  function select(choice: Choice) {
    if (!token) return;
    const existingSpace = draft[token.end] === ' ';
    const next = replaceCommand(draft, token, `@${choice.name}${existingSpace ? '' : ' '}`);
    if (!next) return;
    placeCaret(next.text, next.caret + Number(existingSpace));
    if (choice.person) {
      const person = choice.person;
      setPeople((previous) => ({ ...previous, [person.userId]: person.name }));
    }
    if (choice.bot && !pickedBots.some(({ id }) => id === choice.bot?.id))
      setBotIds([...pickedBots.map(({ id }) => id), choice.bot.id]);
  }
  async function submit() {
    if (
      busy ||
      uploading ||
      lock.current ||
      !draft.trim() ||
      composing ||
      imeEnding.current ||
      recording
    )
      return;
    lock.current = true;
    try {
      const sent = await send({
        content: draft.trim(),
        ...(pickedBots.length
          ? { mentions: { agentIds: pickedBots.map(({ id }) => id) } }
          : websiteBotId
            ? { agentId: websiteBotId }
            : {}),
        ...(pickedPeople.length && { mentionedUserIds: pickedPeople.map(([id]) => id) }),
        ...(reply && { replyToMessageId: reply.id }),
      });
      if (sent) {
        setDraft('');
        setBotIds([]);
        setPeople({});
        onCancelReply();
      }
    } finally {
      lock.current = false;
      textarea.current?.focus();
    }
  }
  return (
    <div className="composer-area shared-group-composer-area">
      {reply && (
        <div className="composer-reply">
          <Reply size={15} aria-hidden="true" />
          <span className="composer-reply-content">
            <strong>
              {uiText(
                reply.kind === 'website_project'
                  ? 'collaboration:replying'
                  : 'workspace:text_b83bb87b0452',
              )}
            </strong>
            <span>{quoteText(reply.content)}</span>
          </span>
          <button
            type="button"
            className="icon-button"
            onClick={onCancelReply}
            aria-label={uiText('common:close')}
            title={uiText('common:close')}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {voiceRecording?.panel}
      <form
        className="composer shared-group-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <textarea
          ref={textarea}
          rows={1}
          value={draft}
          readOnly={busy || recording}
          placeholder={prompt}
          role={canMention ? 'combobox' : undefined}
          aria-label={prompt}
          aria-describedby={destinationId}
          aria-autocomplete={canMention ? 'list' : undefined}
          aria-expanded={canMention ? menuOpen : undefined}
          aria-controls={menuOpen ? listId : undefined}
          aria-activedescendant={activeId}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            setSelection({
              start: event.currentTarget.selectionStart,
              end: event.currentTarget.selectionEnd,
            });
            setActiveIndex(0);
          }}
          onSelect={(event) =>
            setSelection({
              start: event.currentTarget.selectionStart,
              end: event.currentTarget.selectionEnd,
            })
          }
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onCompositionStart={() => {
            clearTimeout(imeTimer.current);
            imeEnding.current = false;
            setComposing(true);
          }}
          onCompositionEnd={() => {
            setComposing(false);
            imeEnding.current = true;
            imeTimer.current = setTimeout(() => {
              imeEnding.current = false;
            }, 0);
          }}
          onKeyDown={(event) => {
            if (
              composing ||
              imeEnding.current ||
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return;
            if (choices.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault();
              setActiveIndex(
                (old) =>
                  (old + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length,
              );
              return;
            }
            if (menuOpen && event.key === 'Escape') {
              event.preventDefault();
              setDismissed(key);
              return;
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              if (event.repeat) return;
              if (active) select(active);
              else void submit();
            }
          }}
        />
        {menuOpen && (
          <div className="mention-menu">
            <span>
              {uiText('collaboration:mentionMember')}
              <small>{uiText('workspace:composerCommandHint')}</small>
            </span>
            <div
              className="mention-options shared-group-mention-options"
              id={listId}
              role="listbox"
              aria-label={uiText('collaboration:mentionMember')}
            >
              {choices.map((choice, index) => (
                <button
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={`${listId}-${choice.id}`}
                  key={choice.id}
                  aria-selected={active?.id === choice.id}
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(choice)}
                >
                  {choice.bot ? (
                    <Avatar agent={choice.bot} group={group} userId={userId} size={28} />
                  ) : (
                    <PersonInitial
                      name={choice.name}
                      userId={choice.person.userId}
                      avatarVersion={choice.person.avatarVersion}
                    />
                  )}
                  <span className="shared-group-mention-name">{choice.name}</span>
                  <small>{choice.bot ? 'Bot' : uiText('collaboration:person')}</small>
                </button>
              ))}
            </div>
            {!choices.length && (
              <p className="shared-group-no-matches" role="status">
                {uiText('collaboration:mentionNoMatches')}
              </p>
            )}
          </div>
        )}
        <input
          ref={file}
          type="file"
          hidden
          onChange={async (event) => {
            const selection = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!selection || lock.current || busy || uploading || recording) return;
            lock.current = true;
            setUploading(true);
            try {
              await upload(selection);
            } finally {
              lock.current = false;
              setUploading(false);
            }
          }}
        />
        <button
          className="icon-button composer-attach"
          type="button"
          disabled={busy || uploading || recording}
          onClick={() => file.current?.click()}
          aria-label={uiText('collaboration:attach')}
          title={uiText('collaboration:attach')}
        >
          {uploading ? (
            <Loader2 size={17} className="spin" />
          ) : (
            <Plus size={21} aria-hidden="true" />
          )}
        </button>
        {canMention && (
          <button
            type="button"
            className="icon-button composer-mention-trigger"
            aria-label={uiText('collaboration:mentionMember')}
            title={uiText('collaboration:mentionMember')}
            disabled={busy || uploading || composing || recording}
            onPointerDown={(event) => event.preventDefault()}
            onClick={openMentions}
          >
            <AtSign size={18} />
          </button>
        )}
        <div className="composer-tools">
          <ComposerEmoji
            disabled={busy || uploading || composing || recording}
            onInsert={(emoji) => {
              if (!imeEnding.current) insertComposerEmoji(textarea.current, emoji, placeCaret);
            }}
          />
        </div>
        <div className="composer-actions">
          {voiceRecording?.startButton}
          <button
            className="send-button"
            type="submit"
            disabled={busy || uploading || recording || !draft.trim()}
            aria-label={uiText('collaboration:send')}
            aria-describedby={destinationId}
            title={uiText('collaboration:send')}
          >
            {busy ? <Loader2 size={17} className="spin" /> : <ArrowUp size={18} />}
          </button>
        </div>
      </form>
      <ComposerDestination
        id={destinationId}
        privateChat={humanDirect}
        people={pickedPeople.map(([, name]) => name)}
        bots={botNames}
      />
    </div>
  );
}
