import type { AvatarFinish } from './AvatarMaterialGradient';
import { type ReactNode, useId, useLayoutEffect, useMemo, useRef } from 'react';
import type { AvatarShape, AvatarTheme, CommunityAvatarTheme } from '../avatarThemes';
import type { AvatarFaceMotion } from './avatarFaceMotion';
import { watchAvatarFace } from './avatarFaceFrames';
import { createRibbonLayers, workingRibbonSegments } from './communityAvatarRibbons';
import {
  communityAvatar,
  createCommunityMotion,
  type EyeRings,
  ringPath,
} from './communityAvatarMotion';

export function CommunityAvatarArtwork({
  theme,
  displayTheme = theme,
  shape,
  color,
  ribbonColor,
  children,
  avatarBodyColor,
  avatarMaterial,
  avatarEyeColor,
  size,
  motion = { state: 'idle', sustain: false, animate: false },
}: AvatarFinish & {
  children?: ReactNode;
  theme: CommunityAvatarTheme;
  displayTheme?: AvatarTheme;
  shape: AvatarShape;
  color: string;
  ribbonColor?: string;
  size: number;
  motion?: AvatarFaceMotion;
}) {
  const clipId = useId();
  const trailId = useId();
  const svg = useRef<SVGSVGElement>(null);
  const body = useRef<SVGPathElement>(null);
  const clip = useRef<SVGPathElement>(null);
  const back = useRef<SVGGElement>(null);
  const front = useRef<SVGGElement>(null);
  const avatar = useMemo(() => communityAvatar(theme), [theme]);
  const group = useRef<SVGGElement>(null);
  const initial = useRef(motion.state);
  const latest = useRef(motion);
  latest.current = motion;
  const animated = motion.animate !== false;
  const control = useRef<{
    animation: ReturnType<typeof createCommunityMotion>;
    request: () => void;
  }>(null);
  const supportsRibbons = animated && size >= 24;
  const showOrbit = supportsRibbons && motion.sustain && motion.state === 'working';
  const ribbonStyle = motion.ribbonStyle ?? 'open-avatar';
  const palette = useRef(ribbonColor ?? color);
  palette.current = ribbonColor ?? color;
  const ribbonPaint = useRef<ReturnType<typeof createRibbonLayers> | null>(null);
  useLayoutEffect(() => {
    if (!showOrbit || !back.current || !front.current) return;
    const painter = createRibbonLayers(back.current, front.current, trailId);
    ribbonPaint.current = painter;
    return () => {
      painter.dispose();
      ribbonPaint.current = null;
    };
  }, [showOrbit, trailId]);
  useLayoutEffect(() => {
    const element = svg.current;
    if (!element || !animated) return;
    let ribbonsShowing = false;
    const eyes = element.querySelectorAll('[data-avatar-eye]');
    const lastRings: EyeRings = [];
    function update(node: Element | null, name: string, value: string) {
      if (!node) return;
      if (!value) {
        if (node.hasAttribute(name)) node.removeAttribute(name);
      } else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
    }
    const animation = createCommunityMotion(avatar, latest.current, (rings, frame) => {
      update(group.current, 'transform', frame.bodyTransform);
      update(body.current, 'transform', frame.bodyTransform || frame.clipTransform);
      update(clip.current, 'transform', frame.clipTransform);
      const ribbons = ribbonPaint.current;
      if (ribbons && frame.ribbonTime !== null) {
        ribbons.draw(
          workingRibbonSegments(
            avatar.definition,
            frame.ribbonTime,
            palette.current,
            latest.current.ribbonStyle,
            avatar.seed,
          ),
        );
        ribbonsShowing = true;
      } else if (ribbonsShowing) {
        ribbons?.draw([]);
        ribbonsShowing = false;
      }
      rings.forEach((ring, index) => {
        update(eyes[index], 'visibility', frame.hiddenEyes & (1 << index) ? 'hidden' : '');
        if (lastRings[index] !== ring && !(frame.hiddenEyes & (1 << index))) {
          update(eyes[index], 'd', ringPath(ring));
          lastRings[index] = ring;
        }
      });
    });
    animation.frame(0, true);
    const watched = watchAvatarFace(element, animation.frame);
    control.current = { animation, request: watched.request };
    watched.request();
    return () => {
      control.current = null;
      watched.dispose();
    };
  }, [avatar, animated]);
  useLayoutEffect(() => {
    control.current?.animation.set(motion);
    control.current?.request();
  }, [
    motion.state,
    motion.sustain,
    motion.blinkWhenIdle,
    motion.preview,
    motion.ribbonStyle,
    ribbonColor,
  ]);
  const rings = avatar.pose(animated ? initial.current : motion.state);
  return (
    <svg
      ref={svg}
      viewBox={showOrbit ? '-8 -8 116 116' : '0 0 100 100'}
      width={size}
      height={size}
      data-avatar-theme={displayTheme}
      data-avatar-source-theme={theme}
      data-avatar-shape={shape}
      data-avatar-body-color={avatarBodyColor}
      data-avatar-material={avatarMaterial}
      data-avatar-eye-color={avatarEyeColor}
      data-avatar-pack={avatar.packId}
      data-avatar-ribbon-style={showOrbit ? ribbonStyle : undefined}
      aria-hidden="true"
      focusable="false"
    >
      {showOrbit && (
        <g ref={back} data-avatar-orbit="back" visibility="hidden" pointerEvents="none" />
      )}
      <path
        ref={body}
        className={
          displayTheme === 'classic' && !avatarBodyColor ? 'avatar-classic-body' : undefined
        }
        d={avatar.shape.body.path}
        fill={color}
        fillRule={avatar.shape.body.fillRule as 'evenodd' | 'nonzero'}
      />
      <defs>
        {children}
        <clipPath id={clipId}>
          <path
            ref={clip}
            d={avatar.shape.body.path}
            clipRule={avatar.shape.body.fillRule as 'evenodd' | 'nonzero'}
          />
        </clipPath>
      </defs>
      <g ref={group} data-avatar-expression={motion.state} fill={avatarEyeColor ?? avatar.eyeColor}>
        <g clipPath={`url(#${clipId})`}>
          {rings.map((ring, index) => (
            <path key={index} data-avatar-eye="" d={ringPath(ring)} />
          ))}
        </g>
      </g>
      {showOrbit && (
        <g ref={front} data-avatar-orbit="front" visibility="hidden" pointerEvents="none" />
      )}
    </svg>
  );
}
