import { deviceFolder, personalFolderScope } from './deviceFolder';
import { uiText } from './i18n/account';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import type { AccountSession } from '../../shared/platform';
import { parseBotTemplatePath } from '../../shared/bot-templates';
import { parseSharedBotPath } from '../../shared/shared-bots';
import { parseTeamSkillLinkPath } from '../../shared/team-skills';
import { parseWebsiteSharePath } from '../../shared/website-shares';
import { AccountContext } from './AccountContext';
import { parseAppAuthorizationPath } from './appOAuth';
import { AppBrandMark } from './components/AppBrandMark';
import type { GroupAccess } from './groupCollaboration';
import { AccountPage } from './platform/AccountPages';
import { AccountShell } from './platform/account/AccountShell';
import { WorkspaceChooser } from './platform/AccountAccess';
import {
  ConversationRouteContext,
  isConversationRoute,
  sharedConversationRoute,
} from './platform/conversationRoutes';
import { accountEntryPath, platformApi } from './platform/platformApi';

const TeamPage = lazy(() =>
  import('./platform/TeamPage').then(({ TeamPage }) => ({ default: TeamPage })),
);
const InvitationPage = lazy(() =>
  import('./platform/account/InvitationPage').then(({ InvitationPage }) => ({
    default: InvitationPage,
  })),
);
const GroupInvitationPage = lazy(() => import('./platform/account/GroupInvitationPage'));
const sharedGroupPage = conversationPage(() => import('./platform/SharedGroupPage'));
const workspaceChatPage = conversationPage(() => import('./App'));
const SharedGroupPage = sharedGroupPage.Page;
const ChatApp = workspaceChatPage.Page;
const BotTemplatePage = lazy(() =>
  import('./platform/BotTemplatePage').then((module) => ({ default: module.BotTemplatePage })),
);
const SharedBotPage = lazy(() =>
  import('./platform/SharedBotPage').then((module) => ({ default: module.SharedBotPage })),
);
const WorkspaceAdmin = lazy(() => import('./admin/AdminApp'));
const SharedWebsitePage = lazy(() => import('./platform/SharedWebsitePage'));
const TeamSkillLinkPage = lazy(() => import('./platform/TeamSkillLinkPage'));
const AppAuthorize = lazy(() =>
  import('./platform/AppAuthorizePage').then((module) => ({ default: module.AppAuthorizePage })),
);
const AccountSettings = lazy(() =>
  import('./platform/AccountSettingsPage').then((module) => ({
    default: module.AccountSettingsPage,
  })),
);

function conversationPage<Props extends object>(
  importPage: () => Promise<{ default: ComponentType<Props> }>,
) {
  let resolved: ComponentType<Props> | undefined;
  let pending: ReturnType<typeof importPage> | undefined;
  const load = () =>
    (pending ??= importPage().then((module) => {
      resolved = module.default;
      return module;
    }));
  const Lazy = lazy(load);
  function Page(props: Props) {
    const [View] = useState<ComponentType<Props>>(() => resolved ?? Lazy);
    return <View {...props} />;
  }
  return { Page, load, ready: () => !!resolved };
}

