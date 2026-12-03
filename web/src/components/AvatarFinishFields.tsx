import { useId } from 'react';
import { AVATAR_MATERIALS } from '../../../shared/types';
import { avatarMaterial } from '../avatarThemeCatalog';
import type { BotProfileDraft } from '../botProfiles';
import { uiText } from '../i18n';

const materials = {
  matte: 'common:avatarMaterialMatte',
  gloss: 'common:avatarMaterialGloss',
  glass: 'common:avatarMaterialGlass',
} as const;
const eyePresets = [
  ['#202936', 'common:avatarEyeInk'],
  ['#F3F7FF', 'common:avatarEyeSnow'],
  ['#E9AA46', 'common:avatarEyeAmber'],
] as const;

export function AvatarFinishFields({
  draft,
  disabled,
  onChange,
}: {
  draft: BotProfileDraft;
  disabled: boolean;
  onChange: (patch: Partial<BotProfileDraft>) => void;
}) {
  const id = useId();
  const color = draft.avatarEyeColor?.toUpperCase() || '';
  return (
    <div className="avatar-finish-fields">
      <label>
        <span id={`${id}-material`}>{uiText('common:avatarMaterial')}</span>
        <select
          disabled={disabled}
          aria-labelledby={`${id}-material`}
          value={draft.avatarMaterial ?? ''}
          onChange={({ currentTarget }) =>
            onChange({
              avatarMaterial: avatarMaterial(currentTarget.value) ?? null,
            })
          }
        >
          <option value="">{uiText('common:avatarInheritTheme')}</option>
          {AVATAR_MATERIALS.map((material) => (
            <option key={material} value={material}>
              {uiText(materials[material])}
            </option>
          ))}
        </select>
      </label>
      <div className="avatar-eye-field">
        <label>
          <span id={`${id}-eyes`}>{uiText('common:avatarEyeColor')}</span>
          <select
            disabled={disabled}
            aria-labelledby={`${id}-eyes`}
            value={color}
            onChange={({ currentTarget }) =>
              onChange({ avatarEyeColor: currentTarget.value || null })
            }
          >
            <option value="">{uiText('common:avatarInheritTheme')}</option>
            {eyePresets.map(([hex, name]) => (
              <option key={hex} value={hex}>
                {uiText(name)}
              </option>
            ))}
            {color && !eyePresets.some(([hex]) => hex === color) && (
              <option value={color}>{color}</option>
            )}
          </select>
        </label>
        <input
          type="color"
          aria-label={uiText('common:avatarEyeCustom')}
          title={uiText('common:avatarEyeCustom')}
          value={color || eyePresets[0][0]}
          disabled={disabled}
          onChange={({ currentTarget }) =>
            onChange({ avatarEyeColor: currentTarget.value.toUpperCase() })
          }
        />
      </div>
    </div>
  );
}
