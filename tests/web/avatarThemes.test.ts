import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { AVATAR_MATERIALS } from '../../shared/types';
import {
  AVATAR_SHAPES,
  AVATAR_THEMES,
  ORIGINAL_AVATAR_THEMES,
  BUILTIN_AVATAR_THEMES,
  avatarColor,
  avatarShape,
  avatarTheme,
} from '../../web/src/avatarThemes';
import { APPEARANCE_STORAGE_KEY, createAppearanceStore } from '../../web/src/appearance';
import { AvatarArtwork } from '../../web/src/components/AvatarArtwork';
import { displayAvatarColor } from '../../shared/avatar-palette';

test('existing device preferences preserve page appearance when selecting an avatar theme', () => {
  let raw = JSON.stringify({ version: 1, theme: 'dark', accent: 'neutral', spellCheck: false });
  const events = new EventTarget();
  const storage = {
    getItem: () => raw,
    setItem: (_key: string, value: string) => {
      raw = value;
    },
  };
  const store = createAppearanceStore({ storage, storageEvents: events });
  try {
    assert.equal(store.getSnapshot().avatarTheme, 'colorful');
    store.update({ avatarTheme: 'pandas' });
    assert.deepEqual(JSON.parse(raw), {
      version: 1,
      theme: 'dark',
      accent: 'neutral',
      font: 'alibaba',
      spellCheck: false,
      avatarTheme: 'pandas',
    });
    const reopened = createAppearanceStore({ storage });
    assert.equal(reopened.getSnapshot().avatarTheme, 'pandas');
    reopened.dispose();
    raw = JSON.stringify({ ...JSON.parse(raw), avatarTheme: 'dinosaurs' });
    events.dispatchEvent(
      Object.assign(new Event('storage'), { key: APPEARANCE_STORAGE_KEY, storageArea: storage }),
    );
    assert.equal(store.getSnapshot().avatarTheme, 'dinosaurs');
    const before = store.getSnapshot();
    store.update({ avatarTheme: 'invalid' } as any);
    assert.equal(store.getSnapshot(), before);
    store.update({ theme: 'light' });
    assert.equal(store.getSnapshot().avatarTheme, 'dinosaurs');
    for (const theme of AVATAR_THEMES) {
      store.update({ avatarTheme: theme });
      const loaded = createAppearanceStore({ storage });
      assert.equal(loaded.getSnapshot().avatarTheme, theme);
      assert.equal(loaded.getSnapshot().theme, 'light');
      loaded.dispose();
    }
  } finally {
    store.dispose();
  }
});

