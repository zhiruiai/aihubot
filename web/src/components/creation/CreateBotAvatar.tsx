import { Check, Pencil, Pipette } from 'lucide-react';
import type { ReactNode } from 'react';
import { botColors, type BotProfileDraft } from '../../botProfiles';
import { uiText } from '../../i18n';
import { Avatar } from '../Avatar';
import './CreateBotAvatar.css';

export function CreateBotAvatar({
  draft,
  disabled,
  picker,
  onChange,
}: {
  draft: BotProfileDraft;
  disabled: boolean;
  picker: ReactNode;
  onChange: (patch: Partial<BotProfileDraft>) => void;
}) {
  const selected = (draft.avatarBodyColor ?? draft.color).toUpperCase();
  const edit = uiText('workspace:editBotAvatar');
  const custom = uiText('common:avatarBodyCustom');
  function choose(color: string) {
    const value = color.toUpperCase();
    onChange({ color: value, avatarBodyColor: value });
  }
  return (
    <div className="bot-create-avatar">
      <details className="bot-avatar-disclosure">
        <summary aria-label={edit} title={edit}>
          <span className="bot-create-avatar-stage">
            <Avatar agent={draft} size={66} motion="preview" />
            <span className="bot-create-avatar-pencil">
              <Pencil size={13} aria-hidden="true" />
            </span>
          </span>
        </summary>
        {picker}
      </details>
      {!draft.avatarImageId && (
        <div
          className="bot-create-swatches"
          role="group"
          aria-label={uiText('common:avatarBodyColor')}
        >
          {botColors.map((color) => (
            <button
              key={color}
              type="button"
              disabled={disabled}
              data-color={color}
              aria-label={color}
              title={color}
              aria-pressed={selected === color}
              onClick={() => choose(color)}
            >
              <span style={{ background: color }}>
                {selected === color && <Check size={11} strokeWidth={3} aria-hidden="true" />}
              </span>
            </button>
          ))}
          <label className="bot-create-custom-color" title={custom}>
            <Pipette size={14} aria-hidden="true" />
            <input
              type="color"
              value={selected}
              disabled={disabled}
              aria-label={custom}
              onChange={(event) => choose(event.currentTarget.value)}
            />
          </label>
        </div>
      )}
    </div>
  );
}
