import { useEffect, useMemo, useRef, useState } from 'react';
import { NewChatPicker } from '../components/NewChatPicker';
import { AppBrandMark } from '../components/AppBrandMark';
import {
  CollaborationActions,
  CollaborationNavigationError,
  useJoinedConversationRows,
} from '../components/CollaborationNavigation';
import {
  ConversationSidebarFilters,
  ConversationSidebarToggle,
  useConversationSidebarCollapsed,
  useConversationSidebarView,
} from '../components/ConversationSidebarFilters';
import { uiText } from '../i18n';
import { ConversationSidebarSearch } from '../components/ConversationSidebarSearch';
import { LayoutGrid, Plug, Plus, Search, Settings } from 'lucide-react';
import { MobileBotShortcuts, MobileHomeHeader } from '../components/MobileHome';
import { SidebarRosterList } from '../components/SidebarRoster';
import { ConversationSidebarShortcuts } from '../components/SidebarRailMenu';
import { IconButton } from '../components/UI';
import { AccountMenu } from '../platform/AccountAccess';
import { useOpenConversationRoute } from '../platform/conversationRoutes';
import { workspacePath } from '../platform/platformApi';
import { groupPath, type GroupAccess } from '../groupCollaboration';
import type { Conversation } from '../../../shared/types';
import type { RosterDialogRequest } from '../components/roster/types';
import type { WorkspaceModel } from './types';

type SidebarAction = 'new' | 'search' | 'gallery' | 'apps' | 'settings' | RosterDialogRequest;

