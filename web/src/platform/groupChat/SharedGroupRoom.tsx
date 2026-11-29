import { Loader2 } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Message } from '../../../../shared/types';
import { fileBase64 } from '../../api';
import { conversationAvatarActivity } from '../../avatarActivity';
import { GroupAvatar } from '../../components/Avatar';
import { ConversationDetailsPane, ConversationHeader } from '../../components/ConversationHeader';
import { ConversationTypeAvatar } from '../../components/ConversationTypeAvatar';
import { GroupPeopleDialog } from '../../components/GroupPeopleDialog';
import { useVoiceRecording } from '../../components/VoiceRecordingControls';
import { GroupMembersButton } from '../../components/CollaborationNavigation';
import {
  conversationKind,
  conversationKindLabel,
  groupApiPath,
  groupPath,
  type GroupAccess,
  type SharedGroup,
} from '../../groupCollaboration';
import { uiText } from '../../i18n';
import { websiteProjectFor, websiteProjectHistory } from '../../websiteProjects';
import { WorkspaceWebsite } from '../../workspace/WorkspaceWebsite';
import { platformApi, PlatformApiError } from '../platformApi';
import { SharedGroupComposer } from './SharedGroupComposer';
import { SharedGroupDetails } from './SharedGroupDetails';
import { SharedGroupTimeline } from './SharedGroupTimeline';
import { HumanVoiceCallStart, useHumanVoiceCallActive } from './HumanVoiceCall';
import '../SharedGroupPage.css';

export type RoomLayout = {
  address: string;
  updatedAt?: string;
  working: boolean;
  previewing: boolean;
  unavailable: boolean;
};

