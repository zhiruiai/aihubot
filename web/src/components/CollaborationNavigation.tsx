import type { ConversationCover } from '../../../shared/types';
import { BookUser, Link2, Users } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { conversationTime, timestamp } from '../dates';
import {
  conversationKind,
  conversationKindLabel,
  groupInvitationPathFromLink,
  groupPath,
  type GroupAccess,
  type ConversationKind,
  type JoinedGroup,
} from '../groupCollaboration';
import { currentLanguage, uiText } from '../i18n';
import { personDisplayName } from '../personAvatarIdentity';
import { ConversationRouteLink } from '../platform/conversationRoutes';
import { platformApi, PlatformApiError, workspacePath } from '../platform/platformApi';
import { matchesConversationSidebarView } from '../sidebarRoster';
import { ContactDirectoryDialog } from './ContactDirectoryDialog';
import {
  ConversationSidebarEmpty,
  type ConversationSidebarView,
} from './ConversationSidebarFilters';
import { ConversationTypeAvatar } from './ConversationTypeAvatar';
import { ConversationSidebarShortcuts, type SidebarRailItem } from './SidebarRailMenu';
import { Dialog, IconButton } from './UI';
import './CollaborationNavigation.css';

export function CollaborationActions({
  userId,
  compact,
  railItems,
}: {
  userId: string;
  compact?: boolean;
  railItems?: readonly SidebarRailItem[];
}) {
  const [panel, setPanel] = useState<'contacts' | 'invite'>();
  const label = uiText('workspace:contactsTitle');
  const inviteLabel = uiText('collaboration:openInvite');
  const contactsIcon = <BookUser size={17} aria-hidden="true" />;
  return (
    <div className="sidebar-collaboration-actions">
      {compact ? (
        <IconButton
          label={label}
          className="sidebar-contacts-compact"
          onClick={() => setPanel('contacts')}
        >
          {contactsIcon}
        </IconButton>
      ) : (
        <>
          <button
            className="sidebar-shortcut"
            type="button"
            title={label}
            onClick={() => setPanel('contacts')}
          >
            {contactsIcon}
            <span>{label}</span>
          </button>
          <button
            className="sidebar-shortcut"
            type="button"
            title={inviteLabel}
            onClick={() => setPanel('invite')}
          >
            <Link2 size={17} aria-hidden="true" />
            <span>{inviteLabel}</span>
          </button>
        </>
      )}
      {railItems && (
        <ConversationSidebarShortcuts
          items={[
            { label, icon: BookUser, action: () => setPanel('contacts') },
            { label: inviteLabel, icon: Link2, action: () => setPanel('invite') },
            ...railItems,
          ]}
        />
      )}
      {panel === 'contacts' && (
        <ContactDirectoryDialog
          userId={userId}
          onJoin={() => setPanel('invite')}
          onClose={() => setPanel(undefined)}
        />
      )}
      {panel === 'invite' && <OpenGroupInviteDialog onClose={() => setPanel(undefined)} />}
    </div>
  );
}

