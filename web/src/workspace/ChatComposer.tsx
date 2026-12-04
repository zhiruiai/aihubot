import { serviceText } from '../i18n/serviceText';
import { uiText } from '../i18n';
import { ArrowUp, FileText, Loader2, Plus, Square, X } from 'lucide-react';
import { isSharedBot } from '../../../shared/shared-bots';
import { composerContent, type ComposerState } from '../chatDrafts';
import { groupMentionsUnavailable, removeMention } from '../composerMentions';
import { ComposerInput, type ComposerInputProps } from './ComposerInput';
import {
  ComposerBotTargets,
  ComposerContexts,
  composerSkill,
  groupComposerDestination,
} from './ComposerContexts';
import { composerModelConfigured } from './composerModel';
import { ComposerModelNoticeView } from './ComposerModelNotice';
import { ChatJumpNotice } from './ChatJumpNotice';
import { DictationStatus } from '../components/DictationControls';
import { VoiceMemoSelection } from '../components/VoiceMemoRequest';
import { ComposerVoiceActionsView } from './ComposerVoiceActions';
import type { WorkspaceVoiceCall } from '../useVoiceCall';
import { ComposerReply } from '../components/MessageExtras';
import { ComposerDestination } from '../components/ComposerDestination';
import {
  ComposerEmoji,
  insertComposerEmoji,
  restoreComposerCaret,
} from '../components/ComposerEmoji';
import { IconButton } from '../components/UI';
import type { WorkspaceModel } from './types';
import type { WebsiteEditContext } from './WorkspaceWebsite';
import { WebsiteComposerContext } from './WebsiteComposerContext';
import { useWorkspaceVoiceRecording } from './useWorkspaceVoiceRecording';

export type ChatComposerProps = Pick<
  WorkspaceModel,
  | 'conversation'
  | 'account'
  | 'unreadBelow'
  | 'setHighlightedMessage'
  | 'scrollRef'
  | 'nearBottom'
  | 'setUnreadBelow'
  | 'modal'
  | 'sendScope'
  | 'data'
  | 'canManage'
  | 'openSettings'
  | 'lead'
  | 'sharedUnavailable'
  | 'replyTo'
  | 'jumpToMessage'
  | 'selected'
  | 'composerKey'
  | 'threadRootId'
  | 'timelineWorking'
  | 'updateComposer'
  | 'sendErrors'
  | 'sending'
  | 'dictation'
  | 'voice'
  | 'submitAttempt'
  | 'setSendErrors'
  | 'receipts'
  | 'refresh'
  | 'working'
  | 'deliveryMode'
  | 'attachments'
  | 'setAttachments'
  | 'currentComposer'
  | 'members'
  | 'send'
  | 'uploading'
  | 'fileRef'
  | 'draft'
  | 'toggleDictation'
  | 'canStop'
  | 'busy'
  | 'stopCurrentTask'
  | 'upload'
> &
  ComposerInputProps & {
    voiceCall?: WorkspaceVoiceCall;
    voiceCallPanel?: React.ReactNode;
    websiteEdit?: WebsiteEditContext;
  };

export function ChatComposer(props: ChatComposerProps) {
  const voiceRecording = useWorkspaceVoiceRecording(props);
  return <ChatComposerView {...props} voiceRecording={voiceRecording} />;
}

