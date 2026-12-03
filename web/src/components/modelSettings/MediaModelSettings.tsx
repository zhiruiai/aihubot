import { ChevronDown, Clapperboard, Image, Images } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { MediaModelRoute, MediaModelRoutes, ModelProfile } from '../../../../shared/types';
import type { createAppConnectionScope } from '../../appConnections';
import { uiText } from '../../i18n';

const kinds = ['image', 'video'] as const;
type Kind = (typeof kinds)[number];

export function MediaModelSettings({
  scope,
  routes,
  publicModels,
  profiles,
  locked,
  onSaving,
  onSaved,
}: {
  scope: ReturnType<typeof createAppConnectionScope>;
  routes: MediaModelRoutes;
  publicModels?: Record<Kind, string>;
  profiles: ModelProfile[];
  locked: boolean;
  onSaving: (saving: boolean) => void;
  onSaved: (routes: MediaModelRoutes) => void;
}) {
  const [edits, setEdits] = useState<Partial<MediaModelRoutes>>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const available = (p: ModelProfile) =>
    p.configured &&
    p.provider !== 'kilo-free' &&
    (!!p.baseUrl || p.provider === 'openai' || p.provider === 'xai');
  const draft = { ...routes, ...edits };
  const changed = kinds.filter(
    (kind) =>
      draft[kind]?.protocol !== routes[kind]?.protocol ||
      draft[kind]?.model !== routes[kind]?.model ||
      draft[kind]?.profileId !== routes[kind]?.profileId,
  );

  function edit(kind: Kind, route: MediaModelRoute | null) {
    setEdits((previous) => ({ ...previous, [kind]: route }));
    setError('');
    setSaved(false);
  }

  function chooseService(kind: Kind, value: string) {
    if (value === 'huggingface-space' && publicModels) {
      edit(kind, { protocol: 'huggingface-space', model: publicModels[kind] });
      return;
    }
    const profile = profiles.find((entry) => entry.id === value);
    edit(
      kind,
      profile
        ? {
            profileId: profile.id,
            protocol: profile.provider === 'xai' ? 'xai' : 'openai',
            model: '',
          }
        : null,
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (locked || !changed.length) return;
    const ticket = scope.ticket();
    onSaving(true);
    setSaved(false);
    setError('');
    try {
      const result = await scope.request<MediaModelRoutes>(
        '/media-models',
        'PUT',
        Object.fromEntries(changed.map((kind) => [kind, draft[kind]])),
      );
      if (!scope.current(ticket)) return;
      onSaved(result);
      setEdits({});
      setSaved(true);
    } catch (cause) {
      if (scope.current(ticket)) setError((cause as Error).message);
    } finally {
      onSaving(false);
    }
  }

  return (
    <details className="media-model-settings">
      <summary>
        <Images size={16} aria-hidden="true" />
        {uiText('settings:mediaModels')}
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <p className="field-help">{uiText('settings:mediaModelsHelp')}</p>
      <form className="dialog-form" onSubmit={save}>
        <div className="media-model-grid">
          {kinds.map((kind) => {
            const route = draft[kind];
            const Icon = kind === 'image' ? Image : Clapperboard;
            return (
              <fieldset key={kind} disabled={locked}>
                <legend>
                  <Icon size={15} aria-hidden="true" />
                  {uiText(kind === 'image' ? 'settings:generateImage' : 'settings:generateVideo')}
                </legend>
                <label>
                  {uiText('settings:mediaConnection')}
                  <select
                    value={
                      route?.protocol === 'huggingface-space'
                        ? route.protocol
                        : route?.profileId || ''
                    }
                    onChange={(event) => chooseService(kind, event.target.value)}
                  >
                    <option value="">{uiText('settings:mediaDisabled')}</option>
                    {publicModels && (
                      <option value="huggingface-space">
                        {uiText('settings:publicMediaDemo')}
                      </option>
                    )}
                    {profiles
                      .filter((profile) => available(profile) || profile.id === route?.profileId)
                      .map((profile) => (
                        <option value={profile.id} key={profile.id} disabled={!available(profile)}>
                          {profile.name}
                        </option>
                      ))}
                  </select>
                </label>
                {route?.protocol === 'huggingface-space' && (
                  <div className="media-public-info">
                    <strong>{route.model}</strong>
                    <p>{uiText('settings:publicMediaHelp')}</p>
                  </div>
                )}
                {route && route.protocol !== 'huggingface-space' && (
                  <>
                    <label>
                      {uiText('settings:mediaProtocol')}
                      <select
                        value={route.protocol}
                        onChange={(event) =>
                          edit(kind, {
                            ...route,
                            protocol: event.target.value === 'xai' ? 'xai' : 'openai',
                          })
                        }
                      >
                        <option value="openai">OpenAI</option>
                        <option value="xai">xAI</option>
                      </select>
                    </label>
                    <label>
                      {uiText('settings:mediaModelId')}
                      <input
                        type="text"
                        value={route.model}
                        maxLength={200}
                        spellCheck={false}
                        required
                        onChange={(event) => edit(kind, { ...route, model: event.target.value })}
                      />
                    </label>
                  </>
                )}
              </fieldset>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <div className="media-model-actions">
          {saved && <span role="status">{uiText('settings:mediaSaved')}</span>}
          <button
            type="submit"
            className="secondary-button"
            disabled={
              locked ||
              !changed.length ||
              kinds.some((kind) => draft[kind] && !draft[kind]?.model.trim())
            }
          >
            {uiText('settings:applyMedia')}
          </button>
        </div>
      </form>
    </details>
  );
}
