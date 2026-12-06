import { AtSign } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { composerChoiceLabel } from './composerChoiceLabel';
import { uiText } from '../i18n';
import type { WorkspaceModel } from './types';
import { useComposerCommands, type CommandProps } from './useComposerCommands';
import './composerCommands.css';

export type ComposerInputProps = CommandProps & {
  websitePrompt?: string;
  destinationId?: string;
  attachmentControl?: ReactNode;
} & Pick<
    WorkspaceModel,
    | 'appearance'
    | 'setDraft'
    | 'compositionRef'
    | 'pendingDictation'
    | 'insertDictation'
    | 'pasteFiles'
    | 'toggleDictation'
    | 'send'
    | 'conversation'
  >;

export function ComposerInput(props: ComposerInputProps) {
  const commands = useComposerCommands(props);
  const imeEnding = useRef(false);
  const pointer = useRef<{ x: number; y: number }>(undefined);
  const mixed = props.sharedGroup;
  const mentionTitle = uiText(
    mixed ? 'collaboration:mentionMember' : 'workspace:composerMentionTitle',
  );
  const { mentionOpen, active } = commands;
  const activeId =
    active && (mentionOpen || commands.open)
      ? mentionOpen
        ? `mention-option-${active.id}`
        : `composer-command-${commands.items.indexOf(active)}`
      : undefined;
  const title = mentionOpen ? mentionTitle : uiText('workspace:composerCommands');
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  return (
    <>
      {(commands.open || mentionOpen) && (
        <div className="mention-menu composer-command-menu">
          <span>
            {title}
            <small>{uiText('workspace:composerCommandHint')}</small>
          </span>
          <div
            className="mention-options"
            role="listbox"
            id={mentionOpen ? 'composer-mentions' : 'composer-commands'}
            aria-label={title}
          >
            {commands.items.map((item, index) => (
              <button
                key={item.id}
                id={mentionOpen ? `mention-option-${item.id}` : `composer-command-${index}`}
                type="button"
                role="option"
                aria-disabled={
                  (item.kind === 'recruiterNavigation' && props.recruiter?.pending) || undefined
                }
                aria-selected={active?.id === item.id}
                className={active?.id === item.id ? 'active' : ''}
                onPointerDown={(event) => event.preventDefault()}
                onPointerMove={(event) => {
                  if (pointer.current?.x === event.clientX && pointer.current.y === event.clientY)
                    return;
                  pointer.current = { x: event.clientX, y: event.clientY };
                  commands.setIndex(index);
                }}
                onClick={() => commands.choose(item)}
              >
                {composerChoiceLabel(item, props.recruiter?.pending)}
              </button>
            ))}
            {!commands.items.length && (
              <p role="status">
                {uiText(
                  mentionOpen ? 'workspace:composerNoMentions' : 'workspace:composerNoCommands',
                )}
              </p>
            )}
          </div>
        </div>
      )}
      <textarea
        ref={props.composerRef}
        data-thread-root-id={props.threadRootId}
        spellCheck={props.appearance.spellCheck}
        value={props.draft}
        onChange={(event) => {
          props.setDraft(event.target.value);
          commands.readSelection(event.currentTarget);
        }}
        onFocus={() => commands.focus()}
        onBlur={() => commands.blur()}
        onSelect={(event) => commands.readSelection(event.currentTarget)}
        onCompositionStart={() => {
          imeEnding.current = false;
          props.compositionRef.current = true;
          commands.composition(true);
        }}
        onCompositionEnd={() => {
          imeEnding.current = true;
          props.compositionRef.current = false;
          commands.composition(false);
          // Let the IME's final input/change event update the draft first.
          setTimeout(() => {
            imeEnding.current = false;
            if (props.compositionRef.current) return;
            commands.readSelection();
            const pending = props.pendingDictation.current;
            props.pendingDictation.current = null;
            if (pending) props.insertDictation(pending.capture, pending.text);
          }, 0);
        }}
        onPaste={props.pasteFiles}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={commands.open || mentionOpen}
        aria-controls={
          commands.open ? 'composer-commands' : mentionOpen ? 'composer-mentions' : undefined
        }
        aria-activedescendant={activeId}
        aria-describedby={props.destinationId}
        onKeyDown={(event) => {
          if (
            props.composerRef.current?.readOnly ||
            props.composerRef.current?.disabled ||
            props.compositionRef.current ||
            imeEnding.current ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return;
          if (event.key === 'Enter' && event.repeat) {
            event.preventDefault();
            return;
          }
          if (
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === 'd'
          ) {
            event.preventDefault();
            if (!event.repeat) props.toggleDictation();
            return;
          }
          if (commands.keyDown(event)) return;
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void props.send();
          }
        }}
        placeholder={
          props.websitePrompt
            ? uiText('workspace:websiteComposerPlaceholder')
            : props.currentComposer.skillId
              ? uiText('workspace:composerSkillTaskPlaceholder')
              : props.threadRootId
                ? uiText('workspace:threadComposer')
                : mixed
                  ? uiText('collaboration:message')
                  : uiText('workspace:text_97c58dddcb9f', {
                      value0: props.conversation?.title || 'Bot',
                    })
        }
        rows={1}
        aria-label={
          props.websitePrompt ??
          uiText(props.threadRootId ? 'workspace:threadComposer' : 'workspace:text_387278213e79')
        }
      />
      {props.attachmentControl}
      {mixed && (
        <button
          type="button"
          className="icon-button composer-mention-trigger"
          aria-label={mentionTitle}
          title={mentionTitle}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            if (!props.compositionRef.current && !imeEnding.current) commands.openMentions();
          }}
        >
          <AtSign size={18} aria-hidden="true" />
        </button>
      )}
    </>
  );
}
