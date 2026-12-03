import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Message } from '../../../shared/types';
import { uiText } from '../i18n';
import { groupApiPath } from '../groupCollaboration';
import { platformApi } from '../platform/platformApi';

interface Request {
  inputMessageId: string;
  agentId: string;
  state: 'running' | 'retryable';
}

interface Props {
  workspaceId?: string;
  conversationId?: string;
  userId?: string;
  working: boolean;
  messages: readonly Message[];
}

export function PendingLunarLesson({
  workspaceId,
  conversationId,
  userId,
  working,
  messages,
}: Props) {
  // Older clients could finish with a text reply while an unpublished draft survived.
  // Query only potentially relevant conversations; the server resolves ownership and state.
  const relevant = messages.some(
    (m) => m.role === 'user' && /月相|上弦|月亮|moon|lunar/i.test(m.content),
  );
  if (!workspaceId || !conversationId || !userId || !relevant || working) return null;
  const path = groupApiPath({ workspaceId, conversationId }) + '/lunar-lessons';
  const last = messages.at(-1);
  return (
    <Recovery
      key={userId + path}
      path={path}
      userId={userId}
      revision={last?.id + '/' + last?.status}
      messages={messages}
    />
  );
}

function Recovery({
  path,
  userId,
  revision,
  messages,
}: {
  path: string;
  userId: string;
  revision: string;
  messages: readonly Message[];
}) {
  const [requests, setRequests] = useState<Request[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    platformApi<{ items: Request[] }>(path + '/pending', 'GET', undefined, {
      expectedUser: userId,
      signal: controller.signal,
    })
      .then(({ items }) => {
        if (!controller.signal.aborted)
          setRequests(items.filter((item) => item.state === 'retryable'));
      })
      .catch(() => {
        if (!controller.signal.aborted) setRequests([]);
      });
    return () => controller.abort();
  }, [path, userId, revision]);
  async function retry(request: Request) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(request.inputMessageId);
    setError('');
    try {
      await platformApi(
        path + '/' + encodeURIComponent(request.inputMessageId) + '/retry',
        'POST',
        { agentId: request.agentId },
        { expectedUser: userId },
      );
      if (alive.current) setRequests((items) => items.filter((item) => item !== request));
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : uiText('workspace:lunarRetryFailed'));
    } finally {
      submitting.current = false;
      if (alive.current) setBusy('');
    }
  }
  return (
    <>
      {requests
        .filter((r) => messages.some((m) => m.id === r.inputMessageId))
        .map((r) => (
          <div className="lunar-lesson-retry" key={r.inputMessageId + r.agentId}>
            <span>{uiText('workspace:lunarRetryPending')}</span>
            <button type="button" disabled={!!busy} onClick={() => void retry(r)}>
              <RotateCcw size={14} aria-hidden="true" />
              {uiText(
                busy === r.inputMessageId
                  ? 'workspace:lunarRetryStarting'
                  : 'workspace:lunarRetryAction',
              )}
            </button>
          </div>
        ))}
      {error && (
        <p role="alert" className="lunar-lesson-retry">
          {error}
        </p>
      )}
    </>
  );
}
