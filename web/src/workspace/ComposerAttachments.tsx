import { Plus, Paperclip, Plug } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ConnectedApp } from '../../../shared/app-connections';
import { uiText } from '../i18n';
import { isSharedBot } from '../../../shared/shared-bots';
import type { ChatComposerProps } from './ChatComposer';

export function ComposerAttachments({
  data,
  sharedGroup,
  sharedUnavailable,
  currentComposer,
  members,
  uploading,
  selected,
  fileRef,
  sendScope,
  updateComposer,
  composerKey = selected,
  composerRef,
}: Pick<
  ChatComposerProps,
  | 'data'
  | 'sharedGroup'
  | 'sharedUnavailable'
  | 'currentComposer'
  | 'members'
  | 'uploading'
  | 'selected'
  | 'fileRef'
  | 'sendScope'
  | 'updateComposer'
  | 'composerKey'
  | 'composerRef'
>) {
  const allowApps =
    !sharedGroup &&
    !sharedUnavailable &&
    !currentComposer.mentions &&
    !currentComposer.requestVoiceMemo &&
    members.length > 0 &&
    !members.some(isSharedBot);
  const apps = allowApps ? data?.apps : undefined;
  const disabled = uploading.has(selected);
  const onFile = () => fileRef.current?.click();
  const ticket = sendScope.ticket();
  function onApp(app: ConnectedApp) {
    if (!sendScope.current(ticket)) return;
    updateComposer(composerKey, (draft) => ({
      ...draft,
      appContext: { connectionId: app.id, revision: app.revision, name: app.name },
    }));
    composerRef.current?.focus();
  }
  const [open, setOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const available = (apps || []).filter((app) => app.status === 'connected' && app.toolCount > 0);
  const latest = useRef(available);
  latest.current = available;
  const expanded = open && available.length > 0 && !disabled;
  const label = uiText(
    available.length ? 'workspace:composerAddContent' : 'workspace:text_c8a47d001848',
  );
  useEffect(() => {
    if (!expanded) return;
    const dismiss = (event: PointerEvent) => {
      if (!group.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [expanded]);
  return (
    <div
      className="composer-attachment-control"
      ref={group}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        className="icon-button composer-attach"
        aria-expanded={available.length ? expanded : undefined}
        aria-controls={expanded ? id : undefined}
        disabled={disabled}
        onClick={() => (available.length ? setOpen(!open) : onFile())}
      >
        <Plus size={21} aria-hidden="true" />
      </button>
      {expanded && (
        <div
          className="composer-attachment-options mention-menu"
          id={id}
          role="group"
          aria-label={label}
        >
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onFile();
            }}
          >
            <Paperclip size={16} />
            {uiText('workspace:text_c8a47d001848')}
          </button>
          <span>{uiText('workspace:composerConnectedPlugins')}</span>
          <div className="mention-options">
            {available.map((app) => (
              <button
                type="button"
                key={app.id}
                onClick={() => {
                  const current = latest.current.find(
                    (item) => item.id === app.id && item.revision === app.revision,
                  );
                  setOpen(false);
                  if (current) onApp(current);
                }}
              >
                <Plug size={16} />
                {app.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
