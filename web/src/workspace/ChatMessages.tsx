import { PendingLunarLesson } from '../components/PendingLunarLesson';
import { displayAvatarColor } from '../../../shared/avatar-palette';
import { uiText } from '../i18n';
import { DeviceFolderReceipt } from '../components/DeviceFolderReceipt';
import { ChatMentionStatus } from '../components/ChatMentionStatus';
import { Check, Info, MessageSquare } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type { Message } from '../../../shared/types';
import type { GroupPerson } from '../groupCollaboration';
import { activeAvatarMessageIds } from '../avatarActivity';
import { ChatMessageAvatar, ChatWorkingAvatar } from './ChatAvatar';
import { MessageActions, type MessagePopup } from '../components/MessageActions';
import { MessageActivity } from '../components/MessageActivity';
import { DeliveryNotice, MessageReactions, QuotedMessage } from '../components/MessageExtras';
import { PrimaryBotIntroduction } from '../components/PrimaryBotEntry';
import { HiddenRosterEmpty } from '../components/SidebarRoster';
import type { OpenWebsiteProject } from '../websiteProjects';
import { calendarLabel, messageTime as time } from '../dates';
import { chatTimeline, currentThreadRun } from '../chatTimeline';
import { historicalAuthor, removedAuthor } from '../messageAuthors';
import type { WorkspaceModel } from './types';
import { ChatMessageBody, type MessageBodyActions } from './ChatMessageBody';
import { ChatMessageAuthorView } from './ChatMessageAuthorView';
import { WebResearchCard } from '../components/WebResearchCard';
import { VoiceCallCard } from '../components/VoiceCallControls';
import { useWebsiteUpdates } from '../components/WebsiteProjectCard';
import './ChatMessages.css';
type ChatMessagesProps = Pick<
  WorkspaceModel,
  | 'scrollRef'
  | 'nearBottom'
  | 'setUnreadBelow'
  | 'sidebar'
  | 'openRoster'
  | 'openPrimary'
  | 'messages'
  | 'lead'
  | 'clockNow'
  | 'highlightedMessage'
  | 'ownMessage'
  | 'userName'
  | 'appearance'
  | 'jumpToMessage'
  | 'copy'
  | 'beginReply'
  | 'reactionPicker'
  | 'setReactionPicker'
  | 'reactionPending'
  | 'reactToMessage'
  | 'working'
  | 'currentWorker'
> &
  MessageBodyActions & {
    starter: ReactNode;
    people?: GroupPerson[];
    openWebsiteProject?: OpenWebsiteProject;
    threadRoot?: Message;
    threadReplies?: ReadonlyMap<string, number>;
    openThread?: (message: Message) => void;
    timelineWorking?: boolean;
  };

