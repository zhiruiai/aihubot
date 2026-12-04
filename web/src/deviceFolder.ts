import type { AccountSession } from '../../shared/platform';
export type FolderScope = { expectedUser: string; workspaceId: string };
export type FolderStatus = {
  state: 'off' | 'online' | 'offline' | 'occupied' | 'retrying' | 'folderChanged';
  folder?: string;
};
type DeviceFolder = Record<
  'resume' | 'status' | 'enable' | 'disable',
  (scope: FolderScope) => Promise<FolderStatus>
>;
declare global {
  interface Window {
    openbotDeviceFolder?: DeviceFolder;
  }
}
export function deviceFolder() {
  return typeof window === 'undefined' ? undefined : window.openbotDeviceFolder;
}

export function personalFolderScope(session?: AccountSession | null): FolderScope | undefined {
  if (!session?.authenticated || !session.user || session.user.status !== 'active') return;
  const home = session.workspaces.find(
    (w) => w.kind === 'personal' && w.status === 'active' && w.role === 'owner',
  );
  if (home) return { expectedUser: session.user.id, workspaceId: home.id };
}
