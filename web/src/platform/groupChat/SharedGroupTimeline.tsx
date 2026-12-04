import { PendingLunarLesson } from '../../components/PendingLunarLesson';
import { DeviceFolderReceipt } from '../../components/DeviceFolderReceipt';
import { Info, Phone, PhoneMissed, PhoneOff, Reply } from 'lucide-react';
import { Fragment, useEffect, useRef } from 'react';
import type { Message } from '../../../../shared/types';
import { activeAvatarMessageIds } from '../../avatarActivity';
import { chatTimeline, currentThreadRun } from '../../chatTimeline';
import { FileCardContent } from '../../components/FileCard';
import { ForwardDeliveryButton } from '../../components/ForwardDeliveryButton';
import { ChatMarkdown } from '../../components/ChatMarkdown';
import { QuotedMessage } from '../../components/MessageExtras';
import { VoiceMemoCard } from '../../components/VoiceMemoCard';
import { WebsiteProjectCard } from '../../components/WebsiteProjectCard';
import { calendarLabel, messageTime } from '../../dates';
import { priorDeliveryFiles } from '../../deliveryComparison';
import {
  groupApiPath,
  groupPath,
  type GroupAccess,
  type HumanVoiceCallHistory,
  type SharedGroup,
} from '../../groupCollaboration';
import { uiText } from '../../i18n';
import { chatMessageText } from '../../i18n/serviceText';
import { historicalAuthor, removedAuthor } from '../../messageAuthors';
import { messageVoiceMemo, messageVoiceRecording, voiceMemoTime } from '../../voiceMemo';
import { ChatMessageAvatar, ChatWorkingAvatar } from '../../workspace/ChatAvatar';
import { ChatMessageAuthorView } from '../../workspace/ChatMessageAuthorView';
import '../../components/MessageActions.css';
import '../../workspace/ChatMessages.css';
import './SharedGroupTimeline.css';

function CallHistoryRow({ call, userId }: { call: HumanVoiceCallHistory; userId: string }) {
  const outgoing = call.callerId === userId;
  const duration = call.answeredAt ? Date.parse(call.endedAt) - Date.parse(call.answeredAt) : NaN;
  const Icon =
    call.status === 'missed' ? PhoneMissed : call.status === 'declined' ? PhoneOff : Phone;
  const status =
    call.status === 'missed'
      ? uiText('workspace:personCallHistoryMissed')
      : call.status === 'declined'
        ? uiText('workspace:personCallHistoryDeclined')
        : Number.isFinite(duration) && duration >= 0
          ? voiceMemoTime(duration / 1000)
          : uiText('workspace:personCallHistoryEnded');
  return (
    <div className="system-message shared-group-call-history">
      <Icon size={13} aria-hidden="true" />
      <span>
        {uiText(
          outgoing ? 'workspace:personCallHistoryOutgoing' : 'workspace:personCallHistoryIncoming',
        )}
        {' · '}
        {status}
      </span>
      <time dateTime={call.createdAt}>{messageTime(call.createdAt)}</time>
    </div>
  );
}

