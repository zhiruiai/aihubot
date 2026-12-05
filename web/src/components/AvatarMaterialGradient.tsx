import type { BotAgent } from '../../../shared/types';

import { AvatarSurfacePaint, isSurfaceMaterial } from './AvatarSurfacePaint';

export type AvatarFinish = Pick<BotAgent, 'avatarMaterial' | 'avatarBodyColor' | 'avatarEyeColor'>;

export function tint(hex: string, amount: number, toward = amount < 0 ? '#000000' : '#FFFFFF') {
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16);
    const target = parseInt(toward.slice(start, start + 2), 16);
    return Math.round(value + (target - value) * Math.abs(amount))
      .toString(16)
      .padStart(2, '0');
  });
  return '#' + channels.join('');
}

const finishes = {
  matte: [
    [0, 0.22],
    [0.6, 0],
    [1, -0.18],
  ],
  gloss: [
    [0, 0.66],
    [0.34, 0.16],
    [0.48, 0],
    [0.52, -0.14],
    [1, -0.34],
  ],
  glass: [
    [0, 0.76],
    [0.35, 0.25],
    [0.6, 0, 0.82],
    [0.8, -0.12, 0.94],
    [1, 0.48],
  ],
  metal: [
    [0, 0.54],
    [0.25, -0.28],
    [0.44, 0.22],
    [0.49, 0.86],
    [0.55, -0.14],
    [0.78, -0.42],
    [1, 0.38],
  ],
  ceramic: [
    [0, 0.96],
    [0.075, 0.9],
    [0.16, 0.34],
    [0.45, 0.15],
    [0.8, -0.06],
    [1, -0.28],
  ],
  pearl: [
    [0, -0.2],
    [0.23, 0.54, 1, '#E6C7F8'],
    [0.46, 0.78, 1, '#FFF3DC'],
    [0.69, 0.48, 1, '#A5E6E5'],
    [0.87, 0.12],
    [1, -0.12],
  ],
  chrome: [
    [0, 0.91],
    [0.27, 0.29],
    [0.57, -0.16],
    [0.8, -0.62],
    [1, 0.21],
  ],
  crystal: [
    [0, 0.78],
    [0.35, 0.05],
    [0.62, -0.21],
    [0.87, -0.48],
    [1, 0.44],
  ],
  enamel: [
    [0, 0.49],
    [0.26, 0.15],
    [0.56, -0.03],
    [0.84, -0.48],
    [0.95, -0.6],
    [1, 0.12],
  ],
  obsidian: [
    [0, 0.32, 1, '#a8afd4'],
    [0.22, -0.51],
    [0.53, -0.82],
    [0.75, -0.9],
    [0.94, -0.59],
    [1, 0.13, 1, '#c8c0d7'],
  ],
  satin: [
    [0, -0.2],
    [0.19, 0.26],
    [0.35, 0.74, 1, '#fff1e3'],
    [0.49, 0.13],
    [0.65, -0.22],
    [0.83, -0.47],
    [1, 0.24],
  ],
  holographic: [
    [0, 0.78, 1, '#c0fcfa'],
    [0.22, 0.4, 1, '#bd8aef'],
    [0.43, 0.08],
    [0.59, 0.67, 1, '#ffe2ae'],
    [0.75, 0.61, 1, '#96e9e4'],
    [0.93, -0.42],
    [1, 0.43],
  ],
} as const;

export function AvatarMaterialGradient({
  id,
  material,
  color,
}: {
  id: string;
  material: NonNullable<AvatarFinish['avatarMaterial']>;
  color: string;
}) {
  const stops: readonly (readonly [
    offset: number,
    mix: number,
    opacity?: number,
    toward?: string,
  ])[] = finishes[material];
  const colors = stops.map(([offset, mix, opacity, toward]) => (
    <stop
      key={offset}
      offset={offset}
      stopColor={mix ? tint(color, mix, toward) : color}
      stopOpacity={opacity}
    />
  ));
  if (isSurfaceMaterial(material)) {
    return (
      <>
        <radialGradient id={`${id}-volume`} cx="33%" cy="28%" r="76%">
          {colors}
        </radialGradient>
        <AvatarSurfacePaint id={id} material={material} />
      </>
    );
  }
  return material === 'matte' || material === 'ceramic' ? (
    <radialGradient id={id} cx="29%" cy="22%" r="86%">
      {colors}
    </radialGradient>
  ) : (
    <linearGradient
      id={id}
      x1="0%"
      y1={material === 'pearl' ? '100%' : '0%'}
      x2={material === 'metal' ? '0%' : '100%'}
      y2={material === 'pearl' ? '0%' : '100%'}
    >
      {colors}
    </linearGradient>
  );
}