export default function PlatformRoot() {
  const [location, setLocation] = useState(() => window.location.href);
  const path = new URL(location).pathname;
  const [anonymous, setAnonymous] = useState<AccountSession>();
  const navigation = useRef(0);
  useEffect(() => {
    const pop = () => {
      navigation.current++;
      setLocation(window.location.href);
    };
    window.addEventListener('popstate', pop);
    return () => {
      navigation.current++;
      window.removeEventListener('popstate', pop);
    };
  }, []);
  const navigateConversation = useCallback((href: string, replace = false) => {
    const source = window.location.href;
    const url = new URL(href, source);
    if (url.origin !== window.location.origin || !isConversationRoute(url.pathname)) return false;
    const ticket = ++navigation.current;
    const current = () => navigation.current === ticket && window.location.href === source;
    if (url.href === source) return true;
    const commit = () => {
      if (!current()) return;
      if (replace) window.history.replaceState(null, '', url.href);
      else window.history.pushState(null, '', url.href);
      setLocation(url.href);
    };
    // Keep the old route active until the next view is available, then update the URL before rendering it.
    const page = sharedConversationRoute(url.pathname) ? sharedGroupPage : workspaceChatPage;
    if (page.ready()) commit();
    else
      void page.load().then(commit, () => {
        if (!current()) return;
        // A new deployment can invalidate a cached chunk; let the browser fetch the new document.
        if (replace) window.location.replace(url.href);
        else window.location.assign(url.href);
      });
    return true;
  }, []);
  const openLogin = (session: AccountSession, next?: string) => {
    navigation.current++;
    window.history.replaceState(null, '', accountEntryPath('login', next));
    setAnonymous(session);
    setLocation(window.location.href);
  };
  if (path === '/team-skills' || path.startsWith('/team-skills/'))
    return (
      <Suspense
        fallback={
          <main className="loading-screen">
            <p>{uiText('common:loading')}</p>
          </main>
        }
      >
        <TeamSkillLinkPage
          link={parseTeamSkillLinkPath(window.location.href.slice(window.location.origin.length))}
        />
      </Suspense>
    );
  if (path.startsWith('/pages/')) return <SharedWebsitePage token={parseWebsiteSharePath(path)} />;
  if (path.startsWith('/shared-bots/'))
    return (
      <Suspense
        fallback={
          <main className="loading-screen">
            <p>{uiText('common:text_745d9c8b3596')}</p>
          </main>
        }
      >
        <SharedBotPage shareId={parseSharedBotPath(path)} />
      </Suspense>
    );
  const template = parseBotTemplatePath(path);
  if (template || path.startsWith('/templates/'))
    return (
      <Suspense
        fallback={
          <main className="loading-screen">
            <p>{uiText('common:text_fc9786e96c35')}</p>
          </main>
        }
      >
        <BotTemplatePage token={template} />
      </Suspense>
    );
  const authorization = parseAppAuthorizationPath(path);
  if (authorization)
    return (
      <Suspense
        fallback={
          <main className="loading-screen">
            <p>{uiText('common:text_45cde065fddd')}</p>
          </main>
        }
      >
        <AppAuthorize {...authorization} />
      </Suspense>
    );
  if (path === '/account')
    return (
      <Suspense
        fallback={
          <main className="loading-screen">
            <p>{uiText('common:text_1e55666a9920')}</p>
          </main>
        }
      >
        <AccountSettings />
      </Suspense>
    );
  const invite = /^\/invite\/([\w-]+)\/?$/.exec(path);
  if (invite) return <InvitationPage token={invite[1]} />;
  const groupInvite = /^\/join\/([A-Za-z0-9_-]{20,256})\/?$/.exec(path);
  if (groupInvite) return <GroupInvitationPage token={groupInvite[1]} />;
  if (path === '/login' || path === '/register')
    return (
      <AccountPage
        initialSession={anonymous}
        mode={path === '/register' ? 'register' : 'login'}
        next={new URLSearchParams(window.location.search).get('next') || undefined}
      />
    );
  const workspace = /^\/w\/([a-f0-9-]{36})(?:\/(manage|members))?\/?$/.exec(path);
  return (
    <ConversationRouteContext.Provider value={navigateConversation}>
      <AccountWorkspace
        group={sharedConversationRoute(path)}
        workspaceId={workspace?.[1]}
        panel={workspace?.[2]}
        openLogin={openLogin}
      />
    </ConversationRouteContext.Provider>
  );
}
function AccountWorkspace({
  group,
  workspaceId,
  panel,
  openLogin,
}: {
  group?: GroupAccess;
  workspaceId?: string;
  panel?: string;
  openLogin: (session: AccountSession, next?: string) => void;
}) {
  const [session, setSession] = useState<AccountSession | null>(null),
    [error, setError] = useState('');
  const folderScope = personalFolderScope(session);
  const folderOwner = folderScope?.expectedUser,
    folderWorkspace = folderScope?.workspaceId;
  const inChat = !panel && (!!group || !!workspaceId);
  useEffect(() => {
    if (inChat && folderOwner && folderWorkspace) {
      void deviceFolder()
        ?.resume({ expectedUser: folderOwner, workspaceId: folderWorkspace })
        .catch(() => {});
    }
  }, [inChat, folderOwner, folderWorkspace]);
  const request = useRef(0);
  const lastWorkspace = useRef<{ id: string; userId?: string }>(undefined);
  const returnPath = () => {
    const { pathname, search } = window.location;
    return pathname !== '/' ? pathname + search : undefined;
  };
  const refresh = async () => {
    const current = ++request.current;
    try {
      const value = await platformApi<AccountSession>('/account/session');
      if (request.current !== current) return;
      setSession(value);
      setError('');
      if (!value.authenticated) openLogin(value, returnPath());
    } catch (cause) {
      if (request.current === current) setError((cause as Error).message);
    }
  };
  useEffect(() => {
    void refresh();
    const expired = () => {
      request.current++;
      openLogin({ authenticated: false, workspaces: [] }, returnPath());
    };
    const revalidate = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('openbot:account-expired', expired);
    window.addEventListener('focus', revalidate);
    window.addEventListener('openbot:revalidate', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    const heartbeat = setInterval(revalidate, 30000);
    return () => {
      request.current++;
      clearInterval(heartbeat);
      window.removeEventListener('openbot:account-expired', expired);
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('openbot:revalidate', revalidate);
      document.removeEventListener('visibilitychange', revalidate);
    };
  }, []);
  if (!session?.authenticated)
    return (
      <main className="loading-screen">
        <AppBrandMark size={64} />
        <p>{error || uiText('common:text_cad787054ece')}</p>
        {error && (
          <button className="secondary-button" onClick={() => void refresh()}>
            {uiText('common:text_b8784c8dd563')}
          </button>
        )}
      </main>
    );
  const routeWorkspace = session.workspaces.find(
    (w) => w.id === workspaceId && w.status === 'active',
  );
  if (routeWorkspace && !panel)
    lastWorkspace.current = { id: routeWorkspace.id, userId: session.user?.id };
  const navigationWorkspace = group
    ? (session.workspaces.find(
        (w) =>
          w.id === lastWorkspace.current?.id &&
          w.status === 'active' &&
          lastWorkspace.current.userId === session.user?.id,
      ) ?? session.workspaces.find((w) => w.kind === 'personal' && w.status === 'active'))
    : routeWorkspace;
  if (group && session.user && !navigationWorkspace)
    return (
      <SharedGroupPage
        key={session.user.id}
        group={group}
        session={session}
        userId={session.user.id}
      />
    );
  const workspace = navigationWorkspace;
  if (!workspace)
    return (
      <AccountShell
        title={uiText('common:text_56ca721193c9')}
        subtitle={
          workspaceId ? uiText('common:text_814785d6e250') : uiText('common:text_dceb17aa477c')
        }
      >
        <WorkspaceChooser session={session} onSessionChange={setSession} />
      </AccountShell>
    );
  const content =
    panel === 'members' ? (
      <TeamPage workspaceId={workspace.id} session={session} />
    ) : panel === 'manage' ? (
      workspace.role === 'owner' ? (
        <WorkspaceAdmin />
      ) : (
        <main className="loading-screen">
          <p>{uiText('common:text_b728aaa20990')}</p>
          <a href={`/w/${workspace.id}`}>{uiText('common:text_5b8ac6b1b52e')}</a>
        </main>
      )
    ) : (
      <ChatApp group={group} routeSearch={window.location.search} />
    );
  return (
    <AccountContext.Provider
      value={{ session, workspace }}
      key={`${session.user?.id}:${workspace.id}`}
    >
      <Suspense
        fallback={
          <main className="loading-screen">
            <p>{uiText('common:text_63e931a7a59c')}</p>
          </main>
        }
      >
        {content}
      </Suspense>
    </AccountContext.Provider>
  );
}