test('the original SVG families contain six distinct forms and safe Bot colors without external content', async () => {
  const images = new Set<string>();
  for (const theme of ORIGINAL_AVATAR_THEMES)
    for (const shape of AVATAR_SHAPES) {
      const svg = renderToStaticMarkup(
        React.createElement(AvatarArtwork, { theme, shape, color: '#123456', size: 512 }),
      );
      assert.match(svg, new RegExp(`data-avatar-theme="${theme}"`));
      assert.match(svg, new RegExp(`data-avatar-shape="${shape}"`));
      assert.match(svg, /#123456/);
      assert.doesNotMatch(svg, /<image|<foreignObject|<script|<filter|href=|url\(/);
      images.add(svg.replace(/^<svg[^>]*>/, ''));
      const png = await sharp(`web/public/avatars/${theme}/${shape}.png`).metadata();
      assert.equal(png.width, 512);
      assert.equal(png.height, 512);
      const exported = await readFile(`web/public/avatars/${theme}/${shape}.svg`, 'utf8');
      assert.match(exported, new RegExp(`data-avatar-theme="${theme}"`));
      const source = await readFile(`mobile/assets/avatars/${theme}/${shape}.svg`, 'utf8');
      assert.equal(
        source.replace(/#[a-f\d]{6}/gi, (color) => displayAvatarColor(color)),
        exported,
      );
    }
  assert.equal(images.size, 30);
  assert.equal(avatarTheme(undefined), 'colorful');
  assert.equal(avatarTheme({ toString: () => 'pandas' }), 'colorful');
  assert.equal(avatarShape('https://untrusted.test'), 'orb');
  assert.equal(avatarColor('url(https://untrusted.test)'), '#1084FE');
  assert.equal(avatarColor('#A1B2C3'), '#A1B2C3');
});

test('material and eye color render independently in every vector family, including working faces', async () => {
  const eye = '#ce6641';
  for (const theme of [...BUILTIN_AVATAR_THEMES, 'grokbot-leaf', 'open-avatar-sprout'] as const) {
    const defaults = { theme, color: '#338899', size: 64 };
    const render = (props: Partial<React.ComponentProps<typeof AvatarArtwork>>) =>
      renderToStaticMarkup(React.createElement(AvatarArtwork, { ...defaults, ...props }));
    const raster = (svg: string) => sharp(Buffer.from(svg)).raw().toBuffer();
    const standard = render({});
    assert.equal(
      render({ avatarEyeColor: 'url(https://invalid.test)', avatarMaterial: null }),
      standard,
    );
    const eyes = render({ avatarEyeColor: eye });
    assert.match(eyes, /fill="#ce6641"/);
    assert.doesNotMatch(eyes, /Gradient/);
    const colors = [await raster(eyes)];
    for (const material of AVATAR_MATERIALS) {
      const svg = render({ avatarMaterial: material, avatarEyeColor: eye });
      const id = (svg.match(/<pattern id="([^"]+)"/) ??
        svg.match(/<(?:linear|radial)Gradient id="([^"]+)"/))?.[1];
      assert.ok(
        id && svg.includes(`fill="url(#${id})"`),
        `${theme}: material is applied to the body`,
      );
      const pixels = await raster(svg);
      assert.ok(
        colors.every((other) => !pixels.equals(other)),
        `${theme}: ${material} changes rendered pixels`,
      );
      colors.push(pixels);
      const working = render({
        avatarMaterial: material,
        avatarEyeColor: eye,
        faceMotion: { state: 'working', sustain: true },
      });
      assert.match(working, /data-avatar-expression="working"/);
      assert.ok(working.includes(`fill="${eye}"`), theme);
    }
    assert.equal(render({ avatarMaterial: null, avatarEyeColor: null }), standard);
  }
});

test('exact body colors and dimensional reflections survive at sidebar size', async () => {
  const size = 24;
  const color = '#7e22ce';
  for (const theme of ['classic', 'grokbot-leaf', 'companions'] as const) {
    const svg = renderToStaticMarkup(
      React.createElement(AvatarArtwork, {
        theme,
        size,
        avatarBodyColor: color,
      }),
    );
    assert.ok(svg.includes(`fill="${color}"`), theme);
  }

  for (const base of [color, '#000000', '#ffffff']) {
    const rendered: Buffer[] = [];
    for (const material of [
      'chrome',
      'crystal',
      'enamel',
      'obsidian',
      'satin',
      'holographic',
    ] as const) {
      const svg = renderToStaticMarkup(
        React.createElement(AvatarArtwork, {
          theme: 'classic',
          size,
          avatarBodyColor: base,
          avatarMaterial: material,
        }),
      );
      const pixels = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
      const tones = new Set<number>();
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] === 255)
          tones.add(Math.round((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 12));
      }
      assert.ok(tones.size > 7, `${base} ${material}: shading survives downsampling`);
      assert.ok(rendered.every((other) => !other.equals(pixels)));
      rendered.push(pixels);
    }
  }
});

