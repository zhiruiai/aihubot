import { lazy, Suspense } from 'react';
import { ChatQuestionCard } from '../components/chatQuestions/ChatQuestionCard';
import { normalizeChatQuestionSelection, parseChatQuestion } from '../../../shared/chat-questions';
import { fixedWorkspaceApi } from '../fixedWorkspaceApi';
import { AppConnectionProposalCard } from '../components/AppConnectionProposalCard';
import { canReviewCustomApp } from '../appProposalEntry';
import { parseAppConnectionProposal } from '../../../shared/app-proposals';
import { parseBotTemplateCard } from '../botTemplates';
import { AppActionCard, parseAppAction } from '../components/AppActionCard';
import { BotTeamProposalCard, parseBotTeamProposal } from '../components/BotTeamProposalCard';
import { BotTemplateCard } from '../components/BotTemplateCard';
import { ComputerCard } from '../components/ChatComputerCard';
import { CreationDraftCard } from '../components/CreationDraftCard';
import { ForwardDeliveryButton } from '../components/ForwardDeliveryButton';
import { FileCard } from '../components/FileCard';
import { priorDeliveryFiles } from '../deliveryComparison';
import { ChatMarkdown } from '../components/ChatMarkdown';
import { SkillReadDetails } from '../components/SkillReadDetails';
import { MessageAppContext } from '../components/MessageExtras';
import { WebsiteProjectCard } from '../components/WebsiteProjectCard';
import { VoiceMemoCard } from '../components/VoiceMemoCard';
import { currentWorkspaceId, workspaceApiUrl } from '../workspace-scope';
import type { BotAgent, Message } from '../../../shared/types';
import { currentLanguage, uiText } from '../i18n';
import { chatMessageText } from '../i18n/serviceText';
import type { OpenWebsiteProject } from '../websiteProjects';
import { messageVoiceMemo, messageVoiceRecording } from '../voiceMemo';
import type { WorkspaceModel } from './types';

const SystemSkillCard = lazy(() => import('../components/SystemSkillCard'));

export type MessageBodyActions = Pick<
  WorkspaceModel,
  | 'account'
  | 'canManage'
  | 'conversation'
  | 'currentUserId'
  | 'data'
  | 'voice'
  | 'modal'
  | 'navigationScope'
  | 'openCreate'
  | 'openAppProposal'
  | 'openTemplates'
  | 'navigateTemplatePage'
  | 'acceptConfirmedTeam'
  | 'openConversation'
  | 'openApps'
  | 'openComputer'
  | 'sendScope'
  | 'sync'
  | 'refresh'
  | 'setToast'
>;

function submittedQuestionOptions(message: Message, messages: readonly Message[]) {
  const marker = message.metadata?.questionAnswer;
  if (
    message.role !== 'user' ||
    !message.replyTo ||
    !marker ||
    typeof marker !== 'object' ||
    !('questionId' in marker) ||
    marker.questionId !== message.replyTo.id ||
    !('optionIds' in marker)
  )
    return;
  const card = messages.find(
    (item) =>
      item.id === marker.questionId &&
      item.conversationId === message.conversationId &&
      item.threadRootId === message.threadRootId &&
      item.role === 'assistant' &&
      item.kind === 'question' &&
      item.status === 'done',
  );
  const question = parseChatQuestion(card?.metadata?.question);
  if (!question || question.requester.userId !== message.userId) return;
  const selected = normalizeChatQuestionSelection(question, marker.optionIds);
  if (
    !selected ||
    (question.status === 'answered' &&
      (question.answer.messageId !== message.id ||
        question.answer.optionIds.length !== selected.length ||
        selected.some((id, index) => id !== question.answer.optionIds[index])))
  )
    return;
  const labels = question.options
    .filter(({ id }) => selected.includes(id))
    .map(({ label }) => label);
  return new Intl.ListFormat(currentLanguage()).format(labels);
}

