const tau = Math.PI * 2;
// Open Bot Avatar seeds each character from its definition id (FNV-1a).
export function characterSeed(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return hash >>> 0;
}

// Flutter Curves.easeInOutCubic is the cubic Bézier (.645,.045,.355,1).
// Solve its horizontal component; only the 1.2 s entry gesture uses it.
function spinEase(progress: number) {
  let lo = 0,
    hi = 1;
  const bezier = (a: number, b: number, t: number) =>
    3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  for (let i = 0; i < 12; i++) {
    const t = (lo + hi) / 2;
    if (bezier(0.645, 0.355, t) < progress) lo = t;
    else hi = t;
  }
  return bezier(0.045, 1, (lo + hi) / 2);
}

export function grokEntryTurn(milliseconds: number) {
  return milliseconds > 0 && milliseconds < 1200 ? tau * spinEase(milliseconds / 1200) : 0;
}

// GrokBot's projectEye (BSD-3-Clause). Rings are already expressed in the
// normalized viewBox with each shape's eye scale applied around its centroid.
export function projectTurningEye(centerX: number, originX: number, radius: number, turn: number) {
  const base = Math.asin(Math.max(-1, Math.min(1, (centerX - originX) / Math.max(radius, 1))));
  const longitude = base + turn;
  const depth = Math.cos(longitude);
  return {
    centerX: originX + radius * Math.sin(longitude),
    scaleX: Math.min(2.4, Math.max(0.02, depth / Math.max(Math.cos(base), 0.02))),
    visible: depth > 0.02,
  };
}
