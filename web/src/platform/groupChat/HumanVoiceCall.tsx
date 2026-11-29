import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Volume2, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PersonInitial } from '../../components/PersonInitial';
import { IconButton } from '../../components/UI';
import { uiText } from '../../i18n';
import {
  humanVoiceCallSession,
  type CallNotice,
  type CallPhase,
  type CallTarget,
  type HumanCallView,
} from './humanVoiceCallSession';
import './HumanVoiceCall.css';

const phaseText = {
  starting: 'humanVoiceStarting',
  incoming: 'humanVoiceIncoming',
  ringing: 'humanVoiceRinging',
  accepting: 'humanVoiceAccepting',
  connecting: 'humanVoiceConnecting',
  active: 'humanVoiceActive',
  reconnecting: 'humanVoiceReconnecting',
  elsewhere: 'humanVoiceElsewhere',
  ending: 'humanVoiceEnding',
  notice: 'humanVoiceTitle',
} as const satisfies Record<CallPhase, string>;

const noticeText = {
  ended: 'humanVoiceEnded',
  declined: 'humanVoiceDeclined',
  missed: 'humanVoiceMissed',
  network: 'humanVoiceNetwork',
  unconfirmed: 'humanVoiceUnconfirmed',
  expired: 'humanVoiceExpired',
  busy: 'humanVoiceBusy',
  unsupported: 'humanVoiceUnsupported',
  microphone: 'humanVoiceMicrophone',
  permission: 'humanVoicePermission',
  failed: 'humanVoiceFailed',
} as const satisfies Record<CallNotice, string>;

type Controller = ReturnType<typeof humanVoiceCallSession>;
const capturePhases = new Set<CallPhase>([
  'starting',
  'ringing',
  'accepting',
  'connecting',
  'active',
  'reconnecting',
]);
const HumanVoiceCallContext = createContext<
  { start: Controller['start']; busy: boolean; capturing: boolean } | undefined
>(undefined);

export function HumanVoiceCallProvider({
  userId,
  enabled = true,
  children,
}: {
  userId?: string;
  enabled?: boolean;
  children: ReactNode;
}) {
  if (!userId || !enabled) return children;
  return (
    <SignedInCalls key={userId} userId={userId}>
      {children}
    </SignedInCalls>
  );
}

function SignedInCalls({ userId, children }: { userId: string; children: ReactNode }) {
  const service = useRef<Controller | undefined>(undefined);
  const [view, setView] = useState<HumanCallView>();
  useEffect(() => {
    const controller = humanVoiceCallSession(userId, setView);
    service.current = controller;
    return () => {
      service.current = undefined;
      controller.dispose();
    };
  }, [userId]);
  return (
    <HumanVoiceCallContext.Provider
      value={{
        busy: !!view && view.phase !== 'notice',
        capturing: !!view && capturePhases.has(view.phase),
        start: async (target) => service.current?.start(target),
      }}
    >
      {children}
      {view &&
        service.current &&
        createPortal(<CallPanel view={view} controller={service.current} />, document.body)}
    </HumanVoiceCallContext.Provider>
  );
}

export function useHumanVoiceCallActive() {
  return useContext(HumanVoiceCallContext)?.capturing ?? false;
}

export function HumanVoiceCallStart({ disabled, ...target }: CallTarget & { disabled?: boolean }) {
  const voice = useContext(HumanVoiceCallContext);
  if (!voice) return null;
  const label = uiText('collaboration:humanVoiceStart');
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      data-human-call-action="start"
      disabled={voice.busy || disabled}
      onClick={() => void voice.start(target)}
    >
      <Phone size={17} aria-hidden="true" />
    </button>
  );
}

function CallPanel({ view, controller }: { view: HumanCallView; controller: Controller }) {
  const player = useRef<HTMLAudioElement>(null);
  const [blockedAudio, setBlockedAudio] = useState(false);
  const stream = view.remote;
  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    let current = true;
    audio.srcObject = stream ?? null;
    setBlockedAudio(false);
    if (stream)
      void audio.play().catch(() => {
        if (current) setBlockedAudio(true);
      });
    return () => {
      current = false;
      audio.srcObject = null;
    };
  }, [stream]);
  const incoming = view.phase === 'incoming';
  const canDecline = incoming || view.phase === 'accepting';
  const active = view.phase === 'active';
  const notice = view.phase === 'notice';
  const feedback =
    view.notice === undefined ? undefined : uiText(`collaboration:${noticeText[view.notice]}`);
  const phase = uiText(`collaboration:${phaseText[view.phase]}`);
  const muteLabel = uiText(
    view.muted ? 'collaboration:humanVoiceUnmute' : 'collaboration:humanVoiceMute',
  );
  const endLabel = uiText(
    canDecline
      ? 'collaboration:humanVoiceDecline'
      : view.phase === 'starting' || view.phase === 'ringing'
        ? 'collaboration:humanVoiceCancel'
        : 'collaboration:humanVoiceHangup',
  );
  return (
    <section
      className="human-voice-call"
      aria-label={uiText('collaboration:humanVoiceTitle')}
      data-human-call-phase={view.phase}
      data-human-call-remote-audio={Boolean(stream)}
    >
      <audio ref={player} aria-hidden="true" autoPlay />
      <div className="human-voice-call-body">
        <PersonInitial name={view.name} />
        <div className="human-voice-call-copy" role={incoming ? 'alert' : 'status'}>
          <strong title={view.name}>{view.name}</strong>
          <span>{notice ? feedback : phase}</span>
        </div>
        {notice && (
          <IconButton label={uiText('collaboration:humanVoiceClose')} onClick={controller.dismiss}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        )}
        {active && (
          <button
            type="button"
            className="icon-button"
            aria-label={muteLabel}
            title={muteLabel}
            aria-pressed={!!view.muted}
            data-human-call-action="mute"
            onClick={controller.toggleMute}
          >
            {view.muted ? (
              <MicOff size={16} aria-hidden="true" />
            ) : (
              <Mic size={16} aria-hidden="true" />
            )}
          </button>
        )}
        {!notice && view.phase !== 'ending' && (
          <button
            className="human-voice-call-button human-voice-call-end"
            type="button"
            aria-label={endLabel}
            title={endLabel}
            data-human-call-action={canDecline ? 'decline' : 'hangup'}
            onClick={controller.hangUp}
          >
            <PhoneOff size={16} aria-hidden="true" />
          </button>
        )}
        {incoming && (
          <button
            className="human-voice-call-button human-voice-call-accept"
            type="button"
            aria-label={uiText('collaboration:humanVoiceAnswer')}
            title={uiText('collaboration:humanVoiceAnswer')}
            data-human-call-action="answer"
            onClick={() => void controller.accept()}
          >
            <PhoneIncoming size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {feedback && !notice && (
        <div className="human-voice-call-feedback" role="status">
          {feedback}
        </div>
      )}
      {blockedAudio && stream && (
        <button
          className="human-voice-call-play"
          type="button"
          onClick={() => {
            void player.current
              ?.play()
              .then(() => setBlockedAudio(false))
              .catch(() => {});
          }}
        >
          <Volume2 size={16} aria-hidden="true" />
          {uiText('collaboration:humanVoicePlayback')}
        </button>
      )}
    </section>
  );
}
