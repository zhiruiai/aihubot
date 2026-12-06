import { lazy, Suspense, useLayoutEffect, useState } from 'react';
import { GroupPeopleDialog } from '../components/GroupPeopleDialog';
import { useGroupPeople } from '../useGroupPeople';
import { Dialog } from '../components/UI';
import { LoadBoundary } from '../components/LoadBoundary';
import { uiText } from '../i18n';
import { ArrowLeft, Info, Loader2, X } from 'lucide-react';
import { ChatComposer } from './ChatComposer';
import { ChatHeader } from './ChatHeader';
import { ChatMessages } from './ChatMessages';
import { ChatStarter } from './ChatStarter';
import { BotFirstTasks } from './BotFirstTasks';
import { isSharedBot } from '../../../shared/shared-bots';
import { StudyLessonShelf } from './StudyLessonShelf';
import { lessonsForConversation, reflectionDraft, studyTutorId } from './studyLessons';
import { ConversationDetails } from './ConversationDetails';
import type { WorkspaceModel } from './types';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import { useWorkspaceWebsite } from './WorkspaceWebsite';
import { useRecruiterShortcut } from './useRecruiterShortcut';
import { useVoiceCall } from '../useVoiceCall';
import { ActiveVoiceCall } from '../components/VoiceCallControls';
import { WorkspacePeopleDialogs } from './WorkspacePeopleDialogs';
import { WorkspaceResourceDialogs } from './WorkspaceResourceDialogs';
import { WorkspaceSharingDialogs } from './WorkspaceSharingDialogs';
import { WorkspaceTaskDialogs } from './WorkspaceTaskDialogs';
import { groupPath, type GroupAccess } from '../groupCollaboration';
import { SharedGroupRoom, type RoomLayout } from '../platform/groupChat/SharedGroupRoom';
import { useHumanVoiceCallActive } from '../platform/groupChat/HumanVoiceCall';
import { useFirstWorkspaceSetup } from './useFirstWorkspaceSetup';

const WorkspacePrimaryBotDialog = lazy(() => import('./WorkspacePrimaryBotDialog'));

export function WorkspaceLayout({
  sharedGroup,
  ...model
}: WorkspaceModel & { sharedGroup?: GroupAccess }) {
  const [localPreview, setLocalPreview] = useState(false);
  const [roomLayout, setRoomLayout] = useState<RoomLayout>();
  const [sharedList, setSharedList] = useState(false);
  const address = sharedGroup && groupPath(sharedGroup);
  const room = roomLayout?.address === address ? roomLayout : undefined;
  const guest = sharedGroup && model.currentUserId;
  const [primaryRoom, setPrimaryRoom] = useState<string>();
  const openingFromRoom = !!guest && !!address && primaryRoom === address;
  const closePrimary = () => {
    if (openingFromRoom) setPrimaryRoom(undefined);
    else model.setModal(null);
  };
  useLayoutEffect(() => setPrimaryRoom(undefined), [address, model.navigationScope]);
  useLayoutEffect(() => {
    setSharedList(false);
    if (address && model.mobileHome) model.setShowDetail(false);
  }, [address, model.mobileHome, model.setShowDetail]);
  const preview = guest ? room?.previewing : localPreview;
  const details = model.showDetail && (!guest || (!sharedList && !room?.unavailable));
  const mobileChat = guest ? !sharedList : model.mobileChat;
  const setup = useFirstWorkspaceSetup(model, !sharedGroup);
  const firstChat = !!setup.enteredChat && setup.enteredChat === model.selected;
  if (setup.screen) return setup.screen;
  return (
    <main
      className={`app-shell${guest ? ' shared-group-page' : ''}${mobileChat ? ' mobile-chat-open' : ''}${preview ? ' with-website' : details ? ' with-detail' : ''}`}
    >
      <WorkspaceSidebar
        {...model}
        compactInitially={firstChat}
        sharedGroup={sharedGroup}
        openPrimary={guest ? () => setPrimaryRoom(address) : model.openPrimary}
        sharedWorking={room?.working}
        sharedUpdatedAt={room?.updatedAt}
        sharedPreview={room?.preview}
        onOpenJoined={() => setSharedList(false)}
      />
      {sharedGroup && guest ? (
        <SharedGroupRoom
          key={address}
          group={sharedGroup}
          userId={guest}
          showDetails={details}
          setDetails={model.setShowDetail}
          onShowList={() => setSharedList(true)}
          onRoomLayout={setRoomLayout}
        />
      ) : (
        <WorkspaceContent {...model} onPreview={setLocalPreview} />
      )}
      {setup.modelSetup}
      {(openingFromRoom || (!guest && model.modal === 'primary')) && (
        <LoadBoundary onClose={closePrimary}>
          <Suspense
            fallback={
              <Dialog title={uiText('common:loading')} onClose={closePrimary}>
                <Loader2 className="spin" size={18} aria-hidden="true" />
              </Dialog>
            }
          >
            <WorkspacePrimaryBotDialog {...model} roomPath={address} onClose={closePrimary} />
          </Suspense>
        </LoadBoundary>
      )}
    </main>
  );
}

