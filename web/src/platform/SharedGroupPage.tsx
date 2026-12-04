import { useLayoutEffect, useState } from 'react';
import type { AccountSession } from '../../../shared/platform';
import { AppBrandMark } from '../components/AppBrandMark';
import { ConversationSidebarSearch } from '../components/ConversationSidebarSearch';
import {
  CollaborationActions,
  CollaborationConversations,
} from '../components/CollaborationNavigation';
import {
  ConversationSidebarFilters,
  ConversationSidebarToggle,
  useConversationSidebarCollapsed,
  useConversationSidebarView,
} from '../components/ConversationSidebarFilters';
import { groupPath, type GroupAccess } from '../groupCollaboration';
import { useConversationDetailsState } from '../conversationDetailsState';
import { uiText } from '../i18n';
import { useMobileHome } from '../components/MobileHome';
import { AccountMenu } from './AccountAccess';
import { ConversationRouteLink } from './conversationRoutes';
import { workspacePath } from './platformApi';
import { SharedGroupRoom, type RoomLayout } from './groupChat/SharedGroupRoom';
import '../workspace.css';

export default function SharedGroupPage({
  group,
  session,
  userId,
}: {
  group: GroupAccess;
  session: AccountSession;
  userId: string;
}) {
  const homeWorkspaceId = session.workspaces.find(
    (item) => item.kind === 'personal' && item.status === 'active',
  )?.id;
  const back = homeWorkspaceId ? workspacePath(homeWorkspaceId) : '/';
  const address = groupPath(group);
  const [roomLayout, setRoomLayout] = useState<RoomLayout>();
  const metadata = roomLayout?.address === address ? roomLayout : undefined;
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useConversationSidebarCollapsed(userId);
  const [detailsOpen, setDetailsOpen] = useConversationDetailsState(userId);
  const [sidebarView, setSidebarView] = useConversationSidebarView(userId);
  const [listOpen, setListOpen] = useState(false);
  const mobile = useMobileHome();
  const showDetails = detailsOpen && !listOpen && !metadata?.unavailable;
  useLayoutEffect(() => {
    setListOpen(false);
    if (mobile) setDetailsOpen(false);
  }, [address, mobile, setDetailsOpen]);
  return (
    <main
      className={`shared-group-page app-shell ${listOpen ? '' : 'mobile-chat-open'}${metadata?.previewing ? ' with-website' : showDetails ? ' with-detail' : ''}`}
    >
      <aside
        className="sidebar conversation-sidebar"
        data-sidebar-collapsed={collapsed}
        aria-label={uiText('workspace:text_c980de330fcb')}
      >
        <div className="sidebar-toolbar">
          <ConversationRouteLink
            href={back}
            className="app-wordmark collaboration-home"
            aria-label={uiText('collaboration:back')}
          >
            <AppBrandMark size={26} />
            <span className="sidebar-brand-name">aihubot</span>
          </ConversationRouteLink>
          <div className="toolbar-actions">
            <ConversationSidebarToggle collapsed={collapsed} onChange={setCollapsed} />
          </div>
          {listOpen && (
            <button
              className="secondary-button shared-group-back-mobile"
              type="button"
              onClick={() => setListOpen(false)}
            >
              {uiText('collaboration:returnToConversation')}
            </button>
          )}
        </div>
        <ConversationSidebarSearch value={search} onChange={setSearch} />
        <ConversationSidebarFilters value={sidebarView} onChange={setSidebarView} />
        <div className="conversation-list">
          <CollaborationConversations
            userId={userId}
            query={search}
            selected={group}
            homeWorkspaceId={homeWorkspaceId}
            view={sidebarView}
            working={metadata?.working ?? false}
            updatedAt={metadata?.updatedAt}
            preview={metadata?.preview}
          />
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-shortcuts">
            <CollaborationActions key={userId} userId={userId} railItems={[]} />
          </div>
          <div className="sidebar-profile">
            <AccountMenu session={session} activeWorkspaceId={homeWorkspaceId} />
          </div>
        </div>
      </aside>
      <SharedGroupRoom
        key={address}
        group={group}
        userId={userId}
        showDetails={showDetails}
        setDetails={setDetailsOpen}
        onRoomLayout={setRoomLayout}
        onShowList={() => setListOpen(true)}
      />
    </main>
  );
}
