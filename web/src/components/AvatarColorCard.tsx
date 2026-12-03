import { Check, Pipette, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { AVATAR_COLORS } from '../../../shared/avatar-palette';
import { uiText } from '../i18n';
import './AvatarColorCard.css';

const eyes = [
  ['#202936', 'common:avatarEyeInk'],
  ['#F3F7FF', 'common:avatarEyeSnow'],
  ['#E9AA46', 'common:avatarEyeAmber'],
] as const;

export function AvatarColorCard({
  kind,
  value,
  fallback,
  disabled,
  defaults = false,
  onChange,
  onReset,
}: {
  kind: 'body' | 'eyes';
  value?: string;
  fallback: string;
  disabled: boolean;
  defaults?: boolean;
  onChange: (hex: string) => void;
  onReset?: () => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState<string>();
  const body = kind === 'body';
  const title = body
    ? uiText(defaults ? 'common:avatarDefaultBodyColor' : 'common:avatarBodyColor')
    : uiText(defaults ? 'common:avatarDefaultEyeColor' : 'common:avatarEyeColor');
  const custom = uiText(body ? 'common:avatarBodyCustom' : 'common:avatarEyeCustom');
  const hex = (value ?? fallback).toUpperCase();
  const presets = body
    ? AVATAR_COLORS.map((c) => [c, c])
    : eyes.map(([c, key]) => [c, uiText(key)]);

  function choose(color: string) {
    setEditing(undefined);
    onChange(color.toUpperCase());
  }
  function commit(input: string) {
    const match = /^#?([0-9a-f]{6})$/i.exec(input.trim());
    if (match) choose('#' + match[1]);
    else setEditing(undefined);
  }

  return (
    <div className="avatar-color-card" role="group" aria-labelledby={id}>
      <div className="avatar-color-heading">
        <span id={id}>{title}</span>
        {onReset && (
          <button
            type="button"
            disabled={disabled || !value}
            onClick={() => {
              setEditing(undefined);
              onReset();
            }}
            title={uiText(defaults ? 'common:avatarThemeOriginal' : 'common:avatarInheritTheme')}
            aria-label={uiText('common:avatarResetColor', { color: title })}
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="avatar-color-controls">
        <label className="avatar-color-native" title={custom}>
          <span style={{ backgroundColor: hex }} aria-hidden="true" />
          <Pipette size={13} aria-hidden="true" />
          <input
            type="color"
            disabled={disabled}
            aria-label={custom}
            value={hex}
            onChange={(event) => choose(event.currentTarget.value)}
          />
        </label>
        <input
          className="avatar-color-hex"
          type="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={7}
          disabled={disabled}
          aria-label={uiText('common:avatarColorHex', { color: title })}
          value={editing ?? (value ? hex : '')}
          placeholder={
            onReset
              ? uiText(defaults ? 'common:avatarThemeOriginal' : 'common:avatarInheritTheme')
              : hex
          }
          onChange={(event) => setEditing(event.currentTarget.value)}
          onBlur={(event) => {
            if (editing !== undefined) commit(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (editing !== undefined) commit(event.currentTarget.value);
            }
            if (event.key === 'Escape' && editing !== undefined) {
              event.stopPropagation();
              setEditing(undefined);
            }
          }}
        />
      </div>
      <div className="avatar-color-presets">
        {presets.map(([c, name]) => (
          <button
            type="button"
            key={c}
            disabled={disabled}
            title={name}
            aria-label={name}
            aria-pressed={!!value && hex === c}
            onClick={() => choose(c)}
          >
            <span style={{ backgroundColor: c }}>
              {!!value && hex === c && <Check size={11} aria-hidden="true" />}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
