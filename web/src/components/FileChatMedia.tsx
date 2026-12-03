import { useEffect, useRef, useState } from 'react';
import type { ChatMediaKind } from '../../../shared/chat-media';
import { createFilePreview, type FilePreviewIdentity, type FilePreviewState } from '../filePreview';
import { uiText } from '../i18n';
import { LoadedChatMedia, MediaPrompt } from './ChatMedia';

export function FileChatMedia({
  kind,
  name,
  href,
  identity,
}: {
  kind: ChatMediaKind;
  name: string;
  href: string;
  identity: FilePreviewIdentity;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [request, setRequest] = useState(0);
  const [state, setState] = useState<FilePreviewState>();
  const { userId, workspaceId, pathname } = identity;
  useEffect(() => {
    if (kind !== 'image' || !frame.current) return;
    if (!window.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '240px',
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [kind]);
  const load = kind === 'image' ? visible : request > 0;
  useEffect(() => {
    if (!load) {
      setState(undefined);
      return;
    }
    const preview = createFilePreview({
      name,
      href,
      identity: { userId, workspaceId, pathname },
      currentIdentity: () => ({ userId, workspaceId, pathname: window.location.pathname }),
      onChange: setState,
    });
    void preview.load();
    return () => preview.close();
  }, [href, name, load, userId, workspaceId, pathname, request]);

  const content = state?.status === 'ready' && state.content;
  const failed = state?.status === 'error' || state?.status === 'unsupported';
  return (
    <div className={`chat-media chat-media-file chat-media-file-${kind}`} ref={frame}>
      {content && content.kind === kind && 'url' in content ? (
        <LoadedChatMedia
          kind={kind}
          src={content.url}
          name={name}
          onError={() => setState({ status: 'error', code: 'type' })}
        />
      ) : failed && state.status === 'error' && state.code !== 'network' ? (
        <span className="chat-media-notice" role="status">
          {uiText(`workspace:filePreviewError_${state.code}`)}
        </span>
      ) : failed || (kind === 'video' && !request) ? (
        <MediaPrompt
          kind={kind}
          name={name}
          action={uiText(failed ? 'workspace:chatMediaRetry' : 'workspace:chatMediaPlay')}
          showName={false}
          retry={failed}
          onClick={() => setRequest((n) => n + 1)}
        />
      ) : (
        <span className="chat-media-loading" role="status">
          {uiText('workspace:filePreviewLoading')}
        </span>
      )}
    </div>
  );
}
