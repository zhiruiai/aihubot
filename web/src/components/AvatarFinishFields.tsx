import { useId, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { AVATAR_MATERIALS, type AvatarMaterial, type BotAgent } from '../../../shared/types';
import { avatarMaterial } from '../avatarThemeCatalog';
import { uiText } from '../i18n';
import './AvatarFinishFields.css';

const materials = {
  matte: 'common:avatarMaterialMatte',
  gloss: 'common:avatarMaterialGloss',
  glass: 'common:avatarMaterialGlass',
  ceramic: 'common:avatarMaterialCeramic',
  metal: 'common:avatarMaterialMetal',
  pearl: 'common:avatarMaterialPearl',
} as const;
const eyePresets = [
  ['#202936', 'common:avatarEyeInk'],
  ['#F3F7FF', 'common:avatarEyeSnow'],
  ['#E9AA46', 'common:avatarEyeAmber'],
] as const;

export function AvatarFinishFields({
  value,
  disabled,
  renderSample,
  onMaterialChange,
  onEyeColorChange,
}: {
  value: Pick<BotAgent, 'avatarEyeColor' | 'avatarMaterial'>;
  renderSample?: (material: AvatarMaterial | undefined) => ReactNode;
  disabled: boolean;
  onMaterialChange: (value: AvatarMaterial | undefined) => void;
  onEyeColorChange: (value: string | undefined) => void;
}) {
  const id = useId();
  const color = value.avatarEyeColor?.toUpperCase() || '';
  const defaultLabel = uiText(
    renderSample ? 'common:avatarThemeOriginal' : 'common:avatarInheritTheme',
  );
  return (
    <div className="avatar-finish-fields" data-samples={renderSample ? '' : undefined}>
      {renderSample ? (
        <div role="group" className="avatar-material-samples" aria-labelledby={`${id}-material`}>
          <span id={`${id}-material`}>{uiText('common:avatarDefaultMaterial')}</span>
          <div className="avatar-material-grid">
            {[undefined, ...AVATAR_MATERIALS].map((material) => {
              const name = material ? uiText(materials[material]) : defaultLabel;
              const selected = material === (value.avatarMaterial ?? undefined);
              return (
                <button
                  type="button"
                  key={material ?? 'theme'}
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => onMaterialChange(material)}
                >
                  {renderSample(material)}
                  <span>{name}</span>
                  {selected && <Check size={12} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <label>
          <span id={`${id}-material`}>{uiText('common:avatarMaterial')}</span>
          <select
            disabled={disabled}
            aria-labelledby={`${id}-material`}
            value={value.avatarMaterial ?? ''}
            onChange={({ currentTarget }) => onMaterialChange(avatarMaterial(currentTarget.value))}
          >
            <option value="">{defaultLabel}</option>
            {AVATAR_MATERIALS.map((material) => (
              <option key={material} value={material}>
                {uiText(materials[material])}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="avatar-eye-field">
        <label>
          <span id={`${id}-eyes`}>
            {uiText(renderSample ? 'common:avatarDefaultEyeColor' : 'common:avatarEyeColor')}
          </span>
          <select
            disabled={disabled}
            aria-labelledby={`${id}-eyes`}
            value={color}
            onChange={({ currentTarget }) => onEyeColorChange(currentTarget.value || undefined)}
          >
            <option value="">{defaultLabel}</option>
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
          onChange={({ currentTarget }) => onEyeColorChange(currentTarget.value.toUpperCase())}
        />
      </div>
    </div>
  );
}
