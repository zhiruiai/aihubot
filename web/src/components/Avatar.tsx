import { uiText } from '../i18n';
import type { BotAgent } from '../../../shared/types';
import { useEffect, useRef, useState } from 'react';
import { isSharedBot } from '../../../shared/shared-bots';
import { sharedAvatarPath } from '../sharedBots';
import { useAccount } from '../AccountContext';
import { avatarImageUrl } from '../avatarImages';
import { groupApiPath, type GroupAccess } from '../groupCollaboration';
import { currentWorkspaceId } from '../workspace-scope';
import './AvatarPicker.css';
import { useAvatarAppearance } from '../avatarAppearance';
import { isAvatarTheme, isOriginalAvatarTheme } from '../avatarThemeCatalog';
import { AvatarArtwork } from './AvatarArtwork';
import { GeneratedAvatarArtwork } from './GeneratedAvatarArtwork';
import './ConversationTypeAvatar.css';
import type { AvatarFaceMotion } from './avatarFaceMotion';

export type AvatarMotion =
  'idle' | 'thinking' | 'working' | 'attention' | 'done' | 'error' | 'preview';

const runningMotion = (motion: AvatarMotion | undefined) =>
  motion === 'thinking' || motion === 'working';

const terminalMotion = (motion: AvatarMotion | undefined) =>
  motion === 'done' || motion === 'error';

const taskInProgress = (motion: AvatarMotion | undefined) =>
  runningMotion(motion) || motion === 'attention';

