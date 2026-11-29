import { Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { uiText } from '../i18n';
import {
  loadVoiceMemo,
  type messageVoiceMemo,
  type messageVoiceRecording,
  type VoiceMemoIdentity,
  VOICE_WAVEFORM_BARS,
  voiceMemoTime,
  voiceWaveform,
} from '../voiceMemo';
import './VoiceMemo.css';

type Memo = NonNullable<ReturnType<typeof messageVoiceMemo>>;
type PlaybackPhase = 'idle' | 'loading' | 'playing' | 'paused' | 'ready' | 'error';
type PlaybackSource =
  | {
      loadAudio: (signal: AbortSignal, valid: () => boolean) => Promise<Blob>;
      previewAudio?: never;
    }
  | { previewAudio: Blob; loadAudio?: never };
const activeMemos = new Map<string, () => void>();
const unloadedWaveform = Array.from({ length: VOICE_WAVEFORM_BARS }, (_, index) => {
  const center = Math.sin((Math.PI * (index + 1)) / (VOICE_WAVEFORM_BARS + 1));
  return 0.14 + center * (0.27 + ((index * 19) % 11) * 0.041);
});

async function waveformFrom(blob: Blob) {
  return voiceWaveform(new Uint8Array(await blob.arrayBuffer()));
}
export function stopVoicePlayback(scope: string) {
  activeMemos.get(scope)?.();
}

export function VoiceMemoCard({
  memo,
  scope,
  identity,
  current,
  blocked,
  speakingId,
  stopReading = () => {},
}: {
  memo: Memo | NonNullable<ReturnType<typeof messageVoiceRecording>>;
  scope: string;
  identity: VoiceMemoIdentity;
  current: () => boolean;
  blocked: boolean;
  speakingId?: string;
  stopReading?: () => void;
}) {
  const { audio, durationMs } = memo;
  const transcript = 'transcript' in memo ? memo.transcript : undefined;
  const recording = transcript === undefined;
  const title = uiText(recording ? 'workspace:voiceRecordingTitle' : 'workspace:voiceMemoTitle');
  return (
    <section className="voice-memo-card" aria-label={title}>
      {audio && identity.userId && identity.workspaceId ? (
        <VoicePlayback
          key={JSON.stringify([scope, identity.pathname, audio.id, audio.sha256])}
          durationMs={durationMs}
          scope={scope}
          pathname={identity.pathname}
          current={current}
          blocked={blocked}
          speakingId={speakingId}
          stopReading={stopReading}
          recording={recording}
          loadAudio={(signal, valid) => loadVoiceMemo(audio, durationMs, identity, signal, valid)}
        />
      ) : (
        <p className="voice-memo-hint">{uiText('workspace:voiceMemoAudioUnavailable')}</p>
      )}
      {transcript !== undefined && (
        <details className="voice-memo-transcript">
          <summary>{uiText('workspace:voiceCallTranscript')}</summary>
          <p>{transcript}</p>
        </details>
      )}
    </section>
  );
}

export function VoicePlayback({
  loadAudio,
  durationMs,
  scope,
  pathname,
  current,
  blocked,
  speakingId,
  stopReading,
  recording,
  previewAudio,
}: {
  durationMs: number;
  scope: string;
  pathname: string;
  current: () => boolean;
  blocked: boolean;
  speakingId?: string;
  stopReading: () => void;
  recording?: boolean;
} & PlaybackSource) {
  const elementRef = useRef<HTMLAudioElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const objectUrl = useRef<string | undefined>(undefined);
  const latest = useRef({ current, blocked });
  latest.current = { current, blocked };
  const [phase, setPhase] = useState<PlaybackPhase>('idle');
  const [position, setPosition] = useState(0);
  const [waveform, setWaveform] = useState<number[]>();
  const owner = useRef<() => void>(undefined);
  const release = useCallback(
    (update = true) => {
      if (activeMemos.get(scope) === owner.current) activeMemos.delete(scope);
      request.current?.abort();
      request.current = undefined;
      if (objectUrl.current) {
        URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = undefined;
        const element = elementRef.current;
        element?.pause();
        element?.removeAttribute('src');
        element?.load();
      }
      if (update) {
        setPosition(0);
        setPhase('idle');
      }
    },
    [scope],
  );
  useEffect(() => {
    const stop = () => release();
    owner.current = stop;
    const onVisibility = () => {
      if (document.hidden) stop();
    };
    const events = [
      'pagehide',
      'openbot:account-expired',
      'openbot:unpaired',
      'openbot:revalidate',
    ];
    events.forEach((event) => window.addEventListener(event, stop));
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      events.forEach((event) => window.removeEventListener(event, stop));
      document.removeEventListener('visibilitychange', onVisibility);
      release(false);
      owner.current = undefined;
    };
  }, [release]);
  useEffect(() => {
    if (blocked || speakingId) release();
  }, [blocked, speakingId, release]);
  useEffect(() => {
    if (!previewAudio) return;
    let active = true;
    void waveformFrom(previewAudio)
      .then((levels) => {
        if (active) setWaveform(levels);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [previewAudio]);

  const allowed = () =>
    !!owner.current &&
    latest.current.current() &&
    !latest.current.blocked &&
    !document.hidden &&
    window.location.pathname === pathname;

  async function toggle() {
    const element = elementRef.current;
    if (!element || !allowed() || request.current || !owner.current) return;
    if (!element.paused) {
      element.pause();
      setPhase('paused');
      return;
    }
    stopReading();
    const previous = activeMemos.get(scope);
    if (previous && previous !== owner.current) previous();
    activeMemos.set(scope, owner.current);
    const controller = new AbortController();
    request.current = controller;
    setPhase('loading');
    const valid = () => request.current === controller && allowed();
    try {
      if (!objectUrl.current) {
        const blob = previewAudio ?? (await loadAudio(controller.signal, valid));
        if (!valid()) return;
        const url = URL.createObjectURL(blob);
        objectUrl.current = url;
        element.src = url;
        if (!previewAudio)
          void waveformFrom(blob)
            .then((levels) => {
              if (objectUrl.current === url && allowed()) setWaveform(levels);
            })
            .catch(() => {});
      }
      await element.play();
      if (valid()) setPhase('playing');
    } catch (error) {
      if (!valid()) return;
      if (objectUrl.current && error instanceof DOMException && error.name === 'NotAllowedError') {
        setPhase('ready');
      } else {
        release();
        setPhase('error');
      }
    } finally {
      if (request.current === controller) {
        if (!allowed()) release();
        else request.current = undefined;
      }
    }
  }

  const duration = durationMs / 1000;
  const label = uiText(
    recording
      ? phase === 'playing'
        ? 'workspace:voiceRecordingPause'
        : 'workspace:voiceRecordingPlay'
      : phase === 'playing'
        ? 'workspace:voiceMemoPause'
        : 'workspace:voiceMemoPlay',
  );
  const hint =
    phase === 'loading'
      ? uiText('workspace:voiceMemoLoading')
      : phase === 'ready'
        ? uiText('workspace:voiceMemoReady')
        : phase === 'error'
          ? uiText(
              recording
                ? 'workspace:voiceRecordingPlaybackError'
                : 'workspace:voiceMemoPlaybackError',
            )
          : undefined;
  return (
    <>
      <div className="voice-memo-controls">
        <button
          type="button"
          className="voice-memo-play"
          aria-label={label}
          title={label}
          disabled={blocked || phase === 'loading'}
          onClick={() => void toggle()}
        >
          {phase === 'playing' ? (
            <Pause size={16} aria-hidden="true" />
          ) : (
            <Play size={16} aria-hidden="true" />
          )}
        </button>
        <div className="voice-memo-scrub">
          <Waveform levels={waveform ?? unloadedWaveform} progress={position / duration} />
          <input
            type="range"
            aria-label={uiText(
              recording ? 'workspace:voiceRecordingSeek' : 'workspace:voiceMemoSeek',
            )}
            aria-valuetext={`${voiceMemoTime(position)} / ${voiceMemoTime(duration)}`}
            min={0}
            max={duration}
            step={0.001}
            value={Math.min(position, duration)}
            disabled={blocked || !objectUrl.current || phase === 'loading' || phase === 'error'}
            onChange={(event) => {
              const element = elementRef.current;
              if (!element || !allowed() || !Number.isFinite(element.duration)) return;
              element.currentTime = Math.min(event.target.valueAsNumber, element.duration);
              setPosition(element.currentTime);
            }}
          />
        </div>
        <span className="voice-memo-time">{voiceMemoTime(duration)}</span>
      </div>
      {hint && (
        <p className="voice-memo-hint" role="status">
          {hint}
        </p>
      )}
      <audio
        ref={elementRef}
        preload="none"
        onTimeUpdate={(event) => {
          if (objectUrl.current && allowed()) setPosition(event.currentTarget.currentTime);
        }}
        onEnded={() => {
          if (objectUrl.current && allowed()) setPhase('paused');
        }}
        onError={() => {
          if (!objectUrl.current || !allowed()) return;
          release();
          setPhase('error');
        }}
      />
    </>
  );
}

function Waveform({ levels, progress }: { levels: number[]; progress: number }) {
  const bars = levels.map((level, index) => {
    const height = Math.round(2 + level * 16);
    return `M${index * 4 + 2} ${(24 - height) / 2}v${height}`;
  });
  const played = Math.floor(Math.min(1, Math.max(0, progress)) * bars.length);
  return (
    <svg
      className="voice-memo-waveform"
      viewBox={`0 0 ${VOICE_WAVEFORM_BARS * 4} 24`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={bars.slice(played).join(' ')} />
      <path className="voice-memo-waveform-played" d={bars.slice(0, played).join(' ')} />
    </svg>
  );
}