export function ChatMessageBody({
  message: m,
  agentName,
  liveAgent,
  streaming,
  current,
  actions,
  latestWebsiteUpdate,
  openWebsiteProject,
}: {
  message: Message;
  agentName?: string;
  liveAgent?: BotAgent;
  streaming: boolean;
  current: () => boolean;
  actions: MessageBodyActions;
  latestWebsiteUpdate?: Message;
  openWebsiteProject?: OpenWebsiteProject;
}) {
  const {
    account,
    canManage,
    conversation,
    currentUserId,
    data,
    navigationScope,
    openCreate,
    openAppProposal,
    openTemplates,
    navigateTemplatePage,
    acceptConfirmedTeam,
    openConversation,
    openApps,
    openComputer,
    sendScope,
    sync,
    refresh,
    setToast,
  } = actions;
  const fieldName = String(m.metadata?.name || m.content || uiText('workspace:text_554ca52e0660'));
  const forwardableFile = typeof m.metadata?.fileId === 'string' ? m.metadata.fileId : undefined;
  const forwardFile =
    forwardableFile &&
    currentUserId &&
    account?.workspace.id &&
    !account.session.user?.localOnly &&
    !conversation?.demo;
  const memo = messageVoiceMemo(m, data.files) ?? messageVoiceRecording(m, data.files);
  const submittedOptions = submittedQuestionOptions(m, data.messages);
  const question =
    m.kind === 'question' && m.role === 'assistant' && m.status === 'done' && m.agentId
      ? parseChatQuestion(m.metadata?.question)
      : undefined;
  return (
    <>
      {question ? (
        <ChatQuestionCard
          key={`${navigationScope}:${m.id}:${question.runId}`}
          message={m}
          question={question}
          userId={currentUserId}
          localTargetAvailable={
            conversation?.id === m.conversationId &&
            !conversation.demo &&
            !!liveAgent &&
            !liveAgent.sharedBot &&
            conversation.agentIds.includes(liveAgent.id)
          }
          current={current}
          request={fixedWorkspaceApi(sendScope)}
          onConfirmed={() => {
            sync.written();
            void refresh();
          }}
        />
      ) : m.kind === 'website_project' ? (
        <WebsiteProjectCard message={m} latest={latestWebsiteUpdate} onOpen={openWebsiteProject} />
      ) : m.kind === 'creation_preview' ? (
        <CreationDraftCard
          message={m}
          owner={canManage}
          current={current}
          onProfile={(profile) => openCreate(undefined, 'bot', profile)}
        />
      ) : m.kind === 'skill_proposal' || m.kind === 'skill_results' ? (
        <Suspense fallback={<p className="message-bubble">{m.content}</p>}>
          <SystemSkillCard
            key={`${navigationScope}:${m.id}`}
            message={m}
            role={liveAgent?.systemBot}
            bots={data.agents}
            skills={data.skills}
            owner={canManage}
            current={current}
            request={fixedWorkspaceApi(sendScope)}
            onChanged={() => {
              sync.written();
              void refresh();
            }}
          />
        </Suspense>
      ) : parseAppConnectionProposal(m) ? (
        <AppConnectionProposalCard
          message={m}
          owner={canManage}
          workspaceId={account?.workspace.id || currentWorkspaceId()}
          userId={currentUserId}
          localBotAvailable={!!liveAgent && !liveAgent.sharedBot}
          customScope={
            account?.workspace.kind === 'personal' &&
            !!m.agentId &&
            canReviewCustomApp(conversation, m.agentId)
          }
          apps={data.apps}
          current={current}
          onOpen={openAppProposal}
        />
      ) : m.role === 'assistant' && parseBotTemplateCard(m.metadata?.botTemplate) ? (
        <BotTemplateCard
          card={parseBotTemplateCard(m.metadata?.botTemplate)!}
          owner={canManage}
          onManage={(templateId) => openTemplates({ kind: 'manage', templateId })}
          onOpenPublic={navigateTemplatePage}
        />
      ) : m.role === 'assistant' && parseBotTeamProposal(m.metadata?.teamProposal) ? (
        <BotTeamProposalCard
          key={`${navigationScope}:${m.id}`}
          proposal={parseBotTeamProposal(m.metadata?.teamProposal)!}
          sourceName={agentName || uiText('workspace:text_0583e9855b7b')}
          sourceRemoved={!!m.agentId && !liveAgent}
          owner={canManage}
          scopeKey={navigationScope}
          workspaceId={account?.workspace.id || currentWorkspaceId()}
          userId={currentUserId}
          canOpenConversation={data.conversations.some(
            (item) =>
              item.id === parseBotTeamProposal(m.metadata?.teamProposal)?.result?.conversationId,
          )}
          onOpenPlan={openCreate}
          onOpenConversation={(confirmed) => {
            acceptConfirmedTeam(confirmed);
            openConversation(confirmed.conversation);
          }}
        />
      ) : m.kind === 'approval' && parseAppAction(m.metadata?.appAction) ? (
        <AppActionCard
          action={parseAppAction(m.metadata?.appAction)!}
          owner={canManage}
          workspaceId={account?.workspace.id || currentWorkspaceId()}
          userId={currentUserId}
          onChanged={async () => {
            sync.written();
            await refresh();
          }}
          onApps={openApps}
        />
      ) : m.kind === 'computer' ? (
        <ComputerCard
          message={m}
          owner={canManage}
          userId={currentUserId}
          demo={!!conversation?.demo && !m.metadata?.action}
          workspaceId={account?.workspace.id || currentWorkspaceId()}
          onChanged={async () => {
            sync.written();
            await refresh();
          }}
          onOpenCurrentComputer={() => openComputer(m.agentId || null)}
        />
      ) : memo ? (
        <VoiceMemoCard
          memo={memo}
          scope={navigationScope}
          identity={{
            userId: currentUserId,
            workspaceId: account?.workspace.id,
            pathname: window.location.pathname,
          }}
          current={current}
          blocked={!!actions.modal || actions.voice.blocked}
          speakingId={actions.voice.state.speakingId}
          stopReading={actions.voice.stopReading}
        />
      ) : m.kind === 'file' ? (
        <div className="message-bubble">
          {!!m.metadata?.sharedDelivery && (
            <p className="field-help">{uiText('collaboration:forwarded')}</p>
          )}
          {m.content !== fieldName && <ChatMarkdown text={m.content} />}
          <FileCard
            inlineMedia
            mediaReview={m.role === 'assistant' ? m.metadata?.mediaReview : undefined}
            mimeType={typeof m.metadata?.mimeType === 'string' ? m.metadata.mimeType : undefined}
            name={fieldName}
            size={Number(m.metadata?.size || 0)}
            comparisons={priorDeliveryFiles(m, data.messages, (id) =>
              workspaceApiUrl(`/api/files/${encodeURIComponent(id)}/download`),
            )}
            actions={
              forwardFile ? (
                <ForwardDeliveryButton
                  delivery={{
                    source: { workspaceId: account.workspace.id, conversationId: m.conversationId },
                    kind: 'file',
                    id: forwardableFile,
                    name: fieldName,
                  }}
                  userId={currentUserId}
                  iconOnly
                  onForwarded={() => {
                    if (!current()) return;
                    setToast(uiText('collaboration:shared'));
                    sync.written();
                    void refresh();
                  }}
                />
              ) : undefined
            }
            href={
              forwardableFile
                ? workspaceApiUrl(`/api/files/${encodeURIComponent(forwardableFile)}/download`)
                : undefined
            }
          />
        </div>
      ) : (
        <div
          className={`message-bubble ${m.status === 'error' ? 'message-error' : ''}`}
          aria-busy={streaming || undefined}
        >
          {submittedOptions ? (
            <p>{uiText('workspace:questionAnswerSelection', { options: submittedOptions })}</p>
          ) : (
            <ChatMarkdown text={chatMessageText(m) || ' '} />
          )}
          <MessageAppContext message={m} />
          {m.role === 'assistant' && m.status === 'done' && (
            <SkillReadDetails receipt={m.metadata?.skillReads} />
          )}
          {streaming && <span className="typing-cursor" aria-hidden="true" />}
        </div>
      )}
    </>
  );
}
