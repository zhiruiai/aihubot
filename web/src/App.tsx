import './workspace.css';
import type { GroupAccess } from './groupCollaboration';
import { Workspace } from './workspace/Workspace';
export default function App(props: { group?: GroupAccess; routeSearch?: string }) {
  return <Workspace {...props} />;
}
