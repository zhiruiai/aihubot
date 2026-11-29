import { Forward, Loader2, Search, Users, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { groupApiPath, type GroupAccess } from '../groupCollaboration';
import { uiText } from '../i18n';
import { platformApi } from '../platform/platformApi';
import { Dialog } from './UI';
import './GroupCollaboration.css';

type ShareTarget = GroupAccess & { title: string; kind: 'group' | 'direct' };
const targetKey = (target: ShareTarget) =>
  JSON.stringify([target.workspaceId, target.conversationId]);

export interface ForwardDelivery {
  source: GroupAccess;
  kind: 'file' | 'website';
  id: string;
  name: string;
  version?: number;
}

export function ForwardDeliveryButton({
  delivery,
  userId,
  onForwarded,
  iconOnly = false,
}: {
  delivery: ForwardDelivery;
  userId: string;
  onForwarded: () => void;
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = uiText('collaboration:share');
  return (
    <>
      <button
        aria-label={label}
        title={label}
        className={iconOnly ? 'file-card-download' : 'website-project-action'}
        onClick={() => setOpen(true)}
        type="button"
      >
        <Forward size={17} aria-hidden="true" />
        {!iconOnly && <span>{label}</span>}
      </button>
      {open && (
        <ForwardDeliveryDialog
          delivery={delivery}
          userId={userId}
          onClose={() => setOpen(false)}
          onForwarded={() => {
            setOpen(false);
            onForwarded();
          }}
        />
      )}
    </>
  );
}

function ForwardDeliveryDialog({
  delivery,
  userId,
  onClose,
  onForwarded,
}: {
  delivery: ForwardDelivery;
  userId: string;
  onClose: () => void;
  onForwarded: () => void;
}) {
  const [targets, setTargets] = useState<ShareTarget[]>();
  const [query, setQuery] = useState('');
  const [selected, select] = useState<ShareTarget>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const request = useRef<AbortController | null>(null);
  const receipts = useRef(new Map<string, string>());
  const path = groupApiPath(delivery.source);
  useEffect(() => {
    const controller = new AbortController();
    const options = { expectedUser: userId, signal: controller.signal };
    setTargets(undefined);
    setError('');
    void platformApi<{ targets: ShareTarget[] }>(path + '/share-targets', 'GET', undefined, options)
      .then(({ targets }) => {
        if (!controller.signal.aborted) setTargets(targets);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [path, userId, retry]);
  useEffect(() => () => request.current?.abort(), []);
  const normalized = query.trim().toLocaleLowerCase();
  const visible = targets?.filter((target) =>
    target.title.toLocaleLowerCase().includes(normalized),
  );
  const destination = visible?.find(
    (target) => selected && targetKey(selected) === targetKey(target),
  );

  async function submit() {
    if (!destination || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const key = targetKey(destination);
    const requestId = receipts.current.get(key) || crypto.randomUUID();
    receipts.current.set(key, requestId);
    setSaving(true);
    setError('');
    try {
      await platformApi(
        path + '/shares',
        'POST',
        {
          requestId,
          kind: delivery.kind,
          id: delivery.id,
          targetWorkspaceId: destination.workspaceId,
          targetConversationId: destination.conversationId,
        },
        { expectedUser: userId, signal: controller.signal },
      );
      if (!controller.signal.aborted) onForwarded();
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  return (
    <Dialog
      portal
      title={uiText('collaboration:shareTitle')}
      subtitle={[
        delivery.name,
        delivery.version && uiText('collaboration:shareVersion', { version: delivery.version }),
      ]
        .filter(Boolean)
        .join(' · ')}
      className="group-people-dialog"
      onClose={() => {
        if (!request.current) onClose();
      }}
      footer={
        <div className="dialog-actions">
          <p className="field-help">{uiText('collaboration:shareContext')}</p>
          <button
            type="button"
            className="primary-button"
            disabled={!destination || saving}
            onClick={() => void submit()}
          >
            {saving ? <Loader2 size={16} className="spin" /> : <Forward size={16} />}
            {uiText('collaboration:share')}
          </button>
        </div>
      }
    >
      <label className="group-share-search">
        <Search size={16} aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={uiText('collaboration:shareSearch')}
          aria-label={uiText('collaboration:shareSearch')}
        />
      </label>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {!targets &&
        (error ? (
          <button
            type="button"
            className="secondary-button"
            onClick={() => setRetry((value) => value + 1)}
          >
            {uiText('collaboration:retry')}
          </button>
        ) : (
          <p className="field-help" role="status">
            {uiText('common:loading')}
          </p>
        ))}
      {targets && !visible?.length && (
        <p className="field-help">
          {uiText(targets.length ? 'collaboration:shareNoMatches' : 'collaboration:shareEmpty')}
        </p>
      )}
      {!!visible?.length && (
        <fieldset className="group-share-targets" aria-label={uiText('collaboration:shareSearch')}>
          {visible.map((target) => {
            const Icon = target.kind === 'direct' ? UserRound : Users;
            return (
              <label key={targetKey(target)}>
                <Icon size={17} aria-hidden="true" />
                <span>{target.title}</span>
                <input
                  type="radio"
                  name="forward-delivery-target"
                  checked={destination === target}
                  disabled={saving}
                  onChange={() => select(target)}
                />
              </label>
            );
          })}
        </fieldset>
      )}
    </Dialog>
  );
}
