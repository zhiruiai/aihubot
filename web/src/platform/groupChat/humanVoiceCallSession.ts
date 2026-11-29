import { PlatformApiError, platformApi } from '../platformApi';
import {
  gatherHumanVoiceDescription,
  humanVoiceSupported,
  openHumanVoicePeer,
  type HumanVoicePeer,
} from './humanVoicePeer';

type Terminal = 'ended' | 'declined' | 'missed';
type HumanCall = {
  id: string;
  callerId: string;
  calleeId: string;
  callerName: string;
  calleeName: string;
  offer?: string;
  answer?: string;
  status: 'ringing' | 'connected' | Terminal;
};
type CallSnapshot = { call: HumanCall | null; iceServers: RTCIceServer[] };
export type CallTarget = { workspaceId: string; conversationId: string; peerName: string };

export type CallPhase =
  | 'starting'
  | 'incoming'
  | 'ringing'
  | 'accepting'
  | 'connecting'
  | 'active'
  | 'reconnecting'
  | 'elsewhere'
  | 'ending'
  | 'notice';
export type CallNotice =
  | Terminal
  | 'network'
  | 'unconfirmed'
  | 'expired'
  | 'busy'
  | 'unsupported'
  | 'microphone'
  | 'permission'
  | 'failed';
export type HumanCallView = {
  phase: CallPhase;
  name: string;
  muted?: boolean;
  remote?: MediaStream;
  notice?: CallNotice;
};

type Session = {
  id: string;
  name: string;
  phase: Exclude<CallPhase, 'notice'>;
  call?: HumanCall;
  outbound: boolean;
  offerSubmitted?: boolean;
  ownAnswer?: string;
  remoteAnswer?: string;
  operation?: AbortController;
  peer?: HumanVoicePeer;
  remote?: MediaStream;
  muted?: boolean;
  notice?: CallNotice;
  deadline?: number;
  endInFlight?: boolean;
};

const callPath = '/communications/voice-calls';
const requestDeadlineMs = 5_000;
const networkDeadlineMs = 14_000;
const connectionDeadlineMs = 15_000;

function callFailure(error: unknown): CallNotice {
  if (error instanceof PlatformApiError) {
    if (error.status === 0) return 'network';
    if (error.code === 'HUMAN_CALL_UNAVAILABLE') return 'expired';
    if (error.code === 'HUMAN_CALL_BUSY') return 'busy';
    if (error.status === 409) return 'busy';
    if ([401, 403, 404].includes(error.status)) return 'expired';
  }
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'permission';
    if (['NotFoundError', 'NotReadableError', 'OverconstrainedError'].includes(error.name))
      return 'microphone';
  }
  return 'failed';
}

