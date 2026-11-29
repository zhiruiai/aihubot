const iceDeadlineMs = 8_000;

export type HumanVoicePeer = {
  connection: RTCPeerConnection;
  microphone: MediaStream;
};

export function humanVoiceSupported() {
  return (
    window.isSecureContext &&
    typeof window.RTCPeerConnection === 'function' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

export async function openHumanVoicePeer(
  resolveIceServers: () => RTCIceServer[] | Promise<RTCIceServer[]>,
  signal: AbortSignal,
): Promise<HumanVoicePeer> {
  signal.throwIfAborted();
  const microphone = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: false,
  });
  let connection: RTCPeerConnection | undefined;
  const close = () => {
    microphone.getTracks().forEach((track) => track.stop());
    connection?.close();
  };
  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', close, { once: true });
    const iceServers = await resolveIceServers();
    signal.throwIfAborted();
    connection = new RTCPeerConnection({ iceServers });
    for (const track of microphone.getAudioTracks()) connection.addTrack(track, microphone);
    return { connection, microphone };
  } catch (error) {
    signal.removeEventListener('abort', close);
    close();
    throw error;
  }
}

export async function gatherHumanVoiceDescription(
  connection: RTCPeerConnection,
  description: RTCSessionDescriptionInit,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  await connection.setLocalDescription(description);
  await new Promise<void>((resolve, reject) => {
    function clean() {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      connection.removeEventListener('icegatheringstatechange', check);
    }
    function abort() {
      clean();
      reject(signal.reason);
    }
    function check() {
      if (connection.iceGatheringState !== 'complete') return;
      clean();
      resolve();
    }
    const timer = window.setTimeout(() => {
      clean();
      // An unavailable STUN server must not block calls on a working local path.
      resolve();
    }, iceDeadlineMs);
    signal.addEventListener('abort', abort, { once: true });
    connection.addEventListener('icegatheringstatechange', check);
    if (signal.aborted) abort();
    else check();
  });
  signal.throwIfAborted();
  const sdp = connection.localDescription?.sdp;
  if (!sdp || !sdp.includes('a=candidate:')) throw new Error('No voice ICE candidates');
  return sdp;
}