test('actual appearance chooser changes every Avatar while uploaded images keep precedence', async () => {
  const bundle = await build({
    stdin: {
      contents:
        "export { useAvatarAppearance } from './web/src/avatarAppearance'; export { Avatar, GroupAvatar } from './web/src/components/Avatar'; export { AppearanceSettings } from './web/src/components/AppearanceSettings';",
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react/*'],
    loader: { '.css': 'empty' },
  });
  const require = createRequire(import.meta.url);
  const values = new Map<string, string>();
  const window = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    location: { pathname: '/', search: '' },
  });
  const hooks = {
    ...React,
    useContext: () => null,
    useRef: (value: unknown) => ({ current: value }),
    useEffect: () => {},
    useState: (value: unknown) => [typeof value === 'function' ? value() : value, () => {}],
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  };
  const module = { exports: {} as any };
  runInNewContext(bundle.outputFiles[0].text, {
    module,
    exports: module.exports,
    window,
    document: { documentElement: { dataset: {}, style: {} } },
    require: (name: string) => (name === 'react' ? hooks : require(name)),
  });
  const all = (node: any): any[] =>
    !node || typeof node !== 'object'
      ? []
      : Array.isArray(node)
        ? node.flatMap(all)
        : [
            node,
            ...all(
              typeof node.type === 'function' && node.type.name === 'AvatarThemeChoices'
                ? node.type(node.props)
                : node.props?.children,
            ),
          ];
  const controls = all(module.exports.AppearanceSettings({})).filter(
    (node) => node.props?.['data-theme-choice'],
  );
  assert.equal(controls.length, BUILTIN_AVATAR_THEMES.length);
  const legacy = { avatar: 'orb', color: '#8b5cf6' };
  const live = (body?: string) =>
    renderToStaticMarkup(
      module.exports.Avatar({
        agent: { ...legacy, avatarBodyColor: body },
      }),
    );
  const { updateAvatar } = module.exports.useAvatarAppearance();
  updateAvatar({ avatarTheme: 'classic', avatarBodyColor: '#17abcd' });
  assert.match(live(), /data-avatar-theme="classic"/);
  assert.ok(live().includes('fill="#15589f"')); // Legacy blue tinted by the classic preset.
  assert.ok(live('#8b5cf6').includes('fill="#8b5cf6"'));
  updateAvatar({
    customAvatarTheme: {
      name: 'Studio',
      motif: 'companions',
      colors: ['#129dba', '#654321', '#829404'],
      badge: 'none',
      backdrop: 'plain',
    },
    useCustomAvatarTheme: true,
  });
  assert.match(live(), /data-avatar-theme="companions"/);
  assert.ok(live().includes('fill="#1084FE"'));
  assert.ok(live('#8b5cf6').includes('fill="#8b5cf6"'));
  updateAvatar({ useCustomAvatarTheme: false });
  const one = {
    id: 'a',
    avatar: 'orb',
    color: '#123456',
    avatarMaterial: 'glass',
    avatarEyeColor: '#a1bbcc',
  };
  const two = {
    id: 'b',
    avatar: 'leaf',
    color: '#654321',
    avatarMaterial: 'matte',
    avatarEyeColor: '#f3a577',
  };
  for (const theme of ['dinosaurs', 'chicks', 'elephants'] as const) {
    controls.find((node) => node.props['data-theme-choice'] === theme).props.onClick();
    for (const agent of [one, two]) {
      const markup = renderToStaticMarkup(module.exports.Avatar({ agent }));
      assert.match(markup, new RegExp(`data-avatar-theme="${theme}"`));
      assert.match(markup, new RegExp(agent.color));
      assert.ok(markup.includes(`fill="${agent.avatarEyeColor}"`));
      assert.ok(markup.includes(`data-avatar-material="${agent.avatarMaterial}"`));
    }
    assert.equal(JSON.parse(values.get(APPEARANCE_STORAGE_KEY)!).avatarTheme, theme);
  }
  const uploaded = renderToStaticMarkup(
    module.exports.Avatar({
      agent: { ...one, avatarImageId: '11111111-1111-4111-8111-111111111111' },
    }),
  );
  assert.match(uploaded, /<img/);
  assert.doesNotMatch(uploaded, /<svg/);
  const hidden = all(module.exports.AppearanceSettings({ active: false })).filter(
    (node) => node.props?.['data-theme-choice'],
  );
  hidden[0].props.onClick();
  assert.equal(JSON.parse(values.get(APPEARANCE_STORAGE_KEY)!).avatarTheme, 'elephants');
});
