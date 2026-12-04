import { computePose, type AvatarDefinition } from 'open-bot-avatar';
import openManifest from '../../../shared/avatar-packs/open-avatar/manifest.json';
import openExpressions from '../../../shared/avatar-packs/open-avatar/expressions.json';
import grokManifest from '../../../shared/avatar-packs/grokbot/manifest.json';
import grokExpressions from '../../../shared/avatar-packs/grokbot/expressions.json';
import type { CommunityAvatarTheme } from '../avatarThemes';
import type { AvatarFaceMotion, AvatarFaceState } from './avatarFaceMotion';
import { characterSeed, grokEntryTurn, projectTurningEye } from './communityAvatarKinetics';

type Point = number[];
export type EyeRings = Point[][];
type Shape = {
  body: { path: string; fillRule: string };
  sourceName: string;
  nativeEyes?: AvatarDefinition['eyes'];
  eyeTransform: number[];
  eyeScale: number;
  faceOrigin?: number[];
  faceRadius?: number;
  squashOnTurn?: boolean;
  expressions?: Record<string, string>;
};
type Pack = {
  eyeColor: string;
  shapes: Record<string, Shape>;
  states: Record<
    string,
    { expressions?: string[]; expressionCadenceMs?: number[]; blinkCadenceMs?: number[] | null }
  >;
  motion: {
    gazeMax: number[];
    blinkDurationMs: number;
    transitionMs?: number;
    blinkSlotMs?: number;
  };
};
const packs = {
  'open-avatar': {
    manifest: openManifest as unknown as Pack,
    expressions: openExpressions as Record<string, EyeRings>,
  },
  grokbot: {
    manifest: grokManifest as unknown as Pack,
    expressions: grokExpressions as Record<string, EyeRings>,
  },
};
const taskStates: Record<AvatarFaceState, string> = {
  idle: 'idle',
  thinking: 'thinking',
  working: 'working',
  attention: 'alerting',
  done: 'celebrate',
  error: 'sad',
};
export function communityAvatar(theme: CommunityAvatarTheme) {
  const packId = theme.startsWith('open-avatar-') ? 'open-avatar' : 'grokbot';
  const pack = packs[packId];
  const id = theme.slice(packId.length + 1);
  const shape = pack.manifest.shapes[id];
  const definition: AvatarDefinition = {
    version: 1,
    id,
    name: shape.sourceName,
    body: { path: shape.body.path },
    eyes: shape.nativeEyes ?? { x: 50, y: 50, spacing: 15, scale: 1 },
  };
  const expressions = new Map<string, EyeRings>();
  function pose(state: AvatarFaceState, index = 0) {
    const source =
      packId === 'open-avatar'
        ? shape.expressions![state === 'done' ? 'happy' : state === 'idle' ? 'idle' : 'thinking']
        : pack.manifest.states[taskStates[state]].expressions![
            index % pack.manifest.states[taskStates[state]].expressions!.length
          ];
    if (!expressions.has(source)) {
      const [a, b, c, d, e, f] = shape.eyeTransform;
      const transformed = pack.expressions[source].map((ring) => {
        const points = ring.map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
        const center = points.reduce(
          ([x, y], p) => [x + p[0] / points.length, y + p[1] / points.length],
          [0, 0],
        );
        return points.map(([x, y]) => [
          center[0] + (x - center[0]) * shape.eyeScale,
          center[1] + (y - center[1]) * shape.eyeScale,
        ]);
      });
      expressions.set(source, transformed);
    }
    return expressions.get(source)!;
  }
  return {
    packId,
    definition,
    seed: characterSeed(id),
    shape,
    eyeColor: pack.manifest.eyeColor,
    pose,
    cadence(state: AvatarFaceState) {
      const times = pack.manifest.states[taskStates[state]]?.expressionCadenceMs;
      return times ? (times[0] + times[1]) / 2 : 2800;
    },
    gazeMax: pack.manifest.motion.gazeMax,
    blinkDuration: pack.manifest.motion.blinkDurationMs,
    transitionMs: pack.manifest.motion.transitionMs ?? 420,
    blinkSlot(state: AvatarFaceState) {
      const cadence = pack.manifest.states[taskStates[state]]?.blinkCadenceMs;
      return pack.manifest.motion.blinkSlotMs ?? (cadence ? (cadence[0] + cadence[1]) / 2 : 4200);
    },
  };
}
export type CommunityAvatar = ReturnType<typeof communityAvatar>;
export function ringPath(ring: Point[]) {
  return `${ring.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(3)} ${y.toFixed(3)}`).join('')}Z`;
}
const mix = (a: EyeRings, b: EyeRings, t: number): EyeRings =>
  t === 0 || a === b
    ? a
    : t === 1
      ? b
      : a.map((ring, eye) =>
          ring.map((p, point) => p.map((value, axis) => value + (b[eye][point][axis] - value) * t)),
        );

export type CommunityFrame = {
  bodyTransform: string;
  clipTransform: string;
  ribbonTime: number | null;
  hiddenEyes: number;
};
const restingFrame: CommunityFrame = {
  bodyTransform: '',
  clipTransform: '',
  ribbonTime: null,
  hiddenEyes: 0,
};

/** Native 48-point rings share the product's single visibility-aware animation clock. */
export function createCommunityMotion(
  avatar: CommunityAvatar,
  initial: AvatarFaceMotion,
  paint: (rings: EyeRings, frame: CommunityFrame) => void,
) {
  let motion = initial;
  let base = avatar.pose(initial.state),
    from = base,
    target = base,
    painted = base;
  let transition = avatar.transitionMs,
    elapsed = 0,
    expression = 0;
  return {
    set(next: AvatarFaceMotion) {
      if (
        next.state === motion.state &&
        next.sustain === motion.sustain &&
        next.blinkWhenIdle === motion.blinkWhenIdle &&
        next.preview === motion.preview
      )
        return;
      motion = next;
      // Retarget from the visible blink/gaze pose, not the unmodified eye rings.
      from = painted;
      target = avatar.pose(next.state);
      transition = 0;
      elapsed = 0;
      expression = 0;
    },
    frame(dt: number, reduced: boolean) {
      if (reduced) {
        base = target = avatar.pose(motion.state);
        from = base;
        transition = avatar.transitionMs;
        elapsed = 0;
        painted = base;
        paint(painted, restingFrame);
        return false;
      }
      elapsed += dt;
      const sustaining = motion.sustain && !['done', 'error'].includes(motion.state);
      const nextExpression = sustaining ? Math.floor(elapsed / avatar.cadence(motion.state)) : 0;
      if (nextExpression !== expression) {
        expression = nextExpression;
        from = base;
        target = avatar.pose(motion.state, expression);
        transition = 0;
      }
      transition = Math.min(avatar.transitionMs, transition + dt);
      base = mix(from, target, 1 - (1 - transition / avatar.transitionMs) ** 5);
      const blinkSlot = avatar.blinkSlot(motion.state);
      const idleBlink = motion.blinkWhenIdle && motion.state === 'idle' && elapsed < blinkSlot;
      const blinkTime = elapsed % blinkSlot;
      const blink =
        (sustaining || idleBlink) && blinkTime > blinkSlot - avatar.blinkDuration
          ? 1 -
            0.96 *
              Math.sin(
                (Math.PI * (blinkTime - blinkSlot + avatar.blinkDuration)) / avatar.blinkDuration,
              )
          : 1;
      const active = sustaining && (motion.state === 'thinking' || motion.state === 'working');
      const turning =
        avatar.packId === 'grokbot' && active && motion.state === 'working'
          ? grokEntryTurn(elapsed)
          : 0;
      // 2.45 s falls inside the first sweep for every seed. Starting a picker
      // here shows the gesture immediately; live tasks keep the native clock.
      const seconds = elapsed / 1000 + (motion.preview ? 2.45 : 0);
      const pose =
        sustaining && (avatar.packId === 'open-avatar' || motion.state === 'working')
          ? computePose({
              seed: avatar.seed,
              time: seconds,
              stateAge: seconds,
              state:
                motion.state === 'attention'
                  ? 'waiting'
                  : motion.state === 'error'
                    ? 'blocked'
                    : motion.state,
              reducedMotion: false,
            })
          : undefined;
      const open = avatar.packId === 'open-avatar' ? pose : undefined;
      const gaze = open
        ? open.gazeX * Math.min(transition / avatar.transitionMs, 1)
        : sustaining && motion.state !== 'idle'
          ? Math.sin(elapsed / 650) * 0.28
          : 0;
      const frame: CommunityFrame = {
        ...restingFrame,
        ribbonTime: motion.state === 'working' && pose && pose.ribbons > 0.01 ? seconds : null,
      };
      if (open) {
        const amount = transition / avatar.transitionMs;
        frame.bodyTransform = `translate(0 ${(open.lift * amount).toFixed(3)}) rotate(${(open.roll * amount).toFixed(3)} 50 65) translate(50 80) scale(${(1 + (open.sx - 1) * amount).toFixed(4)} ${(1 + (open.sy - 1) * amount).toFixed(4)}) translate(-50 -80)`;
      }
      if (turning && avatar.shape.squashOnTurn) {
        const scale = Math.max(Math.cos(turning), 0.55);
        frame.clipTransform = `translate(49.9114 0) scale(${scale.toFixed(4)} 1) translate(-49.9114 0)`;
      }
      // A GrokBot turns once on entry. Its eyes and expression remain
      // readable during each subsequent working ribbon sweep.
      painted =
        blink === 1 && gaze === 0 && !turning
          ? base
          : base.map((ring, index) => {
              let centerX = 0,
                centerY = 0;
              for (const [x, y] of ring) {
                centerX += x;
                centerY += y;
              }
              centerX /= ring.length;
              centerY /= ring.length;
              const projection =
                turning && avatar.shape.faceOrigin && avatar.shape.faceRadius
                  ? projectTurningEye(
                      centerX,
                      avatar.shape.faceOrigin[0],
                      avatar.shape.faceRadius,
                      turning,
                    )
                  : undefined;
              if (projection && !projection.visible) frame.hiddenEyes |= 1 << index;
              return ring.map(([x, y]) => [
                (projection ? projection.centerX + (x - centerX) * projection.scaleX : x) +
                  gaze * avatar.gazeMax[0],
                centerY + (y - centerY) * blink,
              ]);
            });
      paint(painted, frame);
      return sustaining || !!idleBlink || transition < avatar.transitionMs;
    },
  };
}