export function GroupMembersButton({ onClick }: { onClick: () => void }) {
  const label = uiText('collaboration:members');
  return (
    <button
      className="icon-button group-members-button"
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Users size={18} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

type WorkspaceConversation = ConversationCover & {
  id: string;
  title: string;
  isGroup: boolean;
  hasOtherPeople?: boolean;
  updatedAt?: string;
};

export function useJoinedConversationRows(
  userId?: string,
  query = '',
  {
    workspaceId: localWorkspaceId,
    conversationIds,
    refreshKey,
  }: {
    workspaceId?: string;
    conversationIds?: ReadonlySet<string>;
    refreshKey?: string;
  } = {},
) {
  const result = useNavigationRows<JoinedGroup>(userId, '/group-memberships', 'groups', refreshKey);
  const normalized = query.trim().toLocaleLowerCase();
  return {
    ...result,
    rows: result.rows.filter(
      ({ workspaceId, conversationId, title }) =>
        (workspaceId !== localWorkspaceId || !conversationIds?.has(conversationId)) &&
        title.toLocaleLowerCase().includes(normalized),
    ),
  };
}

export function CollaborationConversationLink({
  group,
  selected,
  working,
  preview,
  onNavigate,
}: {
  group: JoinedGroup;
  selected?: boolean;
  working?: boolean;
  preview?: string;
  onNavigate?: () => void;
}) {
  return (
    <ConversationLink
      {...joinedLink(group)}
      selected={selected}
      working={working}
      preview={preview}
      onNavigate={onNavigate}
    />
  );
}

function joinedLink(group: JoinedGroup): ConversationLinkProps {
  return {
    href: groupPath(group),
    workspaceId: group.workspaceId,
    avatarMembers: group.avatarMembers,
    avatarMemberCount: group.avatarMemberCount,
    avatarPeople: group.avatarPeople,
    avatarBot: group.avatarBot,
    avatarBots: group.avatarBots,
    visualId: group.conversationId,
    title: group.title,
    time: group.updatedAt,
    kind: conversationKind({
      ...group,
      isGroup: true,
      hasOtherPeople: group.hasOtherPeople ?? true,
    }),
  };
}

export function CollaborationConversations({
  userId,
  query,
  selected,
  view,
  homeWorkspaceId,
  working,
  updatedAt,
  preview,
}: {
  userId: string;
  query: string;
  selected: GroupAccess;
  view: ConversationSidebarView;
  homeWorkspaceId?: string;
  working: boolean;
  updatedAt?: string;
  preview?: string;
}) {
  const currentPath = groupPath(selected);
  const groups = useJoinedConversationRows(view === 'bots' ? undefined : userId, query, {
    refreshKey: currentPath,
  });
  const home = useNavigationRows<WorkspaceConversation>(
    userId,
    homeWorkspaceId && `/workspaces/${encodeURIComponent(homeWorkspaceId)}/conversations`,
    'conversations',
  );
  const normalized = query.trim().toLocaleLowerCase();
  const joinedIds = new Set(
    groups.rows
      .filter((group) => group.workspaceId === homeWorkspaceId)
      .map((group) => group.conversationId),
  );
  const rows = groups.rows.map(joinedLink);
  if (homeWorkspaceId) {
    for (const conversation of home.rows) {
      if (
        !matchesConversationSidebarView(conversation, view) ||
        joinedIds.has(conversation.id) ||
        !conversation.title.toLocaleLowerCase().includes(normalized)
      )
        continue;
      const current =
        selected.workspaceId === homeWorkspaceId && selected.conversationId === conversation.id;
      rows.push({
        href: current
          ? currentPath
          : `${workspacePath(homeWorkspaceId)}?conversation=${encodeURIComponent(conversation.id)}`,
        visualId: conversation.id,
        workspaceId: homeWorkspaceId,
        avatarMembers: conversation.avatarMembers,
        avatarMemberCount: conversation.avatarMemberCount,
        avatarPeople: conversation.avatarPeople,
        avatarBot: conversation.avatarBot,
        avatarBots: conversation.avatarBots,
        title: conversation.title,
        time: conversation.updatedAt,
        kind: conversationKind(conversation),
      });
    }
  }
  const current = rows.find((row) => row.href === currentPath);
  if (current && updatedAt) current.time = updatedAt;
  rows.sort(
    (left, right) =>
      timestamp(right.time ?? '') - timestamp(left.time ?? '') ||
      left.href.localeCompare(right.href),
  );
  const failed = groups.failed || home.failed;
  return (
    <>
      {rows.map((row) => (
        <ConversationLink
          key={row.href}
          {...row}
          viewerId={userId}
          selected={row === current}
          working={row === current && working}
          preview={row === current ? preview : undefined}
        />
      ))}
      {failed && (
        <CollaborationNavigationError
          onRetry={() => {
            groups.retry();
            home.retry();
          }}
        />
      )}
      {!failed && !rows.length && groups.loaded && home.loaded && (
        <ConversationSidebarEmpty view={view} query={query} />
      )}
    </>
  );
}

export function CollaborationNavigationError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="collaboration-navigation-error">
      <p role="status">{uiText('collaboration:conversationLoadFailed')}</p>
      <button type="button" className="secondary-button" onClick={onRetry}>
        {uiText('collaboration:retry')}
      </button>
    </div>
  );
}

