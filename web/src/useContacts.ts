import { useEffect, useRef, useState } from 'react';
import type { GroupAccess } from './groupCollaboration';
import { platformApi } from './platform/platformApi';

type Contact = { userId: string; name: string; avatarVersion?: string };
type Directory = { enabled: boolean; contacts: Contact[] };
type State = { userId: string; directory?: Directory; failure?: 'read' | 'update' };
const directoryPath = '/account/contacts';

export function useContacts(userId: string) {
  const [state, setState] = useState<State>();
  const [revision, setRevision] = useState(0);
  const [savingUser, setSavingUser] = useState<string>();
  const mutation = useRef<AbortController | null>(null);
  const scope = state?.userId === userId ? state : undefined;

  useEffect(() => {
    const request = new AbortController();
    void platformApi<Directory>(directoryPath, 'GET', undefined, {
      signal: request.signal,
      expectedUser: userId,
    }).then(
      (directory) => {
        if (!request.signal.aborted) setState({ userId, directory });
      },
      () => {
        if (!request.signal.aborted) setState({ userId, failure: 'read' });
      },
    );
    return () => request.abort();
  }, [userId, revision]);

  useEffect(() => () => mutation.current?.abort(), [userId]);

  function setFailure(failure: State['failure']) {
    setState((current) => ({
      userId,
      directory: current?.userId === userId ? current.directory : undefined,
      failure,
    }));
  }

  async function update(method: 'PATCH' | 'POST' | 'DELETE', body?: object, contact?: string) {
    if (mutation.current && !mutation.current.signal.aborted) return;
    const request = new AbortController();
    mutation.current = request;
    setSavingUser(userId);
    setFailure(undefined);
    try {
      const path = contact ? directoryPath + '/' + encodeURIComponent(contact) : directoryPath;
      const directory = await platformApi<Directory>(path, method, body, {
        expectedUser: userId,
        signal: request.signal,
      });
      if (!request.signal.aborted) setState({ userId, directory });
    } catch {
      if (!request.signal.aborted) setFailure('update');
    } finally {
      if (mutation.current === request) {
        mutation.current = null;
        setSavingUser(undefined);
      }
    }
  }

  return {
    directory: scope?.directory,
    failure: scope?.failure,
    saving: savingUser === userId,
    reload: () => {
      setFailure(undefined);
      setRevision((value) => value + 1);
    },
    setEnabled: (enabled: boolean) => update('PATCH', { enabled }),
    save: (group: GroupAccess, personId: string) => update('POST', { ...group, userId: personId }),
    remove: (personId: string) => update('DELETE', undefined, personId),
  };
}
