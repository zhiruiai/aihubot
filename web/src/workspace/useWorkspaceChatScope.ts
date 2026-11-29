import { useEffect, useMemo, useRef } from 'react';
import { createChatSendScope } from '../chatSendScope';

/** Keep the local write ticket tied to the active workspace path, even while its sidebar stays visible. */
export function useWorkspaceChatScope(
  identity: { workspaceId: string | undefined; userId: string | undefined },
  enabled: boolean,
) {
  const latest = useRef(identity);
  latest.current = identity;
  const scope = useMemo(
    () => createChatSendScope({ ...identity, identity: () => latest.current }),
    [enabled, identity.userId, identity.workspaceId],
  );
  useEffect(() => {
    if (enabled) scope.resume();
    else scope.suspend();
    return () => scope.suspend();
  }, [enabled, scope]);
  return { sendIdentity: latest, sendScope: scope };
}
