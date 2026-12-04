// Adapted from OpenMausBot's rainbow comet palette in render.ts at b73c43d.
// See /licenses/openmausbot-avatar.txt for the upstream notices.
const runs = [
  [0xa855f7, 0x6366f1, 0x38bdf8],
  [0x22d3ee, 0x34d399, 0xa3e635],
  [0xfb923c, 0xf43f5e, 0xd946ef],
  [0x818cf8, 0xc084fc, 0xf472b6],
  [0xfacc15, 0xfb923c, 0xec4899],
  [0x34d399, 0x22d3ee, 0x60a5fa],
];

function paletteTurn(seed: number): number {
  let hash = seed ^ Math.imul(500, 0x9e3779b1);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  const fraction = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  return Math.floor(fraction * runs.length);
}

function sample(run: number[], position: number): string {
  const t = Math.min(1, Math.max(0, position)) * 2;
  const index = Math.min(Math.floor(t), 1);
  const start = run[index];
  const end = run[index + 1];
  const fraction = t - index;
  let rgb = 0;
  for (const shift of [16, 8, 0]) {
    const from = (start >>> shift) & 255;
    const to = (end >>> shift) & 255;
    rgb |= Math.round(from + (to - from) * fraction) << shift;
  }
  return '#' + rgb.toString(16).padStart(6, '0');
}

/** The same colour is sampled at the shared endpoint of adjoining ribbon fragments. */
export function openMausCometStops(
  seed: number,
  ribbon: number,
  [from, to]: readonly [number, number],
): [string, string, string] {
  const run = runs[((ribbon % 9) + paletteTurn(seed)) % runs.length];
  return [sample(run, from), sample(run, (from + to) / 2), sample(run, to)];
}
