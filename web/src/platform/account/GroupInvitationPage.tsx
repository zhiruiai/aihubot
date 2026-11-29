import { ArrowRight, Loader2, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AccountSession } from '../../../../shared/platform';
import {
  groupInvitationApiPath,
  groupInvitePath,
  groupPath,
  type GroupAccess,
  type GroupInvitePreview,
} from '../../groupCollaboration';
import { uiText } from '../../i18n';
import { accountEntryPath, platformApi, platformTime } from '../platformApi';
import { AccountShell } from './AccountShell';

export default function GroupInvitationPage({ token }: { token: string }) {
  const [info, setInfo] = useState<{ preview: GroupInvitePreview; session: AccountSession }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [accepting, setAccepting] = useState(false);
  const request = useRef<AbortController | null>(null);
  const path = groupInvitationApiPath(token);
  const next = groupInvitePath(token);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setInfo(undefined);
    setError('');
    void Promise.all([
      platformApi<GroupInvitePreview>(path, 'GET', undefined, options),
      platformApi<AccountSession>('/account/session', 'GET', undefined, options),
    ])
      .then(([preview, session]) => {
        if (!controller.signal.aborted) setInfo({ preview, session });
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [path, retry]);
  useEffect(() => () => request.current?.abort(), []);

  async function accept() {
    const user = info?.session.user;
    if (!user || user.localOnly || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setAccepting(true);
    setError('');
    try {
      const group = await platformApi<GroupAccess>(path, 'POST', undefined, {
        expectedUser: user.id,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) window.location.assign(groupPath(group));
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setAccepting(false);
    }
  }
  return (
    <AccountShell
      title={uiText('collaboration:inviteTitle')}
      subtitle={uiText('collaboration:invitePreview')}
    >
      {error && (
        <p className="platform-error" role="alert">
          {error}
        </p>
      )}
      {!info &&
        (error ? (
          <button
            type="button"
            className="secondary-button platform-full-button"
            onClick={() => setRetry((value) => value + 1)}
          >
            {uiText('collaboration:retry')}
          </button>
        ) : (
          <div className="platform-loading" role="status">
            <Loader2 className="spin" size={20} />
            <p>{uiText('common:loading')}</p>
          </div>
        ))}
      {info && (
        <>
          <div className="platform-invitation">
            <Users size={25} aria-hidden="true" />
            <strong>{info.preview.title}</strong>
            <small>
              {uiText('collaboration:inviteExpires', {
                date: platformTime(info.preview.expiresAt),
              })}
            </small>
          </div>
          {!info.preview.available ? (
            <p className="platform-error">{uiText('collaboration:inviteUnavailable')}</p>
          ) : info.session.authenticated && !info.session.user?.localOnly ? (
            <>
              {info.session.user && (
                <p className="platform-help">
                  {info.session.user.name} · {info.session.user.email}
                </p>
              )}
              <button
                type="button"
                className="primary-button platform-full-button"
                disabled={accepting}
                onClick={() => void accept()}
              >
                {accepting && <Loader2 size={16} className="spin" />}
                {uiText('collaboration:acceptInvite')}
              </button>
            </>
          ) : (
            <>
              <a
                className="primary-button platform-full-button"
                href={accountEntryPath('login', next)}
              >
                {uiText('collaboration:signInToJoin')}
                <ArrowRight size={16} aria-hidden="true" />
              </a>
              <a
                className="secondary-button platform-full-button"
                href={accountEntryPath('register', next)}
              >
                {uiText('collaboration:registerToJoin')}
              </a>
            </>
          )}
        </>
      )}
    </AccountShell>
  );
}