export function Avatar({
  agent,
  size = 38,
  className = '',
  motion,
  awaitingCompletion = false,
  sustain = false,
  userId,
  group,
  still = false,
}: {
  agent?: Partial<BotAgent>;
  size?: number;
  className?: string;
  motion?: AvatarMotion;
  awaitingCompletion?: boolean;
  sustain?: boolean;
  userId?: string;
  group?: GroupAccess;
  still?: boolean;
}) {
  const account = useAccount();
  const appearance = useAvatarAppearance();
  const avatarMaterial = agent?.avatarMaterial ?? appearance.avatarMaterial;
  const avatarBodyColor = agent?.avatarBodyColor ?? undefined;
  const avatarEyeColor = agent?.avatarEyeColor ?? appearance.avatarEyeColor;
  const memberTheme = isAvatarTheme(agent?.avatarTheme) ? agent.avatarTheme : undefined;
  const avatarTheme = memberTheme ?? appearance.avatarTheme;
  const customAvatarTheme =
    !memberTheme && appearance.useCustomAvatarTheme ? appearance.customAvatarTheme : undefined;
  const character = !isOriginalAvatarTheme(customAvatarTheme?.motif ?? avatarTheme);
  const actor = userId || account?.session.user?.id;
  const room =
    group ??
    (agent?.groupMemberBot && account?.workspace.id
      ? { workspaceId: account.workspace.id, conversationId: agent.groupMemberBot }
      : undefined);
  const revision = agent?.avatarRevision ?? agent?.avatarImageId;
  const groupImage =
    room &&
    agent?.id &&
    (agent.hasAvatarImage || agent.avatarImageId || agent.sharedBot?.avatarPath)
      ? `/api${groupApiPath(room)}/bot-avatars/${encodeURIComponent(agent.id)}${revision ? '?v=' + encodeURIComponent(revision) : ''}`
      : undefined;
  const sharedPath =
    groupImage ?? (isSharedBot(agent) ? sharedAvatarPath(agent?.sharedBot?.avatarPath) : undefined);
  const sharedKey = `${actor || ''}:${sharedPath || ''}`;
  const latest = useRef(sharedKey);
  latest.current = sharedKey;
  const [sharedImage, setSharedImage] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!sharedPath || !actor) return;
    const controller = new AbortController(),
      pathname = typeof window === 'undefined' ? '' : window.location.pathname;
    let active = true,
      objectUrl: string | undefined;
    void fetch(sharedPath, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'X-OpenBot-Expected-User': actor },
    })
      .then(async (response) => {
        if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'image/webp')
          throw new Error(uiText('common:text_32d0249999d1'));
        const blob = await response.blob();
        if (blob.size > 2 * 1024 * 1024) throw new Error(uiText('common:text_32d0249999d1'));
        if (
          !active ||
          latest.current !== sharedKey ||
          (!groupImage &&
            (typeof window === 'undefined' ? '' : window.location.pathname) !== pathname)
        )
          return;
        objectUrl = URL.createObjectURL(blob);
        setSharedImage({ key: sharedKey, url: objectUrl });
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [sharedPath, groupImage, actor]);
  const url =
    room || isSharedBot(agent)
      ? sharedImage?.key === sharedKey
        ? sharedImage.url
        : undefined
      : avatarImageUrl(agent?.avatarImageId, account?.workspace.id || currentWorkspaceId());
  const [failed, setFailed] = useState<string>();
  const image = url && failed !== url;
  const shape = agent?.avatar || 'orb';
  const previousMotion = useRef(motion);
  const [completion, setCompletion] = useState<'none' | 'fresh' | 'settled'>('none');
  useEffect(() => {
    const previous = previousMotion.current;
    // Text can stop streaming before the same message becomes terminal.
    if (previous === motion || (awaitingCompletion && motion === undefined)) return;
    previousMotion.current = motion;
    if (terminalMotion(motion) && taskInProgress(previous)) {
      setCompletion(
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'settled' : 'fresh',
      );
    } else {
      setCompletion('none');
    }
  }, [motion, awaitingCompletion]);
  useEffect(() => {
    if (completion !== 'fresh') return;
    const timeout = setTimeout(() => setCompletion('settled'), 700);
    return () => clearTimeout(timeout);
  }, [completion]);
  const uploaded = image || sharedPath || agent?.avatarImageId;
  const priorMotion = previousMotion.current;
  const followsActiveTask = taskInProgress(priorMotion);
  // A finished text stream can still be followed by tool work or finalization.
  const continuing = awaitingCompletion && !motion && followsActiveTask ? priorMotion : motion;
  const effect = terminalMotion(motion)
    ? completion === 'fresh'
      ? motion
      : undefined
    : continuing;
  const element = useRef<HTMLSpanElement>(null);
  // Keep the eye layer mounted during the gap before a streamed result is finalized.
  const previewing = effect === 'preview' && character;
  const expression = previewing ? 'working' : terminalMotion(motion) ? motion : effect;
  const sustained = sustain && runningMotion(expression);
  const faceMotion: AvatarFaceMotion | undefined =
    !still && !uploaded && (sustain || expression || character) && expression !== 'preview'
      ? {
          state: expression ?? 'idle',
          preview: previewing,
          ribbonStyle: appearance.avatarRibbonStyle,
          sustain:
            previewing ||
            sustained ||
            (character && sustain && (!expression || expression === 'idle')),
          animate: !terminalMotion(motion) || followsActiveTask || completion !== 'none',
          blinkWhenIdle: character && (!expression || expression === 'idle'),
        }
      : undefined;
  useEffect(() => {
    const target = element.current;
    if (!sustained || !target) return;
    let visible = typeof IntersectionObserver === 'undefined';
    const update = () => {
      target.dataset.avatarVisible = String(visible && !document.hidden);
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            ([entry]) => {
              visible = entry?.isIntersecting === true && entry.intersectionRatio >= 0.25;
              update();
            },
            { threshold: 0.25 },
          );
    observer?.observe(target);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', update);
      delete target.dataset.avatarVisible;
    };
  }, [sustained]);
  return (
    <span
      ref={element}
      className={`avatar ${className}`}
      data-avatar-motion={effect}
      data-avatar-sustained={sustained ? '' : undefined}
      onAnimationEnd={terminalMotion(effect) ? () => setCompletion('settled') : undefined}
      style={still ? { width: '100%', height: '100%' } : { width: size, height: size }}
      aria-hidden="true"
    >
      {image ? (
        <img
          key={url}
          className="avatar-image"
          src={url}
          width={size}
          height={size}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(url)}
        />
      ) : customAvatarTheme ? (
        <GeneratedAvatarArtwork
          theme={customAvatarTheme}
          shape={shape}
          avatarBodyColor={avatarBodyColor}
          avatarMaterial={avatarMaterial}
          avatarEyeColor={avatarEyeColor}
          size={size}
          faceMotion={faceMotion}
        />
      ) : (
        <AvatarArtwork
          theme={avatarTheme}
          shape={shape}
          avatarBodyColor={avatarBodyColor}
          avatarMaterial={avatarMaterial}
          avatarEyeColor={avatarEyeColor}
          color={agent?.color}
          size={size}
          faceMotion={faceMotion}
        />
      )}
    </span>
  );
}
export function GroupAvatar({
  agents,
  size = 40,
  motion,
  sustain = false,
  activeAgentId,
  group,
}: {
  agents: Partial<BotAgent>[];
  size?: number;
  motion?: AvatarMotion;
  sustain?: boolean;
  activeAgentId?: string;
  group?: GroupAccess;
}) {
  const visible = agents.slice(0, 9);
  const columns = visible.length > 4 ? 3 : visible.length > 1 ? 2 : 1;
  const animatedId = activeAgentId ?? visible[0]?.id;
  return (
    <span
      className="group-avatar bot-member-mosaic"
      data-count={visible.length}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {Array.from({ length: Math.ceil(visible.length / columns) }, (_, row) => (
        <span key={row} className="bot-mosaic-row" style={{ height: 100 / columns + '%' }}>
          {visible.slice(row * columns, (row + 1) * columns).map((agent, column) => {
            const active = !!animatedId && agent.id === animatedId;
            return (
              <span
                className="bot-mosaic-tile"
                key={agent.id ?? column}
                style={{ width: 100 / columns + '%' }}
              >
                <Avatar
                  agent={agent}
                  group={group}
                  size={Math.max(1, Math.floor((size - 2) / columns))}
                  className={`group-avatar-${row * columns + column}`}
                  motion={active ? motion : undefined}
                  sustain={active && sustain}
                  still={!active || (!motion && !sustain)}
                />
              </span>
            );
          })}
        </span>
      ))}
    </span>
  );
}