export function ChatMessages(props: ChatMessagesProps) {
  const {
    scrollRef,
    nearBottom,
    setUnreadBelow,
    conversation,
    sidebar,
    openRoster,
    data,
    openPrimary,
    messages,
    lead,
    starter,
    people,
    clockNow,
    highlightedMessage,
    ownMessage,
    userName,
    appearance,
    jumpToMessage,
    canManage,
    navigationScope,
    currentUserId,
    copy,
    beginReply,
    reactionPicker,
    setReactionPicker,
    reactionPending,
    reactToMessage,
    sendScope,
    modal,
    working,
    timelineWorking = working,
    currentWorker,
    voice,
    openWebsiteProject,
    threadRoot,
    threadReplies,
    openThread,
  } = props;
  const scope = `${navigationScope}:${conversation?.id || ''}:${threadRoot?.id || ''}`;
  const timeline = useMemo(
    () => chatTimeline(messages, timelineWorking),
    [messages, timelineWorking],
  );
  const membersById = useMemo(
    () => new Map(people?.map((person) => [person.userId, person])),
    [people],
  );
  const peopleChat =
    !!conversation?.isGroup && (people ? people.length > 1 : !!conversation.hasOtherPeople);
  const actor = { userId: currentUserId, isOwner: canManage };
  const run = currentThreadRun(data.runningRequests, conversation?.id, threadRoot?.id);
  const requester = run?.activity && messages.find((item) => item.id === run.requester?.messageId);
  const activeAvatars = activeAvatarMessageIds(messages, data.runningRequests);
  const agentsById = useMemo(
    () => new Map(data.agents.map((agent) => [agent.id, agent])),
    [data.agents],
  );
  const websiteUpdates = useWebsiteUpdates(data.messages, conversation?.id);
  const [more, setMore] = useState<{ id: string; scope: string } | null>(null);
  const ticket = sendScope.ticket();
  const surface = useRef({ scope, modal });
  surface.current = { scope, modal };
  const current = () =>
    surface.current.scope === scope && !surface.current.modal && sendScope.current(ticket);
  useEffect(() => {
    setMore((old) => (old?.scope !== scope || modal ? null : old));
    if (modal) setReactionPicker(null);
  }, [scope, modal, setReactionPicker]);
  function showPopup(id: string, popup: MessagePopup | null) {
    if (!current()) return;
    setMore((old) => (popup === 'more' ? { id, scope } : old?.id === id || popup ? null : old));
    setReactionPicker((old) => (popup === 'reactions' ? id : old === id || popup ? null : old));
  }
  function openContext(event: MouseEvent<HTMLElement>, id: string) {
    if (event.defaultPrevented || !current()) return;
    if (
      (event.target as Element).closest?.(
        'a,button,summary,input,textarea,select,[contenteditable]',
      ) ||
      window.getSelection()?.toString()
    )
      return;
    event.preventDefault();
    showPopup(id, 'more');
  }
  function actions(message: Message) {
    const interactive = message.role !== 'system' && message.kind !== 'activity';
    return (
      <MessageActions
        key={`${scope}:${message.id}`}
        message={message}
        currentUserId={currentUserId}
        current={current}
        voice={voice}
        popup={
          modal
            ? null
            : more?.scope === scope && more.id === message.id
              ? 'more'
              : reactionPicker === message.id
                ? 'reactions'
                : null
        }
        onPopup={(value) => showPopup(message.id, value)}
        busy={reactionPending.has(message.id)}
        onReact={
          interactive ? (emoji, active) => void reactToMessage(message, emoji, active) : undefined
        }
        onReply={interactive ? () => beginReply(message) : undefined}
        onThread={interactive && !threadRoot && openThread ? () => openThread(message) : undefined}
        onJump={
          message.replyTo && message.replyTo.id !== threadRoot?.id
            ? () => jumpToMessage(message.conversationId, message.replyTo?.id)
            : undefined
        }
        copy={copy}
      />
    );
  }
  return (
    <>
      <div
        className="messages-scroll"
        aria-label={threadRoot ? uiText('workspace:threadTitle') : undefined}
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current!;
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
          if (nearBottom.current) setUnreadBelow(false);
        }}
      >
        {conversation?.demo && !threadRoot && (
          <div className="conversation-start">
            <span>{uiText('workspace:text_883d20aab406')}</span>
          </div>
        )}
        <div className="message-stack" data-people-chat={peopleChat ? '' : undefined}>
          {!conversation && sidebar.total > 0 && sidebar.visible.length === 0 ? (
            <HiddenRosterEmpty onOpen={() => openRoster({ kind: 'hidden' })} />
          ) : !conversation && data.primaryBot?.available && !data.primaryBot.agentId ? (
            <PrimaryBotIntroduction onManage={openPrimary} />
          ) : timeline.rows.length === 0 && !timelineWorking ? (
            starter
          ) : (
            timeline.rows.map(
              ({
                message: m,
                webResearch,
                startsDay,
                groupedWithPrevious,
                groupedWithNext,
                streaming,
              }) => {
                const liveAgent = m.agentId ? agentsById.get(m.agentId) : undefined;
                const archivedAuthor = !liveAgent ? historicalAuthor(m) : undefined;
                const agent =
                  liveAgent || archivedAuthor || (m.agentId ? removedAuthor(m.agentId) : lead);
                const dateDivider = startsDay ? (
                  <div className="message-date-divider">{calendarLabel(m.createdAt, clockNow)}</div>
                ) : null;
                const teammate =
                  m.role === 'user' && !ownMessage(m)
                    ? (m.userId && membersById.get(m.userId)?.name) || userName(m)
                    : undefined;
                const active = timelineWorking && activeAvatars.has(m.id);
                const highlight = highlightedMessage === m.id ? 'message-highlighted' : '';
                const replyCount = !threadRoot ? threadReplies?.get(m.id) || 0 : 0;
                if (webResearch)
                  return (
                    <Fragment key={m.id}>
                      {dateDivider}
                      <article
                        id={`message-${m.id}`}
                        tabIndex={-1}
                        className={`message-row incoming activity-row ${highlight}`}
                      >
                        <div className="message-content">
                          <WebResearchCard key={scope} research={webResearch} />
                        </div>
                      </article>
                    </Fragment>
                  );
                if (m.kind === 'activity')
                  return (
                    <Fragment key={m.id}>
                      {dateDivider}
                      <article
                        id={`message-${m.id}`}
                        tabIndex={-1}
                        className={`message-row incoming activity-row ${highlight}`}
                        onContextMenu={(event) => openContext(event, m.id)}
                      >
                        <div className="message-content">
                          <MessageActivity
                            message={m}
                            agents={data.agents}
                            targetName={agent?.name}
                          />
                          <div className="message-footer compact-message-footer">{actions(m)}</div>
                        </div>
                      </article>
                    </Fragment>
                  );
                if (m.kind === 'voice_call')
                  return (
                    <Fragment key={m.id}>
                      {dateDivider}
                      <article
                        id={`message-${m.id}`}
                        tabIndex={-1}
                        className={`message-row incoming activity-row ${highlight}`}
                      >
                        <div className="message-content">
                          <VoiceCallCard
                            message={m}
                            messages={messages}
                            voice={voice}
                            current={current}
                            speaker={(turn) =>
                              turn.role === 'user'
                                ? userName(turn)
                                : agent?.name || uiText('workspace:voiceCallBot')
                            }
                          />
                        </div>
                      </article>
                    </Fragment>
                  );
                if (m.role === 'system')
                  return (
                    <Fragment key={m.id}>
                      {dateDivider}
                      <div
                        id={`message-${m.id}`}
                        tabIndex={-1}
                        className={`system-message ${highlight}`}
                        onContextMenu={(event) => openContext(event, m.id)}
                      >
                        <Info size={12} />
                        <span>{m.content}</span>
                        {actions(m)}
                      </div>
                    </Fragment>
                  );
                return (
                  <Fragment key={m.id}>
                    {dateDivider}
                    <article
                      id={`message-${m.id}`}
                      tabIndex={-1}
                      className={`message-row ${m.role === 'user' && ownMessage(m) ? 'outgoing' : 'incoming'} ${groupedWithNext ? 'message-row-linked' : ''} ${highlight}`}
                      onContextMenu={(event) => openContext(event, m.id)}
                    >
                      <ChatMessageAvatar
                        key={scope}
                        message={m}
                        agent={agent}
                        actor={actor}
                        streaming={streaming}
                        active={active}
                        grouped={
                          conversation?.isGroup
                            ? groupedWithPrevious && !(active && m.status === 'running')
                            : groupedWithNext
                        }
                        teammate={teammate}
                        avatarVersion={
                          m.userId ? membersById.get(m.userId)?.avatarVersion : undefined
                        }
                      />
                      <div
                        className="message-content"
                        data-bot-accent={
                          m.role === 'assistant' &&
                          conversation &&
                          !conversation.isGroup &&
                          conversation.agentIds.length === 1
                            ? appearance.accent
                            : undefined
                        }
                        style={
                          m.role === 'assistant' &&
                          conversation &&
                          !conversation.isGroup &&
                          conversation.agentIds.length === 1 &&
                          /^#[\da-f]{6}$/i.test(agent?.color || '')
                            ? ({
                                '--message-bot-color': displayAvatarColor(agent!.color),
                              } as CSSProperties)
                            : undefined
                        }
                      >
                        {!groupedWithPrevious && teammate && (
                          <div className="message-author">{teammate}</div>
                        )}
                        {!groupedWithPrevious &&
                          m.role === 'assistant' &&
                          conversation?.isGroup && (
                            <ChatMessageAuthorView
                              name={agent?.name}
                              color={agent?.color}
                              showBot={peopleChat && !!liveAgent}
                              ownerName={
                                liveAgent?.ownerUserId
                                  ? membersById.get(liveAgent.ownerUserId)?.name
                                  : undefined
                              }
                              removed={!!m.agentId && !!archivedAuthor}
                            />
                          )}
                        {m.role === 'assistant' &&
                          !!m.metadata?.primaryCheckIn &&
                          typeof m.metadata.primaryCheckIn === 'object' && (
                            <div className="primary-checkin-badge">
                              {uiText('workspace:text_8b384ad11885')}
                            </div>
                          )}
                        {m.replyTo && m.replyTo.id !== threadRoot?.id && (
                          <QuotedMessage
                            quote={m.replyTo}
                            onJump={() => jumpToMessage(m.conversationId, m.replyTo!.id)}
                          />
                        )}
                        <ChatMessageBody
                          message={m}
                          agentName={agent?.name}
                          liveAgent={liveAgent}
                          streaming={streaming}
                          current={current}
                          actions={props}
                          latestWebsiteUpdate={websiteUpdates.get(m.id)}
                          openWebsiteProject={openWebsiteProject}
                        />
                        <DeviceFolderReceipt message={m} members={people} />
                        <ChatMentionStatus message={m} agents={data.agents} />
                        {!m.mentions && m.delivery && m.delivery.state !== 'delivered' && (
                          <DeliveryNotice
                            delivery={m.delivery}
                            agentName={data.agents.find((a) => a.id === m.delivery?.agentId)?.name}
                          />
                        )}
                        <MessageReactions
                          currentUserId={currentUserId}
                          message={m}
                          busy={reactionPending.has(m.id)}
                          onReact={(emoji, active) => {
                            if (current()) void reactToMessage(m, emoji, active);
                          }}
                        />
                        {replyCount > 0 && openThread && (
                          <button
                            className="thread-reply-count"
                            type="button"
                            onClick={() => openThread(m)}
                          >
                            <MessageSquare size={14} aria-hidden="true" />
                            {replyCount === 1
                              ? uiText('workspace:threadOneReply')
                              : uiText('workspace:threadReplyCount', { count: replyCount })}
                          </button>
                        )}
                        <div
                          className={`message-footer ${m.kind !== 'question' && (groupedWithNext || streaming) ? 'compact-message-footer' : ''}`}
                        >
                          {!groupedWithNext && !streaming && (
                            <div className="message-time">
                              <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
                              {!m.mentions && m.delivery?.state === 'delivered' && (
                                <DeliveryNotice
                                  compact
                                  delivery={m.delivery}
                                  agentName={
                                    data.agents.find((a) => a.id === m.delivery?.agentId)?.name
                                  }
                                />
                              )}
                              {m.role === 'user' && !m.delivery && (
                                <Check
                                  size={12}
                                  aria-label={uiText('workspace:text_1bd91a7d0c53')}
                                />
                              )}
                            </div>
                          )}
                          {actions(m)}
                        </div>
                      </div>
                    </article>
                  </Fragment>
                );
              },
            )
          )}
        </div>
        {(timeline.showWorking || (timelineWorking && run?.activity)) && (
          <ChatWorkingAvatar
            agent={
              (requester && agentsById.get(requester.delivery?.agentId || '')) || currentWorker
            }
            last={timeline.rows.findLast((row) => activeAvatars.has(row.message.id))?.message}
            actor={actor}
            activity={run?.activity}
          />
        )}
        <PendingLunarLesson
          workspaceId={props.account?.workspace.id}
          conversationId={conversation?.id}
          userId={currentUserId}
          working={timelineWorking}
          messages={messages}
        />
        <div className="scroll-padding" />
      </div>
    </>
  );
}
