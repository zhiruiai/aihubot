import { useVoiceRecording } from '../components/VoiceRecordingControls';
import { useHumanVoiceCallActive } from '../platform/groupChat/HumanVoiceCall';
import type { ChatComposerProps } from './ChatComposer';

export function useWorkspaceVoiceRecording({
  account,
  selected,
  conversation,
  composerKey,
  modal,
  dictation,
  voice,
  voiceCall,
  sendScope,
  threadRootId,
  refresh,
}: ChatComposerProps) {
  const userId = account?.session?.user?.id;
  const workspaceId = account?.workspace.id;
  const humanCallActive = useHumanVoiceCallActive();
  const visible = !!userId && !!workspaceId && !!conversation && !conversation.demo;
  const recording = useVoiceRecording({
    identity: JSON.stringify([userId, workspaceId, composerKey ?? selected]),
    scope: `${userId || ''}:${workspaceId || ''}`,
    deliveryTarget: () => {
      const ticket = sendScope.ticket();
      const current = () => sendScope.current(ticket);
      return {
        current,
        upload: async (recording) => {
          await sendScope.request('/files', 'POST', {
            ...recording,
            conversationId: selected,
            ...(threadRootId ? { threadRootId } : {}),
          });
          if (current()) void refresh().catch(() => {});
        },
      };
    },
    allowed: visible && !modal && !dictation.busy && !voiceCall?.active && !humanCallActive,
    stopReading: voice.stopReading,
  });
  return visible ? recording : undefined;
}
