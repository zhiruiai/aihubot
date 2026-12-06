import { ArrowLeft, ArrowRight, ChevronRight, KeyRound, Loader2, Zap } from 'lucide-react';
import { useId, useState } from 'react';
import { KILO_FREE_PROFILE } from '../../../../shared/free-model';
import { uiText } from '../../i18n';
import { Dialog } from '../UI';
import { credentialPlaceholder, newProfile, providers, type SettingsDialogProps } from './parts';
import { useModelSettingsDialog } from './useModelSettingsDialog';
import './FirstModelSetup.css';

export default function FirstModelSetup(props: SettingsDialogProps & { team: boolean }) {
  const [own, setOwn] = useState(false);
  const form = useId();
  const model = useModelSettingsDialog({ ...props, showManagement: false });
  const { draft, edit, locked, profile, pending, list, error } = model;
  const configured = props.settings.configured;
  const close = () => {
    if (!model.pendingRef.current) props.onClose();
  };
  const custom = draft?.provider === 'custom';
  const showSave = own && !!draft;
  const existing = !!profile?.configured && !model.dirty;
  const canSave =
    !locked &&
    !!draft &&
    !!draft.model.trim() &&
    (existing || model.useOnSave) &&
    (!custom || !!draft.baseUrl.trim());

  return (
    <Dialog
      title={uiText(own ? 'settings:firstModelOwn' : 'settings:firstModelTitle')}
      subtitle={uiText(
        own
          ? 'settings:firstModelVerify'
          : configured
            ? 'settings:firstUseModelReady'
            : props.team
              ? 'settings:firstModelShared'
              : 'settings:firstModelPersonal',
      )}
      onClose={close}
      className="first-model-setup"
      footer={
        <div className="dialog-actions">
          {own ? (
            <button
              type="button"
              className="secondary-button"
              disabled={!!pending}
              onClick={() => setOwn(false)}
            >
              <ArrowLeft size={15} />
              {uiText('settings:firstModelBack')}
            </button>
          ) : configured ? (
            <button type="button" className="primary-button" onClick={close}>
              {uiText('settings:firstUseModelContinue')}
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="secondary-button" disabled={!!pending} onClick={close}>
              {uiText('settings:firstModelLater')}
            </button>
          )}
          {showSave && (
            <button type="submit" form={form} className="primary-button" disabled={!canSave}>
              {pending ? <Loader2 size={15} className="spin" /> : <ArrowRight size={15} />}
              {uiText('settings:modelSetupSaveAndUse')}
            </button>
          )}
        </div>
      }
    >
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {configured && !own && (
        <div className="first-model-options">
          <button type="button" disabled={locked} onClick={() => setOwn(true)}>
            <KeyRound aria-hidden="true" />
            <span>
              <strong>{props.settings.model}</strong>
              <small>{uiText('settings:firstUseModelEdit')}</small>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      )}
      {(!configured || own) &&
        !list &&
        (model.loading ? (
          <p role="status" className="model-loading">
            <Loader2 size={15} className="spin" />
            {uiText('settings:text_8a044dd74276')}
          </p>
        ) : (
          <button
            type="button"
            className="secondary-button"
            onClick={() => void model.loadProfiles()}
          >
            {uiText('settings:text_5d3bf702b137')}
          </button>
        ))}
      {!configured && !own && list && (
        <div className="first-model-options">
          <button type="button" disabled={locked} onClick={() => setOwn(true)}>
            <KeyRound aria-hidden="true" />
            <span>
              <strong>{uiText('settings:firstModelOwn')}</strong>
              <small>{uiText('settings:firstModelOwnHelp')}</small>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
          <button type="button" disabled={locked} onClick={() => void model.save(undefined, true)}>
            <Zap aria-hidden="true" />
            <span>
              <strong>{uiText('settings:firstModelTrial')}</strong>
              <small>{uiText('settings:modelFreeHelp')}</small>
            </span>
            {pending ? (
              <Loader2 aria-hidden="true" className="spin" />
            ) : (
              <ChevronRight aria-hidden="true" />
            )}
          </button>
        </div>
      )}
      {own && draft && (
        <form
          className="dialog-form first-model-fields"
          id={form}
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSave) return;
            if (existing) void model.activate();
            else void model.save();
          }}
        >
          {list && list.profiles.length > 1 && (
            <label>
              {uiText('settings:firstModelProfile')}
              <select
                disabled={locked}
                value={model.selected}
                onChange={(e) => model.choose(e.target.value)}
              >
                {list.profiles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {uiText('settings:text_e0e987445174')}
            <select
              disabled={locked}
              value={draft.provider}
              onChange={(e) => {
                const provider = e.target.value;
                const preset = provider === 'deepseek' ? newProfile() : undefined;
                edit({
                  provider,
                  model: preset?.model || '',
                  name: preset?.name || provider,
                  baseUrl: '',
                  apiKey: '',
                  vision: false,
                });
              }}
            >
              {!providers.some(([key]) => key === draft.provider) && (
                <option value={draft.provider}>{draft.provider}</option>
              )}
              {providers
                .filter(([key]) => key !== KILO_FREE_PROFILE.provider || draft.provider === key)
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {uiText('settings:text_8b84338de394')}
            <input
              required
              maxLength={200}
              disabled={locked || draft.provider === KILO_FREE_PROFILE.provider}
              value={draft.model}
              placeholder={uiText('settings:text_25030e2fdf5f')}
              onChange={(e) =>
                edit({
                  model: e.target.value,
                  name: e.target.value.trim().slice(0, 80) || draft.provider,
                })
              }
            />
          </label>
          {draft.provider !== KILO_FREE_PROFILE.provider && (
            <>
              {custom ? (
                <label>
                  {uiText('settings:firstModelEndpoint')}
                  <input
                    type="url"
                    required={custom}
                    disabled={locked}
                    value={draft.baseUrl}
                    placeholder="https://…/v1"
                    onChange={(e) => edit({ baseUrl: e.target.value, apiKey: '' })}
                  />
                </label>
              ) : (
                <details key={model.selected + draft.provider} open={!!profile?.baseUrl}>
                  <summary>{uiText('settings:firstModelEndpoint')}</summary>
                  <input
                    type="url"
                    aria-label={uiText('settings:firstModelEndpoint')}
                    disabled={locked}
                    value={draft.baseUrl}
                    placeholder="https://…/v1"
                    onChange={(e) => edit({ baseUrl: e.target.value, apiKey: '' })}
                  />
                </details>
              )}
              <label>
                API Key
                <input
                  type="password"
                  spellCheck={false}
                  autoComplete="new-password"
                  disabled={locked}
                  value={draft.apiKey}
                  placeholder={credentialPlaceholder(model.endpointChanged ? undefined : profile)}
                  onChange={(e) => edit({ apiKey: e.target.value })}
                />
                <small>{uiText('settings:firstModelKeyHelp')}</small>
              </label>
            </>
          )}
        </form>
      )}
    </Dialog>
  );
}