export function ChatComposerView(
  props: ChatComposerProps & { voiceRecording?: ReturnType<typeof useWorkspaceVoiceRecording> },
) {
  const {
    conversation,
    data,
    canManage,
    openSettings,
    lead,
    sharedUnavailable,
    replyTo,
    jumpToMessage,
    selected,
    composerKey = selected,
    threadRootId,
    updateComposer,
    sendErrors,
    sending,
    dictation,
    voice,
    submitAttempt,
    setSendErrors,
    receipts,
    refresh,
    working,
    timelineWorking = working,
    deliveryMode,
    attachments,
    setAttachments,
    currentComposer,
    members,
    send,
    uploading,
    fileRef,
    draft,
    toggleDictation,
    canStop,
    busy,
    stopCurrentTask,
    upload,
    voiceRecording,
  } = props;
  const appContext = currentComposer.appContext;
  const skillId = currentComposer.skillId;
  const { skill, skillUnavailable } = composerSkill(currentComposer, data.skills, members);
  const mentions = currentComposer.mentions;
  const websiteEdit = props.websiteEdit;
  const websitePrompt =
    websiteEdit && uiText('workspace:websiteComposerPrompt', { name: websiteEdit.title });
  const effectiveReply = replyTo ?? (websiteEdit?.fromPreview ? websiteEdit.message : undefined);
  const quoteId = effectiveReply?.id ?? threadRootId;
  const quote =
    props.sharedGroup && quoteId
      ? (data.messages?.find((message) => message.id === quoteId) ?? effectiveReply)
      : effectiveReply;
  const destinationId = `composer-destination-${composerKey}`;
  const destination = props.sharedGroup
    ? groupComposerDestination(currentComposer, members, props.people, quote)
    : undefined;
  const showDeliveryControls = !destination || destination.bots.length > 0;
  const modelConfigured = composerModelConfigured(
    { ...currentComposer, text: composerContent(currentComposer), replyTo: effectiveReply },
    members,
    conversation,
    data.settings.configured,
    {
      messages: data.messages,
      runningRequests: data.runningRequests,
      threadRootId,
      sharedGroup: props.sharedGroup,
    },
  );
  const voiceMemoRequested = currentComposer.requestVoiceMemo === true;
  const voiceMemoEligible =
    data.voiceMemo?.available === true &&
    modelConfigured === true &&
    props.account?.workspace.kind === 'personal' &&
    props.account.workspace.role === 'owner' &&
    !!conversation &&
    !conversation.demo &&
    !conversation.isGroup &&
    conversation.agentIds.length === 1 &&
    !!lead &&
    !isSharedBot(lead) &&
    !threadRootId &&
    !effectiveReply &&
    !currentComposer.agentId &&
    !appContext &&
    !mentions &&
    !props.voiceCall?.active;
  const requesterMessage = data.runningRequests?.find(
    (run) => run.conversationId === selected && run.threadRootId === threadRootId,
  )?.requester?.messageId;
  const separateTask =
    !!appContext ||
    !!skillId ||
    !!mentions ||
    (!!requesterMessage &&
      data.messages?.some(
        (message) =>
          message.id === requesterMessage &&
          (message.appContext || message.skillId || message.mentions),
      ));
  const appUnavailable =
    !!appContext &&
    (members.some((agent) => isSharedBot(agent)) ||
      !data.apps?.some(
        (app) =>
          app.id === appContext.connectionId &&
          app.revision === appContext.revision &&
          app.status === 'connected' &&
          app.toolCount > 0,
      ));
  const mentionsUnavailable = groupMentionsUnavailable(
    mentions,
    conversation?.isGroup === true,
    members,
  );
  const canSubmit =
    !appUnavailable &&
    !skillUnavailable &&
    !mentionsUnavailable &&
    (!voiceMemoRequested || voiceMemoEligible);
  const sendCurrent: ComposerInputProps['send'] = async (event) => {
    if (!canSubmit || voiceRecording?.pending) return event?.preventDefault();
    await send(event, websiteEdit?.fromPreview ? websiteEdit.message : undefined);
  };
  return (
    <>
      {conversation && (
        <div className="composer-area">
          <ChatJumpNotice {...props} />
          <ComposerModelNoticeView
            configured={modelConfigured}
            canManage={canManage}
            onConfigure={() => openSettings('models')}
          />
          {!conversation?.isGroup && isSharedBot(lead) && (
            <div className="shared-bot-banner" role="status">
              <strong>
                {uiText('workspace:text_fd4e0ab45e27')}
                {lead?.sharedBot?.ownerName || uiText('workspace:text_440712bdcd33')}
              </strong>
              <br />
              {sharedUnavailable
                ? serviceText(lead?.sharedBot?.reason) || uiText('workspace:text_7ed478b22f8c')
                : uiText('workspace:text_652067e42c7c')}
            </div>
          )}
          {websiteEdit ? (
            <WebsiteComposerContext target={websiteEdit} />
          ) : (
            replyTo && (
              <ComposerReply
                quote={replyTo}
                onJump={() => jumpToMessage(selected, replyTo.id)}
                onCancel={() =>
                  updateComposer(composerKey, (current) => ({ ...current, replyTo: undefined }))
                }
              />
            )
          )}
          {sendErrors[composerKey] && (
            <div className="send-error" role="status">
              <div>
                <strong>
                  {sendErrors[composerKey].uncertain
                    ? uiText('workspace:text_5715ca6da3c7')
                    : uiText('workspace:text_c1221250747a')}
                </strong>
                <span>{sendErrors[composerKey].message}</span>
                <small>{sendErrors[composerKey].attempt.content.slice(0, 100)}</small>
              </div>
              <button
                type="button"
                disabled={sending.has(selected) || dictation.busy || sharedUnavailable}
                onClick={() => void submitAttempt(sendErrors[composerKey].attempt)}
              >
                {uiText('workspace:text_fcff8ee2ea11')}
              </button>
              <button
                type="button"
                aria-label={uiText('workspace:text_9940f9452014')}
                onClick={() =>
                  setSendErrors((current) => {
                    const next = { ...current };
                    delete next[composerKey];
                    return next;
                  })
                }
              >
                <X size={14} />
              </button>
            </div>
          )}
          {!sendErrors[composerKey] &&
            !sending.has(selected) &&
            receipts.pending(selected, threadRootId) > 0 && (
              <div className="send-error" role="status">
                <div>
                  <strong>{uiText('workspace:text_d158d1543e4d')}</strong>
                  <span>{uiText('workspace:text_17ea97b6d838')}</span>
                  {!receipts.persistent && <small>{uiText('workspace:text_d005ea844b77')}</small>}
                </div>
                <button type="button" onClick={() => void refresh()}>
                  {uiText('workspace:text_97b345716642')}
                </button>
              </div>
            )}
          {showDeliveryControls && timelineWorking && !separateTask && !voiceMemoRequested && (
            <div className="composer-delivery-mode">
              <select
                aria-label={uiText('workspace:text_709fc1bb462c')}
                title={uiText(
                  deliveryMode === 'steer'
                    ? 'workspace:text_a34ace33848c'
                    : 'workspace:text_b9bfd2f532c7',
                )}
                value={deliveryMode}
                onChange={(event) =>
                  updateComposer(composerKey, (current) => ({
                    ...current,
                    mode: event.target.value as ComposerState['mode'],
                  }))
                }
              >
                <option value="steer">{uiText('workspace:text_594ccbc91ad4')}</option>
                <option value="followUp">{uiText('workspace:text_6197a82566df')}</option>
              </select>
            </div>
          )}
          <ComposerContexts
            app={appContext}
            appUnavailable={appUnavailable}
            selectedSkillId={skillId}
            skill={skill}
            skillUnavailable={skillUnavailable}
            onRemoveApp={() =>
              updateComposer(composerKey, (current) => ({ ...current, appContext: undefined }))
            }
            onRemoveSkill={() =>
              updateComposer(composerKey, (current) => ({ ...current, skillId: undefined }))
            }
          />
          {showDeliveryControls &&
            working &&
            (!timelineWorking || separateTask) &&
            canSubmit &&
            !voiceMemoRequested && (
              <div className="composer-delivery-mode" role="status">
                {uiText(
                  !timelineWorking || mentions
                    ? 'workspace:threadSeparateTask'
                    : 'workspace:composerAppQueued',
                )}
              </div>
            )}
          {attachments.length > 0 && (
            <div className="attachment-tray composer-attachments">
              {attachments.map((f) => (
                <span key={f.id}>
                  <FileText size={14} />
                  <span className="attachment-name" title={f.name}>
                    {f.name}
                  </span>
                  <button
                    aria-label={uiText('workspace:text_b33022909d64', { value0: f.name })}
                    onClick={() => setAttachments((a) => a.filter((x) => x.id !== f.id))}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <ComposerBotTargets
            draft={currentComposer}
            members={members}
            unavailable={mentionsUnavailable}
            onRemove={(id, name) =>
              updateComposer(composerKey, (draft) =>
                removeMention(draft, id, name, props.sharedGroup),
              )
            }
          />
          <DictationStatus
            state={dictation.state}
            onFinish={dictation.finish}
            onCancel={dictation.cancel}
            onDismiss={dictation.dismiss}
            onCheck={dictation.retryStatus}
          />
          {voiceRecording?.panel}
          {props.voiceCallPanel}
          {voiceMemoRequested && (
            <VoiceMemoSelection eligible={voiceMemoEligible} queued={working} />
          )}
          <form className="composer composer-with-voice" onSubmit={sendCurrent}>
            <ComposerInput
              key={composerKey}
              {...props}
              send={sendCurrent}
              destinationId={destination ? destinationId : undefined}
              websitePrompt={websitePrompt}
              toggleDictation={() => {
                if (props.voiceCall?.active || voiceRecording?.pending) return;
                voice.stopReading();
                toggleDictation();
              }}
            />
            <IconButton
              label={uiText('workspace:text_c8a47d001848')}
              className="composer-attach"
              disabled={uploading.has(selected)}
              onClick={() => fileRef.current?.click()}
            >
              <Plus size={21} aria-hidden="true" />
            </IconButton>
            <div className="composer-actions">
              <ComposerEmoji
                disabled={dictation.busy || voiceRecording?.pending}
                onInsert={(emoji) => {
                  if (props.compositionRef.current) return;
                  insertComposerEmoji(props.composerRef.current, emoji, (value, caret) => {
                    props.setDraft(value);
                    restoreComposerCaret(props.composerRef, value, caret);
                  });
                }}
              />
              <ComposerVoiceActionsView
                {...{ selected, dictation, voice, toggleDictation }}
                voiceCall={props.voiceCall}
                dictationDisabled={sending.has(selected) || uploading.has(selected)}
                recordingButton={voiceRecording?.startButton}
                recordingPending={voiceRecording?.pending}
                readKey={
                  threadRootId
                    ? undefined
                    : `${selected}:${currentComposer.agentId || conversation.agentIds[0] || ''}`
                }
                memo={
                  voiceMemoEligible || voiceMemoRequested
                    ? {
                        requested: voiceMemoRequested,
                        disabled: sending.has(selected),
                        toggle: () =>
                          updateComposer(composerKey, (current) => ({
                            ...current,
                            requestVoiceMemo: current.requestVoiceMemo ? undefined : true,
                          })),
                      }
                    : undefined
                }
              />
              {canStop && timelineWorking && (
                <IconButton
                  label={uiText('workspace:text_aa69b1079f62')}
                  className="stop-button"
                  disabled={busy}
                  onClick={() => {
                    voice.stop();
                    dictation.cancel();
                    void stopCurrentTask();
                  }}
                >
                  <Square size={13} fill="currentColor" />
                </IconButton>
              )}
              <button
                type="submit"
                aria-label={uiText('workspace:text_008814832cf7')}
                aria-describedby={destination ? destinationId : undefined}
                title={uiText('workspace:text_008814832cf7')}
                className="send-button"
                disabled={
                  sharedUnavailable ||
                  !canSubmit ||
                  sending.has(selected) ||
                  dictation.busy ||
                  voiceRecording?.pending ||
                  uploading.has(selected) ||
                  (!draft.trim() && !attachments.length)
                }
              >
                {sending.has(selected) || uploading.has(selected) ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <ArrowUp size={18} />
                )}
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => void upload(e.target.files)}
            />
          </form>
          {destination ? (
            <ComposerDestination id={destinationId} {...destination} />
          ) : (
            <p className="composer-footnote">{uiText('workspace:text_8d5d9a2365aa')}</p>
          )}
        </div>
      )}
    </>
  );
}
