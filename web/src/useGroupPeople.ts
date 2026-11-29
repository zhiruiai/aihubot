import { useCallback, useEffect, useState } from 'react';
import { readGroupPeople, type GroupPeople } from './groupCollaboration';

export function useGroupPeople(
  workspaceId: string | undefined,
  conversationId: string | undefined,
  userId: string | undefined,
) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; people?: GroupPeople; error?: string }>();
  const key =
    workspaceId && conversationId && userId
      ? JSON.stringify([workspaceId, conversationId, userId])
      : '';
  useEffect(() => {
    if (!key || !workspaceId || !conversationId || !userId) return;
    let request: AbortController | undefined;
    async function refresh() {
      if (request) return;
      const controller = new AbortController();
      request = controller;
      try {
        const people = await readGroupPeople(
          { workspaceId: workspaceId!, conversationId: conversationId! },
          userId!,
          controller.signal,
        );
        if (!controller.signal.aborted) setResult({ key, people });
      } catch (cause) {
        if (!controller.signal.aborted)
          setResult((old) => ({
            key,
            people: old?.key === key ? old.people : undefined,
            error: (cause as Error).message,
          }));
      } finally {
        request = undefined;
      }
    }
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 8_000);
    window.addEventListener('focus', refresh);
    return () => {
      request?.abort();
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [key, workspaceId, conversationId, userId, revision]);
  const latest = result?.key === key ? result : undefined;
  const reload = useCallback(() => setRevision((next) => next + 1), []);
  return { people: latest?.people, error: latest?.error, loading: !!key && !latest, reload };
}
