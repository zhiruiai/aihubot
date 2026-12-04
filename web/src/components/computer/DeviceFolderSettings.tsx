import type { AccountSession } from '../../../../shared/platform';
import { useEffect, useRef, useState } from 'react';
import { Folder, FolderOpen } from 'lucide-react';
import {
  deviceFolder,
  personalFolderScope,
  type FolderScope,
  type FolderStatus,
} from '../../deviceFolder';
import { uiText } from '../../i18n';
import './ComputerConnectionSettingsView.css';

export function DeviceFolderSettings({ session }: { session?: AccountSession }) {
  const props = personalFolderScope(session);
  if (!props || !deviceFolder()) return null;
  return <FolderPanel key={props.workspaceId + props.expectedUser} {...props} />;
}

function FolderPanel({ expectedUser, workspaceId }: FolderScope) {
  const [status, setStatus] = useState<FolderStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const version = useRef(0);
  const requestBusy = useRef(false);
  useEffect(() => {
    let disposed = false;
    async function refresh() {
      if (requestBusy.current) return;
      const seq = version.current;
      try {
        const next = await deviceFolder()!.status({ workspaceId, expectedUser });
        if (!disposed && seq === version.current) {
          setStatus(next);
          setError(false);
        }
      } catch {
        if (!disposed && seq === version.current) setError(true);
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => {
      disposed = true;
      version.current++;
      window.clearInterval(timer);
    };
  }, [expectedUser, workspaceId]);
  async function action(method: 'enable' | 'disable') {
    if (requestBusy.current) return;
    const seq = ++version.current;
    requestBusy.current = true;
    setError(false);
    setBusy(true);
    try {
      const next = await deviceFolder()![method]({ workspaceId, expectedUser });
      if (seq === version.current) setStatus(next);
    } catch {
      if (seq === version.current) setError(true);
    } finally {
      requestBusy.current = false;
      if (seq === version.current) setBusy(false);
    }
  }
  const on = status?.state === 'online' || status?.state === 'retrying';
  return (
    <section className="computer-location-chooser" aria-labelledby="device-folder-heading">
      <div className="computer-location-heading">
        <div>
          <h3 id="device-folder-heading">{uiText('computer:device_folder_title')}</h3>
          <p>{uiText('computer:device_folder_help')}</p>
        </div>
      </div>
      {status?.folder && (
        <div className="device-folder-state" role="status">
          <Folder size={16} aria-hidden="true" />
          <strong>{status.folder}</strong>
          <span>{uiText(`computer:device_folder_${status.state}`)}</span>
        </div>
      )}
      <div className="computer-location-actions">
        {!on && (
          <button
            className="secondary-button"
            disabled={busy}
            onClick={() => void action('enable')}
          >
            <FolderOpen size={15} aria-hidden="true" />
            {uiText(
              status?.folder ? 'computer:device_folder_reconnect' : 'computer:device_folder_enable',
            )}
          </button>
        )}
        {status?.folder && (
          <button
            className="secondary-button"
            disabled={busy}
            onClick={() => void action('disable')}
          >
            {uiText('computer:device_folder_disable')}
          </button>
        )}
      </div>
      {error && (
        <p className="computer-connection-error" role="alert">
          {uiText('computer:device_folder_error')}
        </p>
      )}
    </section>
  );
}