function useNavigationRows<T>(
  userId: string | undefined,
  path: string | undefined,
  column: string,
  refreshKey?: string,
) {
  const [list, setList] = useState<{ userId: string; path: string; rows?: T[]; failed: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path || !userId) return;
    let request: AbortController | undefined;
    const load = () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void platformApi<Record<string, T[]>>(path, 'GET', undefined, {
        expectedUser: userId,
        signal: controller.signal,
      })
        .then((result) => {
          if (!controller.signal.aborted)
            setList({ userId, path, rows: result[column] ?? [], failed: false });
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          const denied =
            cause instanceof PlatformApiError && [401, 403, 404].includes(cause.status);
          setList((previous) => ({
            userId,
            path,
            failed: true,
            rows:
              !denied && previous?.userId === userId && previous.path === path
                ? previous.rows
                : undefined,
          }));
        });
    };
    load();
    window.addEventListener('focus', load);
    return () => {
      request?.abort();
      window.removeEventListener('focus', load);
    };
  }, [attempt, column, path, refreshKey, userId]);
  const current =
    path && userId && list?.userId === userId && list.path === path ? list : undefined;
  return {
    rows: current?.rows ?? [],
    loaded: !path || !userId || !!current?.rows,
    failed: !!current?.failed,
    retry: () => setAttempt((value) => value + 1),
  };
}

type ConversationLinkProps = ConversationCover & {
  href: string;
  viewerId?: string;
  workspaceId: string;
  visualId: string;
  title: string;
  time?: string;
  kind: ConversationKind;
  selected?: boolean;
  working?: boolean;
  preview?: string;
  onNavigate?: () => void;
};

function ConversationLink({
  href,
  workspaceId,
  viewerId,
  avatarMembers,
  avatarMemberCount,
  visualId,
  avatarPeople,
  avatarBot,
  avatarBots,
  title,
  time,
  kind,
  selected,
  working,
  preview,
  onNavigate,
}: ConversationLinkProps) {
  const label = uiText(conversationKindLabel[kind]);
  const people = avatarMembers?.length ? avatarMembers.map((member) => member.name) : avatarPeople;
  const members =
    !preview && kind === 'human-group' && people?.length
      ? new Intl.ListFormat(currentLanguage(), { style: 'narrow' }).format(
          people.map(personDisplayName),
        )
      : '';
  return (
    <ConversationRouteLink
      className={`conversation-row collaboration-conversation${selected ? ' selected' : ''}`}
      href={href}
      title={`${title} · ${label}`}
      aria-label={`${title} · ${label}`}
      data-conversation-kind={kind}
      aria-current={selected ? 'page' : undefined}
      onNavigate={onNavigate}
    >
      <span className="conversation-avatar">
        <ConversationTypeAvatar
          avatarMemberCount={avatarMemberCount}
          kind={kind}
          title={title}
          visualId={visualId}
          avatarPeople={avatarPeople}
          avatarMembers={avatarMembers}
          workspaceId={workspaceId}
          viewerId={viewerId}
          avatarBot={avatarBot}
          avatarBots={avatarBots}
        />
      </span>
      <span className="conversation-copy">
        <span className="conversation-heading">
          <span>{title}</span>
          {time && <time dateTime={time}>{conversationTime(time)}</time>}
        </span>
        <span className="conversation-preview">
          {preview || members || label}
          {working && (
            <span className="collaboration-working">
              {' '}
              · {uiText('collaboration:sidebarBotWorking')}
            </span>
          )}
        </span>
      </span>
    </ConversationRouteLink>
  );
}

function OpenGroupInviteDialog({ onClose }: { onClose: () => void }) {
  const [link, setLink] = useState('');
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();
  return (
    <Dialog
      title={uiText('collaboration:openInvite')}
      className="group-people-dialog"
      onClose={onClose}
      portal
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          const path = groupInvitationPathFromLink(link, window.location.origin);
          if (path) window.location.assign(path);
          else setInvalid(true);
        }}
      >
        <label>
          {uiText('collaboration:inviteLink')}
          <input
            value={link}
            onChange={(event) => {
              setLink(event.target.value);
              setInvalid(false);
            }}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
          />
        </label>
        {invalid && (
          <p id={errorId} className="error-text" role="alert">
            {uiText('collaboration:inviteLinkInvalid')}
          </p>
        )}
        <div className="dialog-actions">
          <button type="submit" className="primary-button" disabled={!link.trim()}>
            {uiText('collaboration:previewInvite')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