function WorkspaceContent(model: WorkspaceModel & { onPreview: (visible: boolean) => void }) {
  const [openPeople, setOpenPeople] = useState<string>();
  const groupId =
    model.conversation?.isGroup &&
    !model.conversation.demo &&
    !model.account?.session.user?.localOnly
      ? model.conversation.id
      : undefined;
  const workspaceId = model.account?.workspace.id;
  const userId = model.currentUserId;
  const group = useGroupPeople(workspaceId, groupId, userId);
  const peopleCount = group.people?.members.length;
  const sharedRoom =
    group.people?.shared ?? (!!model.conversation?.hasOtherPeople || (peopleCount ?? 0) > 1);
  const peopleKey =
    groupId && workspaceId && userId && JSON.stringify([workspaceId, groupId, userId]);
  const onOpenPeople = peopleKey ? () => setOpenPeople(peopleKey) : undefined;
  const website = useWorkspaceWebsite(model);
  const previewing = !!website.panel;
  useLayoutEffect(() => model.onPreview(previewing), [model.onPreview, previewing]);
  const call = useVoiceCall(model, useHumanVoiceCallActive());
  const recruiter = useRecruiterShortcut({
    model,
    blocked: call.active || (model.mobileHome && !model.mobileChat),
  });
  const {
    mobileChat,
    showDetail,
    selected,
    setToast,
    draggingFiles,
    enterFiles,
    leaveFiles,
    dropFiles,
    hasFiles,
    modal,
    uploadingRef,
    toast,
    threadRoot,
    closeThread,
  } = model;
  const lessons = threadRoot ? [] : lessonsForConversation(model.conversation, model.skills);
  const chatGroup =
    !threadRoot && model.conversation?.isGroup && !model.conversation.isHumanDirect
      ? model.conversation
      : undefined;
  const schoolGroup = chatGroup?.teamBrief?.starterTemplateId?.startsWith('school-grade-')
    ? chatGroup
    : undefined;
  const study = !!schoolGroup || lessons.length > 0;
  const starterBot =
    model.conversation &&
    !model.conversation.isGroup &&
    !model.conversation.isHumanDirect &&
    !threadRoot &&
    !isSharedBot(model.lead)
      ? model.lead
      : undefined;
  const canScheduleReview = !!schoolGroup && model.canManage && !sharedRoom;
  const ticket = model.sendScope.ticket();
  function writeReflection(prompt: string, words?: string, lesson = false) {
    if (!model.sendScope.current(ticket)) return;
    const field = model.composerRef.current;
    const tutorId = lesson
      ? studyTutorId(schoolGroup, model.skills)
      : sharedRoom
        ? schoolGroup?.teamBrief?.leadAgentId
        : undefined;
    const tutor = tutorId ? model.members.find((member) => member.id === tutorId) : undefined;
    model.updateComposer(model.composerKey, (previous) =>
      reflectionDraft(previous, prompt, words, tutor, sharedRoom),
    );
    if (field?.isConnected) field.focus();
  }
  function closeLoadingDialog() {
    if (model.routineChatPending) {
      if (!model.routineChatBusy) {
        model.setRoutineChatPending(undefined);
        model.setModal('routine');
      }
    } else if (model.sharedNavigation) model.setSharedNavigation(undefined);
    else if (model.templateNavigation) model.setTemplateNavigation(undefined);
    else model.setModal(null);
  }
  return (
    <>
      <section
        data-group-chat={
          (model.conversation?.isGroup && !model.conversation.isHumanDirect) || undefined
        }
        className={`chat-panel ${draggingFiles ? 'file-drag-active' : ''}`}
        aria-label={uiText('workspace:text_4b3510b8d86e')}
        onDragEnter={enterFiles}
        onDragLeave={leaveFiles}
        onDrop={dropFiles}
        onKeyDown={(event) => {
          if (
            !threadRoot ||
            modal ||
            event.defaultPrevented ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229 ||
            event.key !== 'Escape'
          )
            return;
          event.preventDefault();
          closeThread();
        }}
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect =
            modal || !selected || uploadingRef.current.has(selected) ? 'none' : 'copy';
        }}
      >
        <ChatHeader
          {...model}
          peopleCount={peopleCount}
          onOpenPeople={onOpenPeople}
          showDetail={!website.panel && showDetail}
          toggleDetails={
            website.panel
              ? () => {
                  website.dismiss();
                  model.toggleDetails(true);
                }
              : model.toggleDetails
          }
        />
        {(lessons.length > 0 || canScheduleReview) && (
          <StudyLessonShelf
            key={model.navigationScope + ':' + selected}
            lessons={lessons}
            onReview={
              canScheduleReview
                ? () => {
                    if (!model.sendScope.current(ticket) || model.busy || model.modal) return;
                    model.setRoutineToEdit(null);
                    model.setRoutineInitialAction('study-review');
                    model.setModal('routine');
                  }
                : undefined
            }
            reflect={(prompt, words) => writeReflection(prompt, words, true)}
          />
        )}
        {threadRoot && (
          <div className="reply-thread-bar">
            <button type="button" onClick={closeThread}>
              <ArrowLeft size={16} aria-hidden="true" />
              {uiText('workspace:threadBack')}
            </button>
            <h2>{uiText('workspace:threadTitle')}</h2>
          </div>
        )}
        <ChatMessages
          {...model}
          people={group.people?.members}
          starter={
            starterBot ? (
              <BotFirstTasks
                bot={starterBot}
                hasDraft={!!model.draft}
                choose={(prompt) => {
                  model.setDraft((draft) => draft || prompt);
                  model.composerRef.current?.focus();
                }}
                editIdentity={
                  model.canManage
                    ? () => {
                        model.setInspected(starterBot.id);
                        model.setModal('agent');
                      }
                    : undefined
                }
              />
            ) : (
              <ChatStarter
                lead={model.lead}
                group={chatGroup}
                members={model.members}
                study={study}
                includeParentPrompt={!!schoolGroup}
                choose={(prompt) => {
                  if (study) writeReflection(prompt);
                  else {
                    model.setDraft(prompt);
                    model.composerRef.current?.focus();
                  }
                }}
              />
            )
          }
          voice={
            call.active || (model.mobileHome && !mobileChat)
              ? { ...model.voice, blocked: true }
              : model.voice
          }
          openWebsiteProject={website.open}
        />
        <ChatComposer
          {...model}
          recruiter={recruiter}
          people={group.people?.members}
          sharedGroup={sharedRoom}
          websiteEdit={website.editContext}
          voiceCall={call}
          voiceCallPanel={
            <ActiveVoiceCall
              key={selected}
              call={call}
              agentName={model.lead?.name}
              voice={model.voice}
            />
          }
        />
      </section>
      {website.panel || (
        <ConversationDetails
          {...model}
          peopleCount={peopleCount}
          onOpenPeople={onOpenPeople}
          openWebsiteProject={website.open}
        />
      )}
      {peopleKey && openPeople === peopleKey && groupId && workspaceId && userId && (
        <GroupPeopleDialog
          key={peopleKey}
          group={{ workspaceId, conversationId: groupId }}
          userId={userId}
          agents={model.members}
          {...group}
          isDirect={model.conversation?.isHumanDirect}
          reload={() => {
            group.reload();
            void model.refresh();
          }}
          onClose={() => setOpenPeople(undefined)}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Info size={16} />
          {toast}
          <button aria-label={uiText('workspace:text_d301bc125833')} onClick={() => setToast('')}>
            <X size={14} />
          </button>
        </div>
      )}
      <LoadBoundary
        onClose={closeLoadingDialog}
        resetKey={
          modal ?? model.routineChatPending ?? model.sharedNavigation ?? model.templateNavigation
        }
      >
        <Suspense
          fallback={
            <Dialog title={uiText('common:loading')} onClose={closeLoadingDialog}>
              <Loader2 className="spin" size={18} aria-hidden="true" />
            </Dialog>
          }
        >
          <WorkspacePeopleDialogs {...model} />
          <WorkspaceResourceDialogs {...model} openWebsiteSearchResult={website.openSearchResult} />
          <WorkspaceSharingDialogs {...model} />
          <WorkspaceTaskDialogs {...model} />
        </Suspense>
      </LoadBoundary>
    </>
  );
}