export function SharedGroupTimeline({
  group,
  userId,
  snapshot,
  timelineId,
  voiceBlocked = false,
  onOpenWebsite,
  onForwarded,
  onReply,
}: {
  group: GroupAccess;
  userId: string;
  snapshot: SharedGroup;
  timelineId: string;
  voiceBlocked?: boolean;
  onOpenWebsite: (message: Message) => void;
  onForwarded: () => void;
  onReply?: (message: Message) => void;
}) {
  const { members, agents, messages, runningRequests } = snapshot;
  const voiceFiles = snapshot.voiceFiles ?? [];
  const pathname = window.location.pathname;
  const voiceIdentity = { ...group, userId, pathname };
  const voiceScope = `${userId}:${group.workspaceId}`;
  const voiceCurrent = () => window.location.pathname.replace(/\/$/, '') === groupPath(group);
  const actor = { userId, isOwner: snapshot.canManage };
  const working = !!runningRequests?.length;
  const calls = new Map((snapshot.voiceCalls ?? []).map((call) => [`call:${call.id}`, call]));
  const callRows: Message[] = Array.from(calls, ([id, call]) => ({
    id,
    conversationId: group.conversationId,
    role: 'system',
    content: '',
    createdAt: call.createdAt,
  }));
  const timeline = chatTimeline(
    callRows.length
      ? [...messages, ...callRows].sort(
          (first, second) => Date.parse(first.createdAt) - Date.parse(second.createdAt),
        )
      : messages,
    working,
  );
  const activeAvatars = activeAvatarMessageIds(messages, runningRequests);
  const run = currentThreadRun(runningRequests, group.conversationId);
  const activeMessage = messages.findLast(
    (message) => message.agentId && message.status === 'running' && activeAvatars.has(message.id),
  );
  const requester = messages.find((message) => message.id === run?.requester?.messageId);
  const workerId = activeMessage?.agentId || requester?.mentions?.agentIds[0];
  const download = (fileId: string) =>
    `/api${groupApiPath(group)}/files/${encodeURIComponent(fileId)}/download`;
  const field = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const messageDomId = (id: string) => `${timelineId}-${id}`;
  useEffect(() => {
    if (field.current && atEnd.current) field.current.scrollTop = field.current.scrollHeight;
  }, [messages, working]);
  return (
    <div
      className="messages-scroll shared-group-timeline"
      ref={field}
      onScroll={(event) => {
        const list = event.currentTarget;
        atEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
      }}
    >
      <div className="message-stack" data-people-chat="">
        {!timeline.rows.length && !working && (
          <p className="conversation-start">
            <span>{uiText('collaboration:noMessages')}</span>
          </p>
        )}
        {timeline.rows.map(
          ({ message, startsDay, groupedWithPrevious, groupedWithNext, streaming }) => {
            const date = startsDay && (
              <div className="message-date-divider">{calendarLabel(message.createdAt)}</div>
            );
            const call = calls.get(message.id);
            if (call)
              return (
                <Fragment key={message.id}>
                  {date}
                  <CallHistoryRow call={call} userId={userId} />
                </Fragment>
              );
            const text = chatMessageText(message);
            if (message.role === 'system')
              return (
                <Fragment key={message.id}>
                  {date}
                  <div className="system-message" id={messageDomId(message.id)} tabIndex={-1}>
                    <Info size={12} aria-hidden="true" />
                    <span>{text}</span>
                  </div>
                </Fragment>
              );
            const isBot = message.role === 'assistant';
            const author = historicalAuthor(message);
            const memberBot = isBot
              ? agents.find((item) => item.id === message.agentId)
              : undefined;
            const bot = isBot
              ? memberBot ||
                (author && { ...author, avatarImageId: null }) ||
                (message.agentId ? removedAuthor(message.agentId) : undefined)
              : undefined;
            const person = isBot
              ? undefined
              : members.find((item) => item.userId === message.userId);
            const name = isBot
              ? bot?.name || 'Bot'
              : person?.name || author?.name || uiText('collaboration:person');
            const mine = !isBot && message.userId === userId;
            const showAuthor =
              !snapshot.conversation.isHumanDirect && !mine && !groupedWithPrevious;
            const fileId =
              typeof message.metadata?.fileId === 'string' ? message.metadata.fileId : undefined;
            const filename = String(message.metadata?.name || message.content || '');
            const memo =
              messageVoiceMemo(message, voiceFiles) ?? messageVoiceRecording(message, voiceFiles);
            const mentioned = !mine && message.mentionedUserIds?.includes(userId);
            const quote = message.replyTo;
            const showTime = !groupedWithNext && !streaming;
            const canReply = onReply && message.status !== 'running';
            return (
              <Fragment key={message.id}>
                {date}
                <article
                  id={messageDomId(message.id)}
                  aria-label={name}
                  tabIndex={-1}
                  className={`shared-group-message message-row ${mine ? 'mine outgoing' : 'incoming'}${groupedWithNext ? ' message-row-linked' : ''}`}
                >
                  {!mine && (
                    <ChatMessageAvatar
                      group={group}
                      message={message}
                      agent={bot}
                      actor={actor}
                      streaming={streaming}
                      active={working && activeAvatars.has(message.id)}
                      grouped={groupedWithPrevious && message !== activeMessage}
                      teammate={isBot ? undefined : name}
                      avatarVersion={person?.avatarVersion}
                    />
                  )}
                  <div className="message-content">
                    {showAuthor &&
                      (isBot ? (
                        <ChatMessageAuthorView
                          name={name}
                          color={bot?.color}
                          showBot={!!memberBot || !message.agentId}
                          ownerName={
                            memberBot?.ownership?.source === 'recorded'
                              ? memberBot.ownership.name
                              : undefined
                          }
                          removed={!!message.agentId && !memberBot && !!author}
                        />
                      ) : (
                        <div className="message-author">{name}</div>
                      ))}
                    {mentioned && (
                      <span className="shared-group-mention-mark">
                        {uiText('collaboration:mentionedYou')}
                      </span>
                    )}
                    {quote && (
                      <QuotedMessage
                        quote={quote}
                        onJump={() => {
                          const original = document.getElementById(messageDomId(quote.id));
                          original?.scrollIntoView({ block: 'nearest' });
                          original?.focus({ preventScroll: true });
                        }}
                      />
                    )}
                    {memo ? (
                      <VoiceMemoCard
                        memo={memo}
                        scope={voiceScope}
                        identity={voiceIdentity}
                        current={voiceCurrent}
                        blocked={voiceBlocked}
                      />
                    ) : message.kind === 'website_project' ? (
                      <WebsiteProjectCard message={message} onOpen={onOpenWebsite} />
                    ) : message.kind === 'file' && fileId ? (
                      <>
                        {!!message.metadata?.sharedDelivery && (
                          <p className="field-help shared-group-file-origin">
                            {uiText('collaboration:forwarded')}
                          </p>
                        )}
                        <FileCardContent
                          inlineMedia
                          mediaReview={
                            message.role === 'assistant' ? message.metadata?.mediaReview : undefined
                          }
                          mimeType={
                            typeof message.metadata?.mimeType === 'string'
                              ? message.metadata.mimeType
                              : undefined
                          }
                          name={filename}
                          size={Number(message.metadata?.size || 0)}
                          href={download(fileId)}
                          comparisons={priorDeliveryFiles(message, messages, download)}
                          identity={{
                            userId,
                            workspaceId: group.workspaceId,
                            pathname: window.location.pathname,
                          }}
                          actions={
                            <ForwardDeliveryButton
                              delivery={{ source: group, kind: 'file', id: fileId, name: filename }}
                              userId={userId}
                              iconOnly
                              onForwarded={onForwarded}
                            />
                          }
                        />
                      </>
                    ) : (
                      <div
                        className={`message-bubble${message.status === 'error' ? ' message-error' : ''}`}
                        aria-busy={message.status === 'running'}
                      >
                        <ChatMarkdown
                          text={
                            text || (message.status === 'running' ? uiText('common:loading') : ' ')
                          }
                        />
                        {streaming && <span className="typing-cursor" aria-hidden="true" />}
                      </div>
                    )}
                    <DeviceFolderReceipt message={message} members={members} />
                    {(showTime || canReply) && (
                      <div className={`message-footer${showTime ? '' : ' compact-message-footer'}`}>
                        {showTime && (
                          <div className="message-time">
                            <time dateTime={message.createdAt}>
                              {messageTime(message.createdAt)}
                            </time>
                          </div>
                        )}
                        {canReply && (
                          <button
                            type="button"
                            className="shared-group-reply-action"
                            aria-label={uiText('workspace:text_b83bb87b0452')}
                            title={uiText('workspace:text_b83bb87b0452')}
                            onClick={() => onReply(message)}
                          >
                            <Reply size={14} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              </Fragment>
            );
          },
        )}
      </div>
      {(timeline.showWorking || (working && run?.activity)) && (
        <ChatWorkingAvatar
          group={group}
          agent={agents.find((item) => item.id === workerId)}
          last={timeline.rows.findLast(({ message }) => activeAvatars.has(message.id))?.message}
          actor={actor}
          activity={run?.activity}
        />
      )}
      <PendingLunarLesson
        workspaceId={group.workspaceId}
        conversationId={group.conversationId}
        userId={userId}
        working={working}
        messages={messages}
      />
      <div className="scroll-padding" />
    </div>
  );
}
