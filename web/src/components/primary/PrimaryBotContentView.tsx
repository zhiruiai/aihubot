import { uiText } from '../../i18n';
import { Check, Loader2 } from 'lucide-react';
import { isSharedBot } from '../../../../shared/shared-bots';
import { displayTimeZone as timeZoneLabel } from '../../timeZones';
import { Avatar } from '../Avatar';
import { BotProfileFields } from '../BotProfileFields';
import { TimeZoneSelect } from '../TimeZoneSelect';
import { Dialog } from '../UI';
import { PrimaryBotFollowUpStatus } from './parts';
import type { usePrimaryBotContent } from './usePrimaryBotContent';
export type PrimaryBotContentModel = ReturnType<typeof usePrimaryBotContent>;
export function PrimaryBotContentView(model: PrimaryBotContentModel) {
  const {
    navigate,
    close,
    props,
    loading,
    base,
    available,
    mode,
    locked,
    review,
    avatarEdits,
    setMode,
    save,
    agentId,
    setAgentId,
    draft,
    setDraft,
    checkIn,
    setCheckIn,
    scope,
    running,
    saving,
    confirmClear,
    setConfirmClear,
    error,
    notice,
    readCurrent,
    observed,
    openCurrent,
    accept,
    leave,
    setLeave,
  } = model;
  return (
    <Dialog
      title={uiText('bots:text_1671a317eae2')}
      className="primary-bot-dialog"
      onClose={close}
      footer={
        <div className="dialog-actions">
          {leave || confirmClear ? (
            <>
              <button
                className="secondary-button"
                type="button"
                disabled={saving}
                autoFocus
                onClick={close}
              >
                {leave ? uiText('bots:text_fd4b9e3b6c68') : uiText('bots:text_572cf45ba436')}
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={saving}
                onClick={() => {
                  if (leave) {
                    setLeave(null);
                    leave();
                  } else {
                    setConfirmClear(false);
                    void save(true);
                  }
                }}
              >
                {leave ? uiText('bots:text_58e5be3a8762') : uiText('bots:text_5ba0e9b41015')}
              </button>
            </>
          ) : (
            <>
              {available && base?.agentId && !loading && !review && (
                <button
                  type="button"
                  className="text-button primary-clear"
                  disabled={locked}
                  onClick={() => setConfirmClear(true)}
                >
                  {uiText('bots:text_4a5c95d4624a')}
                </button>
              )}
              <button type="button" className="secondary-button" onClick={close}>
                {uiText(
                  available && !review && !loading
                    ? 'bots:text_2cd0f3be8738'
                    : 'bots:text_c0b3fbff51cc',
                )}
              </button>
              {available && !loading && !review && (
                <button
                  type="submit"
                  form="primary-bot-form"
                  className="primary-button"
                  disabled={
                    locked || avatarEdits.pending || (mode === 'create' && !draft.name.trim())
                  }
                >
                  {saving ? (
                    <>
                      <Loader2 size={15} className="spin" />
                      {uiText('common:text_6bdb4435095e')}
                    </>
                  ) : mode === 'create' ? (
                    uiText('bots:text_38d449759b48')
                  ) : (
                    uiText('bots:text_b6611e21e93c')
                  )}
                </button>
              )}
            </>
          )}
        </div>
      }
    >
      <div hidden={!!leave || confirmClear}>
        {loading ? (
          <p className="field-help" role="status">
            <Loader2 size={16} className="spin" />
            {uiText('bots:text_9c697a228db4')}
          </p>
        ) : props.team || (base && !base.available) ? (
          <div className="primary-bot-unavailable">
            <p>
              {props.team || base?.reason === 'team_workspace'
                ? uiText('bots:text_9655b182a74d')
                : uiText('bots:text_015b70e362e5')}
            </p>
            {props.personalHref && (
              <a className="primary-button" href={props.personalHref}>
                {uiText('bots:text_a88158b8268a')}
              </a>
            )}
          </div>
        ) : available ? (
          <>
            <div className="segmented" role="tablist" aria-label={uiText('bots:text_6045d25b234c')}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'select'}
                className={mode === 'select' ? 'active' : ''}
                disabled={locked || review || avatarEdits.pending}
                onClick={() => {
                  if (!avatarEdits.current().pending) setMode('select');
                }}
              >
                {uiText('bots:text_a7406d22ea9e')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'create'}
                className={mode === 'create' ? 'active' : ''}
                disabled={locked || review}
                onClick={() => setMode('create')}
              >
                {uiText('bots:text_4fe8c9e54f4f')}
              </button>
            </div>
            <form
              className="dialog-form"
              id="primary-bot-form"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              {mode === 'select' ? (
                <div
                  className="primary-bot-choices"
                  role="group"
                  aria-label={uiText('bots:text_90720d48efec')}
                >
                  {props.agents.some((agent) => !isSharedBot(agent)) ? (
                    props.agents
                      .filter((agent) => !isSharedBot(agent))
                      .map((agent) => (
                        <button
                          type="button"
                          className={`primary-bot-choice ${agentId === agent.id ? 'chosen' : ''}`}
                          aria-pressed={agentId === agent.id}
                          disabled={locked || review}
                          key={agent.id}
                          onClick={() => setAgentId(agent.id)}
                        >
                          <Avatar agent={agent} size={37} />
                          <span>
                            <strong>{agent.name}</strong>
                            <small>{agent.role}</small>
                          </span>
                          {agentId === agent.id && <Check size={16} />}
                        </button>
                      ))
                  ) : (
                    <p className="field-help">{uiText('bots:text_9daff14ab627')}</p>
                  )}
                </div>
              ) : (
                <BotProfileFields
                  modelSelection
                  compactCreation
                  key={avatarEdits.resetKey}
                  draft={draft}
                  onChange={setDraft}
                  disabled={locked || review}
                  workspaceId={props.workspaceId}
                  locationWorkspace={props.locationWorkspace}
                  userId={props.userId}
                  onAvatarActivity={(value) => avatarEdits.set('profile', value)}
                  onAvatarChange={(patch) => {
                    avatarEdits.markChanged();
                    setDraft((current) => ({ ...current, ...patch }));
                  }}
                />
              )}
              <div className="primary-checkin">
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={checkIn.enabled}
                    disabled={locked || review}
                    onChange={(event) =>
                      setCheckIn((value) => ({ ...value, enabled: event.target.checked }))
                    }
                  />
                  <span>
                    {uiText('bots:text_f4e20f65cd75')}
                    <small>{uiText('bots:text_ac53575297e8')}</small>
                  </span>
                </label>
                {checkIn.enabled && (
                  <div className="primary-checkin-time">
                    <label>
                      {uiText('bots:text_fb592eec3572')}
                      <input
                        type="time"
                        value={checkIn.time}
                        disabled={locked || review}
                        onChange={(event) =>
                          setCheckIn((value) => ({ ...value, time: event.target.value }))
                        }
                      />
                    </label>
                    <TimeZoneSelect
                      value={checkIn.timeZone}
                      disabled={locked || review}
                      onChange={(timeZone) => {
                        if (scope.current(scope.ticket()) && !running.current && !locked && !review)
                          setCheckIn((value) => ({ ...value, timeZone }));
                      }}
                    />
                  </div>
                )}
                <PrimaryBotFollowUpStatus state={props.state} status={props.checkInStatus} />
              </div>
            </form>
          </>
        ) : null}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {(review || (!base && !loading)) && (
          <div className="bot-form-notice">
            {review && <p>{notice || uiText('bots:text_98a74b2103de')}</p>}
            <button
              type="button"
              className="secondary-button"
              disabled={locked}
              onClick={() => void readCurrent()}
            >
              {saving ? uiText('bots:text_6b72c3d6855c') : uiText('bots:text_1ba48cafb80f')}
            </button>
            {observed && (
              <>
                <p>
                  {uiText('bots:text_f5cc49a1e91b')}
                  {props.agents.find((agent) => agent.id === observed.agentId)?.name ||
                    (observed.agentId
                      ? uiText('bots:text_7f3f16616f9e')
                      : uiText('bots:text_88f6fc489aa1'))}
                  {uiText('common:punct_eb0d5884569b')}
                </p>
                <p>
                  {observed.checkIn.enabled
                    ? uiText('bots:text_51d4d09366df', {
                        value0: observed.checkIn.time,
                        value1: timeZoneLabel(observed.checkIn.timeZone),
                      })
                    : uiText('bots:text_a188c00c2295')}
                </p>
                <div>
                  {observed.agentId && (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={locked}
                      onClick={() => navigate(() => void openCurrent(observed))}
                    >
                      {uiText('bots:text_cd72be5a8016')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={locked}
                    onClick={() => navigate(() => accept(observed))}
                  >
                    {uiText('bots:text_99a84ed6f45a')}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {(leave || confirmClear) && (
        <div className="primary-confirm" role="alert">
          <strong>
            {leave ? uiText('bots:text_bd9007cf9598') : uiText('bots:text_551776b60b32')}
          </strong>
          <p>{leave ? uiText('bots:text_9bde188ec4a1') : uiText('bots:text_34b82d33da12')}</p>
        </div>
      )}
    </Dialog>
  );
}
