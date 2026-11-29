import { SmilePlus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { uiText } from '../i18n';
import './ComposerEmoji.css';

const emojis = [
  '😀',
  '😊',
  '😂',
  '🥰',
  '😉',
  '🤔',
  '😅',
  '😮',
  '😢',
  '🙏',
  '👍',
  '👏',
  '🙌',
  '💪',
  '🤝',
  '👀',
  '❤️',
  '🔥',
  '🎉',
  '✨',
  '✅',
  '💡',
  '📌',
  '🐳',
];

export function insertComposerEmoji(
  field: HTMLTextAreaElement | null,
  emoji: string,
  update: (value: string, caret: number) => void,
) {
  if (!field || field.readOnly || field.disabled) return;
  const { value, selectionStart, selectionEnd } = field;
  update(
    value.slice(0, selectionStart) + emoji + value.slice(selectionEnd),
    selectionStart + emoji.length,
  );
}

export function restoreComposerCaret(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  caret: number,
) {
  requestAnimationFrame(() => {
    const field = ref.current;
    if (!field?.isConnected || field.value !== value) return;
    field.focus();
    field.setSelectionRange(caret, caret);
  });
}

export function ComposerEmoji({
  disabled,
  onInsert,
}: {
  disabled?: boolean;
  onInsert: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = uiText('workspace:composerEmoji');
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !group.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div
      className="composer-emoji"
      ref={group}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="icon-button composer-emoji-trigger"
        disabled={disabled}
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <SmilePlus size={17} aria-hidden="true" />
      </button>
      {open && !disabled && (
        <div className="composer-emoji-panel" id={id} role="group" aria-label={label}>
          {emojis.map((emoji) => (
            <button
              type="button"
              key={emoji}
              onClick={() => {
                setOpen(false);
                onInsert(emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