export function SharedGroupRoom({
  group,
  userId,
  onRoomLayout,
  onShowList,
  showDetails,
  setDetails,
}: {
  group: GroupAccess;
  userId: string;
  onRoomLayout: (layout: RoomLayout) => void;
  onShowList: () => void;
  showDetails: boolean;
  setDetails: (show: boolean) => void;
}) {
  const timelineId = useId();
  const [snapshot, setSnapshot] = useState<SharedGroup>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState(false);
  const [opened, setOpened] = useState<string>();
  const [reply, setReply] = useState<Message>();
  const loaders = useRef<{ read?: AbortController; write?: AbortController }>({});
  const receipt = useRef<{ fingerprint: string; clientId: string }>(undefined);
  const path = groupApiPath(group);
  const current = () => window.location.pathname.replace(/\/$/, '') === groupPath(group);

  async function refresh() {
    if (loaders.current.read || !current()) return;
    const controller = new AbortController();
    loaders.current.read = controller;
    try {
      const value = await platformApi<SharedGroup>(path + '/shared', 'GET', undefined, {
        expectedUser: userId,
        signal: controller.signal,
      });
      if (!controller.signal.aborted && current()) {
        setSnapshot(value);
        setError('');
      }
    } catch (cause) {
      if (controller.signal.aborted || !current()) return;
      if (cause instanceof PlatformApiError && [401, 403, 404].includes(cause.status)) {
        setSnapshot(undefined);
        setOpened(undefined);
        setPeople(false);
      }
      setError((cause as Error).message);
    } finally {
      if (loaders.current.read === controller) loaders.current.read = undefined;
    }
  }
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 2500);
    const focus = () => void refresh();
    window.addEventListener('focus', focus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', focus);
      loaders.current.read?.abort();
      loaders.current.write?.abort();
      loaders.current.read = undefined;
      loaders.current.write = undefined;
    };
  }, [path, userId]);

  async function post(endpoint: string, body: unknown) {
    if (loaders.current.write || !current()) return false;
    const controller = new AbortController();
    loaders.current.write = controller;
    setBusy(true);
    setNotice('');
    try {
      await platformApi(path + endpoint, 'POST', body, {
        expectedUser: userId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || !current()) return false;
      loaders.current.read?.abort();
      loaders.current.read = undefined;
      void refresh();
      return true;
    } catch (cause) {
      if (!controller.signal.aborted) setNotice((cause as Error).message);
      return false;
    } finally {
      if (loaders.current.write === controller) loaders.current.write = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const active = snapshot?.messages.find((message) => message.id === opened);
  const botWorking = !!snapshot?.runningRequests?.length;
  const botActivity =
    snapshot && botWorking
      ? conversationAvatarActivity(
          snapshot.messages,
          true,
          { userId, isOwner: snapshot.canManage },
          snapshot.runningRequests,
        )
      : undefined;
  const project = active && websiteProjectFor(active);
  const address = groupPath(group);
  const humanCallActive = useHumanVoiceCallActive();
  const voiceRecording = useVoiceRecording({
    identity: JSON.stringify([userId, address]),
    scope: `${userId}:${group.workspaceId}`,
    allowed: !!snapshot && !error && !people && !project && !busy && !humanCallActive,
    deliveryTarget: () => ({ current, upload: (recording) => post('/files', recording) }),
  });
  const updatedAt = snapshot?.conversation.updatedAt;
  const previewing = !!project;
  const unavailable = !snapshot && !!error;
  useLayoutEffect(() => {
    onRoomLayout({ address, updatedAt, working: botWorking, previewing, unavailable });
  }, [address, botWorking, onRoomLayout, previewing, unavailable, updatedAt]);
  const direct = snapshot?.conversation.isHumanDirect;
  const kind =
    snapshot &&
    conversationKind({
      ...snapshot.conversation,
      hasOtherPeople: snapshot.members.some((person) => person.userId !== userId),
    });
  const subtitle =
    snapshot &&
    (direct
      ? uiText('collaboration:directConversation')
      : uiText(
          snapshot.agents.length ? 'collaboration:membersCount' : 'collaboration:humansCount',
          {
            people: snapshot.members.length,
            bots: snapshot.agents.length,
          },
        ));
  const memberAction = snapshot && !direct ? () => setPeople(true) : undefined;
  function avatar(size: number, animate = false) {
    if (!snapshot || !kind) return;
    const coverBotActive =
      animate && (!botActivity?.agentId || botActivity.agentId === snapshot.agents[0]?.id);
    return (
      <span className="conversation-identity-avatar">
        {kind === 'human-group' || kind === 'direct' ? (
          <ConversationTypeAvatar
            kind={kind}
            title={snapshot.conversation.title}
            visualId={snapshot.conversation.id}
            avatarPeople={snapshot.members.map((member) => member.name)}
            avatarBot={snapshot.agents[0]}
            motion={coverBotActive ? botActivity?.motion : undefined}
            sustain={coverBotActive && botWorking}
          />
        ) : snapshot.agents.length ? (
          <GroupAvatar
            agents={snapshot.agents}
            size={size}
            motion={animate ? botActivity?.motion : undefined}
            activeAgentId={botActivity?.agentId}
            sustain={animate && botWorking}
          />
        ) : (
          <ConversationTypeAvatar
            kind={kind}
            title={snapshot.conversation.title}
            visualId={snapshot.conversation.id}
          />
        )}
      </span>
    );
  }
  function locate(id: string) {
    if (window.innerWidth <= 760) setDetails(false);
    requestAnimationFrame(() => {
      if (!current()) return;
      const message = document.getElementById(`${timelineId}-${id}`);
      message?.scrollIntoView({ block: 'nearest' });
      message?.focus({ preventScroll: true });
    });
  }
  const openWebsite = (entry: Message) => setOpened(entry.id);
  function discuss(message: Message) {
    setReply(message);
    setOpened(undefined);
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.shared-group-composer textarea')?.focus(),
    );
  }
  return (
    <>
      <section className="chat-panel shared-group-chat" aria-label={snapshot?.conversation.title}>
        <ConversationHeader
          title={snapshot?.conversation.title}
          avatar={avatar(36, true)}
          subtitle={
            botWorking
              ? uiText('collaboration:sidebarBotWorking')
              : kind === 'human-group'
                ? `${uiText(conversationKindLabel[kind])} · ${subtitle}`
                : subtitle
          }
          working={botWorking}
          expanded={showDetails && !project}
          onToggle={() => {
            if (project) setOpened(undefined);
            setDetails(!!project || !showDetails);
          }}
          onBack={onShowList}
          actions={
            direct && snapshot ? (
              <HumanVoiceCallStart
                {...group}
                peerName={snapshot.conversation.title}
                disabled={voiceRecording.pending}
              />
            ) : (
              memberAction && <GroupMembersButton onClick={memberAction} />
            )
          }
        />
        {error && (
          <p className="shared-group-error" role="alert">
            {error}{' '}
            <button type="button" className="secondary-button" onClick={() => void refresh()}>
              {uiText('collaboration:retry')}
            </button>
          </p>
        )}
        {!snapshot && !error && (
          <p className="shared-group-loading" role="status">
            <Loader2 size={17} className="spin" />
            {uiText('common:loading')}
          </p>
        )}
        {snapshot && (
          <>
            <SharedGroupTimeline
              group={group}
              userId={userId}
              snapshot={snapshot}
              timelineId={timelineId}
              voiceBlocked={voiceRecording.pending || humanCallActive || people || !!project}
              onOpenWebsite={openWebsite}
              onReply={discuss}
              onForwarded={() => {
                setNotice(uiText('collaboration:shared'));
                void refresh();
              }}
            />
            {notice && (
              <p className="shared-group-notice" role="status">
                {notice}
              </p>
            )}
            <SharedGroupComposer
              agents={snapshot.agents}
              members={snapshot.members}
              userId={userId}
              humanDirect={snapshot.conversation.isHumanDirect}
              reply={reply}
              onCancelReply={() => setReply(undefined)}
              busy={busy}
              voiceRecording={voiceRecording}
              upload={async (file) => {
                if (file.size > 10 * 1024 * 1024) {
                  setNotice(uiText('workspace:text_94bfe6b151ad'));
                  return;
                }
                try {
                  const content = await fileBase64(file);
                  await post('/files', { name: file.name, content, type: file.type });
                } catch (cause) {
                  if (current()) setNotice((cause as Error).message);
                }
              }}
              send={async (submission) => {
                const fingerprint = JSON.stringify(submission);
                if (receipt.current?.fingerprint !== fingerprint)
                  receipt.current = { fingerprint, clientId: crypto.randomUUID() };
                const sent = await post('/messages', {
                  ...submission,
                  clientId: receipt.current.clientId,
                });
                if (sent) receipt.current = undefined;
                return sent;
              }}
            />
          </>
        )}
      </section>
      {snapshot && active && project && (
        <WorkspaceWebsite
          key={project.id}
          project={project}
          versions={websiteProjectHistory(
            snapshot.messages,
            group.conversationId,
            project.projectKey,
          )}
          workspaceId={group.workspaceId}
          sourceConversationId={group.conversationId}
          userId={userId}
          guest
          current={current}
          onClose={() => setOpened(undefined)}
          onDiscuss={() => discuss(active)}
          onOpenVersion={(entry) => setOpened(entry.id)}
          onForwarded={() => {
            setNotice(uiText('collaboration:shared'));
            void refresh();
          }}
        />
      )}
      {showDetails &&
        !project &&
        (snapshot && subtitle ? (
          <SharedGroupDetails
            group={group}
            snapshot={snapshot}
            userId={userId}
            avatar={avatar(46)}
            subtitle={subtitle}
            onClose={() => setDetails(false)}
            onOpenPeople={memberAction}
            onLocate={locate}
            onOpenWebsite={openWebsite}
          />
        ) : (
          <ConversationDetailsPane onClose={() => setDetails(false)}>
            {null}
          </ConversationDetailsPane>
        ))}
      {people && snapshot && (
        <GroupPeopleDialog
          group={group}
          userId={userId}
          people={snapshot}
          agents={snapshot.agents}
          allowDirect={!snapshot.conversation.isHumanDirect}
          reload={() => void refresh()}
          onClose={() => setPeople(false)}
        />
      )}
    </>
  );
}
