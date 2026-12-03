import type { BotAgent } from '../../../shared/types';

export type AvatarFinish = Pick<BotAgent, 'avatarMaterial' | 'avatarEyeColor'>;

function tint(hex: string, amount: number, toward = amount < 0 ? '#000000' : '#FFFFFF') {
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
