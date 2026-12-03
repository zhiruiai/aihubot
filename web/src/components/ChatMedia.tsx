import {
  Check,
  Copy,
  ArrowUpRight,
  Image as ImageIcon,
  Maximize2,
  Play,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatMediaKind, ChatMediaLink } from '../../../shared/chat-media';
import { uiText } from '../i18n';
import { Dialog } from './UI';
import './ChatMedia.css';

declare global {
  interface Window {
    openbotChatMedia?: { source(url: string, kind: ChatMediaKind): string | null };
  }
}

export function MediaPrompt({
  kind,
  name,
  action,
  onClick,
  retry,
  showName = true,
}: {
  kind: ChatMediaKind;
  name: string;
  action: string;
  onClick: () => void;
  retry?: boolean;
  showName?: boolean;
}) {
  const Icon = retry ? RefreshCw : kind === 'image' ? ImageIcon : Play;
  return (
    <button
      type="button"
      className="chat-media-prompt"
      aria-label={`${action} · ${name}`}
      onClick={onClick}
    >
      <span className="chat-media-icon">
        <Icon size={19} aria-hidden="true" />
      </span>
      <span className="chat-media-copy">
        {showName ? (
          <>
            <strong>{name}</strong>
            <small>{action}</small>
          </>
        ) : (
          <strong>{action}</strong>
        )}
      </span>
    </button>
  );
}

export function LoadedChatMedia({
  kind,
  src,
  name,
  onError,
}: {
  kind: ChatMediaKind;
  src: string;
  name: string;
  onError: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    // The player only mounts after a user requests playback. Native controls
    // remain available if the browser requires another playback gesture.
    const player = video.current;
    if (kind !== 'video' || !player) return;
    void player.play().catch(() => {});
    return () => player.pause();
  }, [src, kind]);
  if (kind === 'video')
    return (
      <video
        ref={video}
        className="chat-media-video"
        aria-label={name}
        src={src}
        controls
        playsInline
        crossOrigin="anonymous"
        preload="none"
        disableRemotePlayback
        onError={onError}
      />
    );
  return (
    <>
      <button
        type="button"
        className="chat-media-image"
        aria-label={uiText('workspace:chatMediaExpand', { name })}
        onClick={() => setExpanded(true)}
      >
        <img
          src={src}
          alt={name}
          decoding="async"
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
          onError={onError}
        />
        <span className="chat-media-expand">
          <Maximize2 size={14} aria-hidden="true" />
        </span>
      </button>
      {expanded && (
        <Dialog
          title={name}
          portal
          wide
          className="chat-image-dialog"
          scrollBody={false}
          onClose={() => setExpanded(false)}
        >
          <img
            src={src}
            alt={name}
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            onError={onError}
          />
        </Dialog>
      )}
    </>
  );
}

export function RemoteChatMedia({
  media,
  source = media.url,
}: {
  media: ChatMediaLink;
  source?: string;
}) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const { kind, label } = media;
  function load() {
    const bridge = window.openbotChatMedia;
    const next =
      new URL(media.url).origin === window.location.origin
        ? null
        : bridge
          ? bridge.source(media.url, kind)
          : media.url;
    setFailed(!next);
    setSrc(next || undefined);
  }
  return (
    <span className="chat-media chat-media-remote">
      {src && !failed ? (
        <LoadedChatMedia kind={kind} src={src} name={label} onError={() => setFailed(true)} />
      ) : (
        <MediaPrompt
          kind={kind}
          name={label}
          action={uiText(
            failed
              ? 'workspace:chatMediaRetry'
              : kind === 'image'
                ? 'workspace:chatMediaLoad'
                : 'workspace:chatMediaPlay',
          )}
          retry={failed}
          onClick={load}
        />
      )}
      <MediaSource source={source} />
    </span>
  );
}

function MediaSource({ source }: { source: string }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  }
  const copyLabel = uiText(
    copyState === 'copied' ? 'workspace:websiteShareCopied' : 'workspace:chatMediaCopySource',
  );
  return (
    <span className="chat-media-footer">
      <a
        className="chat-media-source"
        href={source}
        target="_blank"
        rel="noopener noreferrer"
        referrerPolicy="no-referrer"
        title={uiText('workspace:chatMediaSource')}
      >
        <span>{new URL(source).hostname}</span>
        <ArrowUpRight size={12} aria-hidden="true" />
      </a>
      <button
        type="button"
        className="chat-media-copy-link"
        aria-label={copyLabel}
        title={copyLabel}
        onClick={copy}
      >
        {copyState === 'copied' ? <Check size={13} /> : <Copy size={13} />}
      </button>
      {copyState === 'manual' && (
        <input
          aria-label={uiText('workspace:chatMediaCopySource')}
          className="chat-media-address"
          autoFocus
          readOnly
          value={source}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </span>
  );
}
