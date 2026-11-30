import { uiText } from '../i18n';
import { Loader2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Bootstrap } from '../../../shared/types';
import { WorkspaceAvatarThemeProvider } from '../avatarAppearance';
import { Avatar } from '../components/Avatar';
import { groupPath, type GroupAccess } from '../groupCollaboration';
import { useOpenConversationRoute } from '../platform/conversationRoutes';
import { platformApi } from '../platform/platformApi';
import { routedConversationId } from '../mobileNavigation';
import SharedGroupPage from '../platform/SharedGroupPage';
import { HumanVoiceCallProvider } from '../platform/groupChat/HumanVoiceCall';
import { conversationSelectionKey, defaultConversation } from '../primaryBot';
import { useWorkspaceController } from './useWorkspaceController';
import { WorkspaceLayout } from './WorkspaceLayout';
export function Workspace({
  group,
  routeSearch = '',
}: {
  group?: GroupAccess;
  routeSearch?: string;
}) {
  const model = useWorkspaceController(!group);
  const openConversation = useOpenConversationRoute();
  const { data, sidebar, loadError, refresh } = model;
  const workspaceId = model.account?.workspace.id;
  const userId = model.currentUserId;
  const linkId =
    new URLSearchParams(routeSearch).get('conversation') ||
    (!group && !model.mobileHome
      ? routedConversationId(window.history.state, model.navigationScope)
      : undefined);
  const linked = linkId && data?.conversations.find(({ id }) => id === linkId);
  const current = linkId ? linked : model.conversation;
  const directId = !group && current && current.isHumanDirect ? current.id : undefined;
  const direct =
    !model.account?.session.user?.localOnly && workspaceId && userId && directId
      ? groupPath({ workspaceId, conversationId: directId })
      : undefined;
  const [sidebarFailed, setSidebarFailed] = useState(false);
  const needsSidebar = !!group && !data;
  useEffect(() => {
    if (!needsSidebar || !workspaceId || !userId) return;
    const controller = new AbortController();
    void platformApi<Bootstrap>(
      `/workspaces/${encodeURIComponent(workspaceId)}/bootstrap`,
      'GET',
      undefined,
      {
        expectedUser: userId,
        signal: controller.signal,
      },
    ).then(
      (snapshot) => {
        if (!controller.signal.aborted) model.setData(snapshot);
      },
      () => {
        if (!controller.signal.aborted) setSidebarFailed(true);
      },
    );
    return () => controller.abort();
  }, [model.setData, needsSidebar, userId, workspaceId]);
  const appliedLink = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (group || !linkId) {
      appliedLink.current = null;
      return;
    }
    if (!data || appliedLink.current === linkId) return;
    const target = data.conversations.find(({ id }) => id === linkId);
    if (!target || target.isHumanDirect) return;
    appliedLink.current = linkId;
    if (model.selectedRef.current !== target.id) model.openConversation(target);
  }, [group, data, linkId]);
  useEffect(() => {
    if (!direct) return;
    try {
      const key = conversationSelectionKey({ workspaceId, userId });
      if (localStorage.getItem(key) === directId) localStorage.removeItem(key);
    } catch {}
    if (data && model.selectedRef.current === directId) {
      const fallback = defaultConversation('', data);
      model.selectedRef.current = fallback;
      model.setSelected(fallback);
    }
    openConversation(direct, true);
  }, [data, direct, directId, openConversation, userId, workspaceId]);
  const content =
    group && sidebarFailed && !data && model.account && userId ? (
      <SharedGroupPage group={group} session={model.account.session} userId={userId} />
    ) : !data || !sidebar || direct ? (
      <main className="loading-screen">
        <Avatar size={66} />
        <h1>aihubot</h1>
        <p>
          {loadError
            ? uiText('workspace:text_2d23d399d69c')
            : uiText('workspace:text_f09d3e238f4e')}
        </p>
        {loadError ? (
          <>
            <small>{loadError}</small>
            <button className="primary-button" onClick={() => void refresh()}>
              {uiText('workspace:text_68891ab35cab')}
            </button>
          </>
        ) : (
          <Loader2 className="spin" size={18} />
        )}
      </main>
    ) : (
      <WorkspaceLayout {...model} data={data} sidebar={sidebar} sharedGroup={group} />
    );
  return model.account && model.currentUserId ? (
    <WorkspaceAvatarThemeProvider
      workspaceId={model.account.workspace.id}
      userId={model.currentUserId}
    >
      <HumanVoiceCallProvider
        key={model.currentUserId}
        userId={model.account.session.user?.localOnly ? undefined : model.currentUserId}
      >
        {content}
      </HumanVoiceCallProvider>
    </WorkspaceAvatarThemeProvider>
  ) : (
    content
  );
}