export function WorkspaceSidebar({
  mobileHome,
  account,
  openSettings,
  openApps,
  online,
  connectionLabel,
  refresh,
  canManage,
  openSearch,
  openCreate,
  openTemplates,
  search,
  setSearch,
  data,
  sidebar,
  selected,
  primary,
  conversationWorking,
  sendScope,
  openConversation,
  clockNow,
  roster,
  openRoster,
  openPrimary,
  setToast,
  sync,
  navigationScope,
  modal,
  sharedGroup,
  sharedWorking,
  sharedUpdatedAt,
  sharedPreview,
  onOpenJoined,
  compactInitially,
}: Pick<
  WorkspaceModel,
  | 'mobileHome'
  | 'account'
  | 'openSettings'
  | 'openApps'
  | 'online'
  | 'connectionLabel'
  | 'refresh'
  | 'canManage'
  | 'openSearch'
  | 'openCreate'
  | 'openTemplates'
  | 'search'
  | 'setSearch'
  | 'data'
  | 'sidebar'
  | 'selected'
  | 'primary'
  | 'conversationWorking'
  | 'sendScope'
  | 'openConversation'
  | 'clockNow'
  | 'roster'
  | 'openRoster'
  | 'openPrimary'
  | 'setToast'
  | 'sync'
  | 'navigationScope'
  | 'modal'
> & {
  sharedGroup?: GroupAccess;
  sharedWorking?: boolean;
  sharedUpdatedAt?: string;
  sharedPreview?: string;
  onOpenJoined?: () => void;
  compactInitially?: boolean;
}) {
  const [picker, setPicker] = useState<{ scope: string; ticket: number }>();
  const [pending, setPending] = useState<SidebarAction>();
  const openRoute = useOpenConversationRoute();
  const workspaceId = account?.workspace.id;
  const sharedAddress = sharedGroup && groupPath(sharedGroup);
  const accountUser = account?.session.user;
  const collaborationUser = accountUser && !accountUser.localOnly ? accountUser.id : undefined;
  const [view, setView] = useConversationSidebarView(accountUser?.id);
  const [collapsed, setCollapsed] = useConversationSidebarCollapsed(
    accountUser?.id,
    compactInitially,
  );
  const query = mobileHome ? '' : search;
  const localConversations = useMemo(
    () =>
      collaborationUser
        ? data.conversations.filter((row) => !row.isHumanDirect)
        : data.conversations,
    [collaborationUser, data.conversations],
  );
  const rosterData = { ...data, conversations: localConversations };
  const localConversationIds = useMemo(
    () => new Set(localConversations.map(({ id }) => id)),
    [localConversations],
  );
  const joined = useJoinedConversationRows(collaborationUser, query, {
    workspaceId,
    conversationIds: localConversationIds,
    refreshKey: sharedAddress,
  });
  const latest = useRef({ navigationScope, modal, sendScope });
  latest.current = { navigationScope, modal, sendScope };
  useEffect(() => setPicker(undefined), [navigationScope, modal, sharedAddress]);
  function openPicker() {
    const ticket = sendScope.ticket();
    if (!modal && sendScope.current(ticket)) setPicker({ scope: navigationScope, ticket });
  }
  const pickerCurrent = () =>
    !!picker &&
    latest.current.navigationScope === picker.scope &&
    !latest.current.modal &&
    latest.current.sendScope.current(picker.ticket);
  function runAction(action: SidebarAction) {
    if (typeof action !== 'string') openRoster(action);
    else if (action === 'new') openPicker();
    else if (action === 'search') openSearch('all');
    else if (action === 'gallery') openTemplates({ kind: 'library' });
    else if (action === 'apps') openApps();
    else openSettings();
  }
  function requestAction(action: SidebarAction) {
    if (sharedGroup && workspaceId) {
      setPending(action);
      openRoute(workspacePath(workspaceId));
    } else runAction(action);
  }
  useEffect(() => {
    if (!pending || sharedGroup) return;
    setPending(undefined);
    runAction(pending);
  }, [pending, sharedGroup]);
  function openRow(target: Conversation) {
    if (sharedGroup && workspaceId) {
      openRoute(`${workspacePath(workspaceId)}?conversation=${encodeURIComponent(target.id)}`);
    } else if (sendScope.current(sendScope.ticket())) openConversation(target);
  }
  const localSelected = sharedGroup
    ? sharedGroup.workspaceId === workspaceId
      ? sharedGroup.conversationId
      : ''
    : selected;
  const joinedChats = joined.rows.map((row) =>
    groupPath(row) === sharedAddress && sharedUpdatedAt
      ? { ...row, updatedAt: sharedUpdatedAt }
      : row,
  );
  const railItems = [
    {
      label: uiText('workspace:botGalleryTitle'),
      icon: LayoutGrid,
      action: () => requestAction('gallery'),
    },
    {
      label: uiText('workspace:text_b1bea2878095'),
      icon: Plug,
      action: () => requestAction('apps'),
    },
    {
      label: uiText('workspace:text_df3d58c7d84b'),
      icon: Settings,
      action: () => requestAction('settings'),
    },
  ];
  return (
    <>
      <aside
        className="sidebar conversation-sidebar workspace-sidebar"
        aria-label={uiText('workspace:text_c980de330fcb')}
        data-sidebar-collapsed={collapsed}
      >
        {mobileHome && (
          <MobileHomeHeader
            accountMenu={
              account ? (
                <AccountMenu
                  session={account.session}
                  activeWorkspaceId={account.workspace.id}
                  onSettings={() => requestAction('settings')}
                  onApps={() => requestAction('apps')}
                />
              ) : undefined
            }
            collaborationAction={
              collaborationUser ? (
                <CollaborationActions key={collaborationUser} userId={collaborationUser} compact />
              ) : undefined
            }
            online={online}
            connectionLabel={online ? undefined : connectionLabel}
            onRetry={refresh}
            canCreateBot={canManage}
            onSettings={() => requestAction('settings')}
            onApps={() => requestAction('apps')}
            onSearch={() => requestAction('search')}
            onCreate={() => requestAction('new')}
            createLabel={uiText('workspace:newChatTitle')}
          />
        )}
        <div className="sidebar-toolbar">
          <span className="app-wordmark" title="aihubot">
            <AppBrandMark size={26} />
            <span className="sidebar-brand-name">aihubot</span>
          </span>
          <div className="toolbar-actions">
            <IconButton
              label={uiText('workspace:text_feb95554de09')}
              onClick={() => requestAction('search')}
            >
              <Search size={17} />
            </IconButton>
            <IconButton
              label={uiText('workspace:newChatTitle')}
              onClick={() => requestAction('new')}
            >
              <Plus size={17} />
            </IconButton>
            <ConversationSidebarToggle collapsed={collapsed} onChange={setCollapsed} />
          </div>
        </div>
        <ConversationSidebarSearch value={search} onChange={setSearch} />
        <ConversationSidebarFilters value={view} onChange={setView} />
        <div className="conversation-list">
          {mobileHome && view === 'bots' && (
            <MobileBotShortcuts
              agents={data.agents}
              conversations={sidebar.visible.filter((row) => !row.isHumanDirect)}
              sidebarRoster={data.sidebarRoster}
              selectedId={localSelected}
              primaryConversationId={primary?.id}
              isWorking={conversationWorking}
              onOpen={openRow}
            />
          )}
          <SidebarRosterList
            data={rosterData}
            query={query}
            mobile={mobileHome}
            view={view}
            joinedChats={view === 'bots' ? [] : joinedChats}
            joinedChatsLoaded={view === 'bots' || (joined.loaded && !joined.failed)}
            joinedSelected={sharedAddress}
            joinedWorking={sharedWorking}
            joinedPreview={sharedPreview}
            onOpenJoined={onOpenJoined}
            selected={localSelected}
            now={clockNow}
            roster={sharedGroup ? { ...roster, busy: true } : roster}
            onOpen={openRow}
            working={conversationWorking}
            onDialog={requestAction}
            onPrimary={() => openPrimary()}
            onNotice={setToast}
          />
          {view !== 'bots' && joined.failed && (
            <CollaborationNavigationError onRetry={joined.retry} />
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-shortcuts">
            {collaborationUser && !mobileHome ? (
              <CollaborationActions
                key={collaborationUser}
                userId={collaborationUser}
                railItems={railItems}
              />
            ) : (
              <ConversationSidebarShortcuts items={railItems} />
            )}
            <button
              type="button"
              className="sidebar-shortcut"
              aria-label={uiText('workspace:botGalleryTitle')}
              title={uiText('workspace:botGalleryTitle')}
              onClick={() => requestAction('gallery')}
            >
              <LayoutGrid size={17} aria-hidden="true" />
              <span>{uiText('workspace:botGalleryTitle')}</span>
            </button>
            <button
              type="button"
              className="sidebar-shortcut"
              aria-label={uiText('workspace:text_b1bea2878095')}
              title={uiText('workspace:text_b1bea2878095')}
              onClick={() => requestAction('apps')}
            >
              <Plug size={17} aria-hidden="true" />
              <span>{uiText('workspace:text_b1bea2878095')}</span>
            </button>
          </div>
          <div className="sidebar-profile">
            {account ? (
              <AccountMenu session={account.session} activeWorkspaceId={account.workspace.id} />
            ) : (
              <button type="button" className="profile-button" onClick={() => openSettings()}>
                <span className="user-avatar" aria-hidden="true">
                  H
                </span>
                <span>
                  {uiText('workspace:text_e30e9ba009e8')}
                  <small>
                    <span className={`tiny-dot ${online ? '' : 'disconnected'}`} />
                    {online
                      ? uiText('workspace:text_8d3e69d58cfc')
                      : sync.phase === 'syncing'
                        ? uiText('workspace:text_73049ea75578')
                        : uiText('workspace:text_360f969c99aa')}
                  </small>
                </span>
              </button>
            )}
            <IconButton
              className="sidebar-settings"
              label={uiText('workspace:text_df3d58c7d84b')}
              onClick={() => requestAction('settings')}
            >
              <Settings size={17} aria-hidden="true" />
            </IconButton>
          </div>
        </div>
      </aside>
      {pickerCurrent() && (
        <NewChatPicker
          key={navigationScope}
          data={rosterData}
          canCreateBot={canManage}
          isCurrent={pickerCurrent}
          onClose={() => setPicker(undefined)}
          onOpen={openConversation}
          onCreate={(mode) => openCreate(undefined, mode)}
          onOpenGallery={() => openTemplates({ kind: 'library' })}
        />
      )}
    </>
  );
}
