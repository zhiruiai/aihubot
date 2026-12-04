import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AVATAR_THEMES,
  COMMUNITY_AVATAR_PACKS,
  avatarTheme,
  type CommunityAvatarTheme,
} from '../../web/src/avatarThemes';
import { workingRibbonSegments } from '../../web/src/components/communityAvatarRibbons';
import { AvatarArtwork } from '../../web/src/components/AvatarArtwork';
import {
  communityAvatar,
  type CommunityFrame,
  createCommunityMotion,
  ringPath,
} from '../../web/src/components/communityAvatarMotion';

const states = ['idle', 'thinking', 'working', 'attention', 'done', 'error'] as const;
test('all forty community characters retain their native paths and finite expression geometry', () => {
  assert.equal(AVATAR_THEMES.length, 47);
  assert.deepEqual(
    COMMUNITY_AVATAR_PACKS.map((pack) => pack.themes.length),
    [22, 18],
  );
  const bodies = new Set<string>();
  for (const pack of COMMUNITY_AVATAR_PACKS)
    for (const theme of pack.themes) {
      const id = theme.id as CommunityAvatarTheme;
      assert.equal(avatarTheme(id), id);
      const avatar = communityAvatar(id);
      bodies.add(avatar.shape.body.path);
      for (const state of states) {
        const rings = avatar.pose(state);
        assert.equal(rings.length, 2);
        assert(
          rings.every(
            (ring) =>
              ring.length === 48 &&
              ring.every((point) => point.length === 2 && point.every(Number.isFinite)),
          ),
        );
        const svg = renderToStaticMarkup(
          React.createElement(AvatarArtwork, {
            theme: id,
            color: '#123456',
            faceMotion: { state, sustain: false, animate: false },
          }),
        );
        assert(svg.includes(ringPath(rings[0])));
        assert.match(svg, /clip-path="url\(#/);
        assert.match(svg, /#123456/);
        assert.doesNotMatch(svg, /<image|<foreignObject|<script|href=|https?:/);
      }
    }
  assert.equal(bodies.size, 40);
  assert.equal(avatarTheme('open-avatar-made-up'), 'colorful');
});
test('native rings pass through intermediate geometry and settle exactly for task outcomes', () => {
  for (const theme of ['open-avatar-cat', 'grokbot-leaf'] as const)
    for (const state of ['done', 'error'] as const) {
      const avatar = communityAvatar(theme);
      let frame = avatar.pose('working');
      const animation = createCommunityMotion(
        avatar,
        { state: 'working', sustain: true },
        (next) => {
          frame = next;
        },
      );
      animation.set({ state, sustain: false });
      animation.frame(100, false);
      if (state === 'done' || theme === 'grokbot-leaf')
        assert.notDeepEqual(frame, avatar.pose(state));
      assert.equal(animation.frame(500, false), false);
      assert.deepEqual(frame, avatar.pose(state));
      animation.set({ state: 'working', sustain: true });
      assert.equal(animation.frame(20, true), false);
      assert.deepEqual(frame, avatar.pose('working'));
    }
});

test('retargeting during a blink preserves the displayed rings before easing to the outcome', () => {
  const height = (ring: number[][]) =>
    Math.max(...ring.map((p) => p[1])) - Math.min(...ring.map((p) => p[1]));
  for (const theme of ['open-avatar-cat', 'grokbot-bean', 'grokbot-leaf'] as const) {
    for (const state of ['done', 'error', 'attention'] as const) {
      const avatar = communityAvatar(theme);
      let visible = avatar.pose('working');
      const animation = createCommunityMotion(
        avatar,
        { state: 'working', sustain: true },
        (rings) => {
          visible = rings;
        },
      );
      const halfway = avatar.blinkSlot('working') - avatar.blinkDuration / 2;
      for (let elapsed = 0; elapsed < halfway;) {
        const delta = Math.min(30, halfway - elapsed);
        animation.frame(delta, false);
        elapsed += delta;
      }
      const blinking = visible;
      const native = avatar.pose('working', Math.floor(halfway / avatar.cadence('working')));
      assert(
        Math.abs(height(blinking[0]) / height(native[0]) - 0.04) < 0.0001,
        'blink applies once',
      );
      animation.set({ state, sustain: state === 'attention' });
      animation.frame(0, false);
      assert.deepEqual(
        visible,
        blinking,
        `${theme} ${state}: first frame preserves blink and gaze`,
      );
      animation.frame(100, false);
      assert.notDeepEqual(visible, blinking);
      if (state !== 'attention') {
        assert.equal(animation.frame(500, false), false);
        assert.deepEqual(visible, avatar.pose(state));
      }
      animation.frame(0, true);
      assert.deepEqual(visible, avatar.pose(state));
    }
  }
});

test('native work sweeps repeat independently of GrokBot’s one-time face turn', () => {
  for (const theme of ['grokbot-bean', 'grokbot-blob', 'open-avatar-cat'] as const) {
    const avatar = communityAvatar(theme);
    let shown!: CommunityFrame;
    const motion = createCommunityMotion(
      avatar,
      { state: 'working', sustain: true },
      (_rings, frame) => {
        shown = frame;
      },
    );
    motion.frame(600, false);
    if (avatar.packId === 'grokbot') {
      assert.equal(shown.hiddenEyes, 3, 'both eyes have moved behind the silhouette');
      assert.equal(shown.clipTransform.includes('0.5500'), theme === 'grokbot-bean');
    } else {
      assert.match(shown.bodyTransform, /rotate\(/);
      assert.equal(shown.hiddenEyes, 0);
    }
    assert.equal(shown.ribbonTime, null, 'the first work sweep starts at 1.2–2.4 seconds');
    motion.frame(1850, false);
    assert.equal(shown.hiddenEyes, 0);
    assert.equal(shown.clipTransform, '');
    assert.equal(shown.ribbonTime, 2.45);
    motion.frame(2500, false);
    assert.equal(shown.ribbonTime, null, 'rest between sweeps');
    let repeated = false;
    for (let t = 0; t < 7000; t += 80) {
      motion.frame(80, false);
      assert.equal(shown.hiddenEyes, 0, 'the head turn does not repeat');
      repeated ||= shown.ribbonTime !== null;
    }
    assert.equal(repeated, true);
    motion.frame(0, true);
    assert.equal(shown.ribbonTime, null);
    assert.equal(shown.bodyTransform, '');
    motion.set({ state: 'done', sustain: false });
    motion.frame(500, false);
    assert.equal(shown.ribbonTime, null);
  }
});

test('two native source lanes retain their own geometry, layer and color ramps', () => {
  for (const pack of COMMUNITY_AVATAR_PACKS) {
    for (const theme of pack.themes) {
      const { definition } = communityAvatar(theme.id as CommunityAvatarTheme);
      let sawBothLayers = false,
        sawBothLanes = false;
      for (let tick = 0; tick < 12; tick++) {
        const segments = workingRibbonSegments(definition, 2.4 + tick * 0.05, '#348bc9');
        sawBothLanes ||= new Set(segments.map((s) => s.lane)).size === 2;
        sawBothLayers ||= new Set(segments.map((s) => s.shape.front)).size === 2;
        for (const { lane, shape } of segments) {
          assert(lane === 0 || lane === 1);
          assert(shape.d.startsWith('M') && !shape.d.includes('NaN'));
          assert.equal(shape.gradient.stops.length, 3);
        }
      }
      assert(sawBothLanes && sawBothLayers, theme.id);
    }
  }
});

test('the OpenMausBot palette keeps the same native working gesture and continuous tail colors', () => {
  const avatar = communityAvatar('open-avatar-cat');
  const native = workingRibbonSegments(avatar.definition, 2.45, '#1487ed');
  const comets = workingRibbonSegments(
    avatar.definition,
    2.45,
    '#1487ed',
    'openmausbot',
    avatar.seed,
  );
  assert.deepEqual(
    comets.map(({ shape, lane }) => [shape.d, shape.front, lane]),
    native.map(({ shape, lane }) => [shape.d, shape.front, lane]),
  );
  assert.notDeepEqual(
    comets.map((s) => s.stops),
    native.map((s) => s.stops),
  );
  for (let i = 1; i < comets.length; i++)
    if (comets[i].lane === comets[i - 1].lane)
      assert.equal(comets[i - 1].stops[2], comets[i].stops[0]);
});
