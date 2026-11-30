import { withPrimaryBot } from '../primaryBot';
import { PrimaryBotDialog } from '../components/PrimaryBotDialog';
import { uiText } from '../i18n';
import { useOpenConversationRoute } from '../platform/conversationRoutes';
import { workspacePath } from '../platform/platformApi';
import { currentWorkspaceId } from '../workspace-scope';
import type { WorkspaceModel } from './types';

export default function WorkspacePrimaryBotDialog({
  data,
  account,
  currentUserId,
  personalSpace,
  primaryMode,
  sync,
  setData,
  selectedRef,
  setSelected,
  showChat,
  setToast,
  refresh,
  roomPath,
  onClose,
}: Pick<
  WorkspaceModel,
  | 'data'
  | 'account'
  | 'currentUserId'
  | 'personalSpace'
  | 'primaryMode'
  | 'sync'
  | 'setData'
  | 'selectedRef'
  | 'setSelected'
  | 'showChat'
  | 'setToast'
  | 'refresh'
> & {
  roomPath?: string;
  onClose: () => void;
}) {
  const openRoute = useOpenConversationRoute();
  return (
    <PrimaryBotDialog
      state={data.primaryBot}
      defaultTimeZone={data.workspaceTimeZone?.timeZone}
      checkInStatus={data.primaryCheckIn}
      agents={data.agents}
      workspaceId={account?.workspace.id || currentWorkspaceId()}
      userId={currentUserId}
      team={account?.workspace.kind === 'team'}
      personalHref={personalSpace ? `/w/${personalSpace.id}` : account ? '/account' : undefined}
      initialMode={roomPath ? undefined : primaryMode}
      locationWorkspace={
        roomPath
          ? () =>
              window.location.pathname.replace(/\/$/, '') === roomPath
                ? account?.workspace.id
                : undefined
          : undefined
      }
      onClose={onClose}
      onSaved={(state, confirmed) => {
        sync.written();
        setData((previous) => withPrimaryBot(previous, state, confirmed));
        if (confirmed) {
          selectedRef.current = confirmed.conversation.id;
          setSelected(confirmed.conversation.id);
          if (roomPath && account)
            openRoute(
              workspacePath(account.workspace.id) +
                '?conversation=' +
                encodeURIComponent(confirmed.conversation.id),
            );
          else showChat(confirmed.conversation.id);
        }
        onClose();
        setToast(
          state.agentId
            ? uiText('workspace:text_43d2a419cf60')
            : uiText('workspace:text_a3521172883c'),
        );
        void refresh();
      }}
    />
  );
}