export function humanVoiceCallSession(
  userId: string,
  publish: (view: HumanCallView | undefined) => void,
) {
  const lifetime = new AbortController();
  let session: Session | undefined;
  let iceServers: RTCIceServer[] | undefined;
  let pollTimer: number | undefined;
  let networkLostAt: number | undefined;

  const current = (target: Session) => !lifetime.signal.aborted && session === target;
  const request = <T>(path: string, method = 'GET', body?: unknown, signal = lifetime.signal) =>
    platformApi<T>(path, method, body, {
      expectedUser: userId,
      signal: AbortSignal.any([signal, AbortSignal.timeout(requestDeadlineMs)]),
    });
  const snapshot = (id?: string, signal?: AbortSignal) =>
    request<CallSnapshot>(
      id ? `${callPath}?id=${encodeURIComponent(id)}` : callPath,
      'GET',
      undefined,
      signal,
    );
  const pathFor = (id: string, action: 'answer' | 'end') =>
    `${callPath}/${encodeURIComponent(id)}/${action}`;

  function show(target: Session) {
    if (current(target))
      publish({
        phase: target.phase,
        name: target.name,
        muted: target.muted,
        remote: target.remote,
        notice: target.notice,
      });
  }

  function dropMedia(target: Session) {
    const operation = target.operation;
    target.operation = undefined;
    target.peer = undefined;
    target.remote = undefined;
    target.deadline = undefined;
    target.muted = false;
    operation?.abort();
  }

  function finish(target: Session, notice: CallNotice) {
    if (!current(target)) return;
    session = undefined;
    dropMedia(target);
    publish({ phase: 'notice', name: target.name, notice });
  }

  async function signalEnd(target: Session) {
    if (!current(target) || target.endInFlight) return;
    target.endInFlight = true;
    try {
      const { call } = await request<{ call: HumanCall }>(pathFor(target.id, 'end'), 'POST', {});
      apply(target, call);
    } catch (error) {
      if (!current(target)) return;
      const notice = callFailure(error);
      if (notice === 'expired' && target.call) finish(target, 'expired');
      else if (notice !== 'expired') {
        target.notice = 'unconfirmed';
        show(target);
      }
    } finally {
      target.endInFlight = false;
    }
  }

  function end(target: Session, notice?: CallNotice) {
    if (!current(target) || target.phase === 'ending') return;
    const mayBeRegistered = target.call || target.offerSubmitted;
    if (!mayBeRegistered) return finish(target, notice ?? 'ended');
    target.phase = 'ending';
    target.notice = notice;
    dropMedia(target);
    target.deadline = Date.now() + networkDeadlineMs;
    show(target);
    void signalEnd(target);
  }

  function shiftPeer(target: Session, phase: 'connecting' | 'reconnecting') {
    target.phase = phase;
    target.deadline = Date.now() + connectionDeadlineMs;
    show(target);
  }

  function apply(target: Session, call: HumanCall) {
    if (!current(target) || call.id !== target.id) return;
    if (call.status !== 'ringing' && call.status !== 'connected') {
      finish(
        target,
        target.notice === 'unconfirmed' ? call.status : (target.notice ?? call.status),
      );
      return;
    }
    if (target.call?.status === 'connected' && call.status === 'ringing') return;
    target.call = call;
    if (target.phase === 'ending') {
      void signalEnd(target);
      return;
    }
    if (call.status === 'ringing') {
      if (target.outbound && target.peer) target.phase = 'ringing';
      show(target);
      return;
    }
    if (
      !target.peer ||
      (!target.outbound && (!target.ownAnswer || target.ownAnswer.trim() !== call.answer?.trim()))
    ) {
      dropMedia(target);
      target.phase = 'elsewhere';
      target.notice = undefined;
      show(target);
      return;
    }
    if (target.outbound && call.answer && !target.remoteAnswer) {
      target.remoteAnswer = call.answer;
      void target.peer.connection
        .setRemoteDescription({ type: 'answer', sdp: call.answer })
        .catch(() => end(target, 'failed'));
    }
    if (target.phase !== 'active' && !target.deadline) shiftPeer(target, 'connecting');
  }

  function incoming(call: HumanCall) {
    const outbound = call.callerId === userId;
    if (!outbound && call.calleeId !== userId) return;
    session = {
      id: call.id,
      name: outbound ? call.calleeName : call.callerName,
      phase: !outbound && call.status === 'ringing' ? 'incoming' : 'elsewhere',
      outbound,
      call,
    };
    apply(session, call);
  }

  function expire(target: Session) {
    if (!target.deadline || target.deadline > Date.now()) return;
    if (target.phase === 'ending') finish(target, 'unconfirmed');
    else if (target.phase === 'connecting' || target.phase === 'reconnecting')
      end(target, 'failed');
  }

  async function watch() {
    const target = session;
    const id = target && (target.call || target.offerSubmitted) ? target.id : undefined;
    try {
      const data = await snapshot(id);
      if (lifetime.signal.aborted) return;
      iceServers = data.iceServers;
      networkLostAt = undefined;
      if (session !== target) return;
      if (data.call) {
        if (!target) incoming(data.call);
        else apply(target, data.call);
      } else if (target?.call) {
        finish(target, target.phase === 'ending' ? 'ended' : 'expired');
      }
    } catch (error) {
      if (target && current(target)) {
        const notice = callFailure(error);
        if (notice === 'expired') finish(target, target.phase === 'ending' ? 'ended' : 'expired');
        else if (notice === 'network') {
          networkLostAt ??= Date.now();
          if (Date.now() - networkLostAt >= networkDeadlineMs) {
            if (target.phase === 'incoming' || target.phase === 'elsewhere')
              finish(target, 'network');
            else end(target, 'network');
          }
        }
      }
    } finally {
      if (target && current(target)) expire(target);
      if (!lifetime.signal.aborted) pollTimer = window.setTimeout(watch, session ? 850 : 1500);
    }
  }

  async function peerFor(target: Session, signal: AbortSignal) {
    const peer = await openHumanVoicePeer(async () => {
      iceServers ??= (await snapshot(undefined, signal)).iceServers;
      return iceServers;
    }, signal);
    target.peer = peer;
    const connection = peer.connection;
    const ownsPeer = () => current(target) && target.peer === peer;
    for (const track of peer.microphone.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (ownsPeer()) end(target, 'microphone');
      });
    }
    connection.addEventListener('track', ({ streams, track }) => {
      if (!ownsPeer()) return;
      target.remote = streams[0] ?? new MediaStream([track]);
      show(target);
    });
    connection.addEventListener('connectionstatechange', () => {
      if (!ownsPeer()) return;
      if (connection.connectionState === 'connected') {
        target.phase = 'active';
        target.deadline = undefined;
        show(target);
      } else if (connection.connectionState === 'disconnected') {
        shiftPeer(target, 'reconnecting');
      } else if (connection.connectionState === 'failed') {
        end(target, 'failed');
      }
    });
    return connection;
  }

  async function recover(target: Session) {
    try {
      const { call } = await snapshot(target.id, target.operation?.signal);
      if (!call || !current(target)) return false;
      apply(target, call);
      return true;
    } catch {
      return false;
    }
  }

  async function start({ workspaceId, conversationId, peerName }: CallTarget) {
    if (lifetime.signal.aborted || session) return;
    if (!humanVoiceSupported()) {
      publish({ phase: 'notice', name: peerName, notice: 'unsupported' });
      return;
    }
    const operation = new AbortController();
    const target: Session = {
      id: crypto.randomUUID(),
      name: peerName,
      phase: 'starting',
      outbound: true,
      operation,
    };
    session = target;
    show(target);
    const signal = operation.signal;
    try {
      const peer = await peerFor(target, signal);
      const offer = await gatherHumanVoiceDescription(peer, await peer.createOffer(), signal);
      target.offerSubmitted = true;
      const { call } = await request<{ call: HumanCall }>(
        `/workspaces/${encodeURIComponent(workspaceId)}/conversations/${encodeURIComponent(conversationId)}/human-voice-calls`,
        'POST',
        { id: target.id, offer },
        signal,
      );
      apply(target, call);
    } catch (error) {
      if (!current(target) || signal.aborted) return;
      const notice = callFailure(error);
      if (target.offerSubmitted && notice === 'network') {
        if (!(await recover(target)) && current(target) && !signal.aborted) end(target, notice);
      } else {
        finish(target, notice);
      }
    }
  }

  async function accept() {
    const target = session;
    const offer = target?.call?.offer;
    if (!target || !offer || target.phase !== 'incoming') return;
    if (!humanVoiceSupported()) {
      target.notice = 'unsupported';
      show(target);
      return;
    }
    const operation = new AbortController();
    target.operation = operation;
    target.phase = 'accepting';
    target.notice = undefined;
    show(target);
    const signal = operation.signal;
    try {
      const peer = await peerFor(target, signal);
      await peer.setRemoteDescription({ type: 'offer', sdp: offer });
      const answer = await gatherHumanVoiceDescription(peer, await peer.createAnswer(), signal);
      target.ownAnswer = answer;
      const { call } = await request<{ call: HumanCall }>(
        pathFor(target.id, 'answer'),
        'POST',
        { answer },
        signal,
      );
      apply(target, call);
    } catch (error) {
      if (!current(target) || signal.aborted) return;
      const notice = callFailure(error);
      if (target.ownAnswer && (notice === 'network' || notice === 'busy')) {
        if ((await recover(target)) && target.phase !== 'accepting') return;
      }
      if (!current(target) || signal.aborted) return;
      target.ownAnswer = undefined;
      dropMedia(target);
      target.phase = 'incoming';
      target.notice = notice;
      show(target);
    }
  }

  void watch();
  return {
    start,
    accept,
    hangUp() {
      if (session) end(session);
    },
    toggleMute() {
      if (!session?.peer || session.phase !== 'active') return;
      session.muted = !session.muted;
      for (const track of session.peer.microphone.getAudioTracks()) track.enabled = !session.muted;
      show(session);
    },
    dismiss() {
      if (!session) publish(undefined);
    },
    dispose() {
      lifetime.abort();
      window.clearTimeout(pollTimer);
      const target = session;
      session = undefined;
      if (!target) return;
      dropMedia(target);
      if (target.offerSubmitted || target.ownAnswer)
        void request(pathFor(target.id, 'end'), 'POST', {}, new AbortController().signal).catch(
          () => undefined,
        );
    },
  };
}
