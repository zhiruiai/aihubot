import type { BotAgent } from '../../../shared/types';

export type AvatarFinish = Pick<BotAgent, 'avatarMaterial' | 'avatarEyeColor'>;

function tint(hex: string, amount: number) {
  const target = amount < 0 ? 0 : 255;
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16);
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
  const stops: readonly (readonly [number, number, number?])[] = finishes[material];
  const colors = stops.map(([offset, mix, opacity]) => (
    <stop
      key={offset}
      offset={offset}
      stopColor={mix ? tint(color, mix) : color}
      stopOpacity={opacity}
    />
  ));
  return material === 'matte' ? (
    <radialGradient id={id} cx="29%" cy="22%" r="86%">
      {colors}
    </radialGradient>
  ) : (
    <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
      {colors}
    </linearGradient>
  );
}
