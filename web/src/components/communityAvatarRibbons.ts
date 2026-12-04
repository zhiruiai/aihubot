import { avatarFrame, type AvatarDefinition, type FrameShape } from 'open-bot-avatar';

import type { AvatarFaceMotion } from './avatarFaceMotion';
import { openMausCometStops } from './openMausComets';

type Ribbon = Extract<FrameShape, { kind: 'ribbon' }>;
type RibbonSegment = { shape: Ribbon; lane: number; stops: string[] };

// Public frames list ribbon pieces in paint order. Their keys retain the source
// order along each lane; adjoining gradient endpoints are the same sample.
export function workingRibbonSegments(
  definition: AvatarDefinition,
  time: number,
  color: string,
  style?: AvatarFaceMotion['ribbonStyle'],
  seed = 0,
): RibbonSegment[] {
  const frame = avatarFrame(definition, {
    state: 'working',
    time,
    stateAge: time,
    color,
    depth: 0,
  });
  const ribbons = frame.shapes
    .filter((part): part is Ribbon => part.kind === 'ribbon')
    .sort((a, b) => Number(a.key.slice(7)) - Number(b.key.slice(7)));
  const segments: RibbonSegment[] = [];
  const lengths = [0, 0];
  let lane = 0;
  for (const [i, shape] of ribbons.entries()) {
    const { gradient } = shape;
    const previous = ribbons[i - 1]?.gradient;
    if (previous && Math.hypot(gradient.x1 - previous.x2, gradient.y1 - previous.y2) > 0.02) lane++;
    if (lane > 1) break;
    lengths[lane] += Math.hypot(gradient.x2 - gradient.x1, gradient.y2 - gradient.y1);
    segments.push({ shape, lane, stops: gradient.stops });
  }
  if (style === 'openmausbot') {
    // The public SVG frame exposes each segment’s gradient endpoints in paint
    // coordinates. Follow the same tail-to-head color ramp over their lengths.
    const walked = [0, 0];
    for (const segment of segments) {
      const { gradient } = segment.shape,
        { lane } = segment;
      const full = lengths[lane] || 1;
      const from = walked[lane] / full;
      const length = Math.hypot(gradient.x2 - gradient.x1, gradient.y2 - gradient.y1);
      walked[lane] += length;
      const to = walked[lane] / full;
      const stops = openMausCometStops(seed, lane, [from, to]);
      segment.stops = length <= 0.010001 ? [stops[1], stops[1], stops[1]] : stops;
    }
  }
  return segments;
}

const ns = 'http://www.w3.org/2000/svg';

export function createRibbonLayers(back: SVGGElement, front: SVGGElement, id: string) {
  const nodes = [back, front].map((parent) => ({
    parent,
    pieces: [] as {
      path: SVGPathElement;
      gradient: SVGLinearGradientElement;
      stops: SVGStopElement[];
    }[],
  }));
  function draw(segments: RibbonSegment[]) {
    const used = [0, 0];
    for (const { shape, lane, stops } of segments) {
      const layer = Number(shape.front);
      const { parent, pieces } = nodes[layer];
      const index = used[layer]++;
      let entry = pieces[index];
      if (!entry) {
        const gradient = document.createElementNS(ns, 'linearGradient');
        gradient.id = `${id}-${layer}-${index}`;
        gradient.setAttribute('gradientUnits', 'userSpaceOnUse');
        const stops = [0, 0.5, 1].map((offset) => {
          const stop = document.createElementNS(ns, 'stop');
          stop.setAttribute('offset', String(offset));
          gradient.append(stop);
          return stop;
        });
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('fill', `url(#${gradient.id})`);
        parent.append(gradient, path);
        entry = pieces[index] = { path, gradient, stops };
      }
      entry.path.removeAttribute('display');
      entry.path.setAttribute('data-avatar-orbit-trail', String(lane));
      entry.path.setAttribute('d', shape.d);
      for (const key of ['x1', 'y1', 'x2', 'y2'] as const)
        entry.gradient.setAttribute(key, String(shape.gradient[key]));
      entry.stops.forEach((stop, i) => stop.setAttribute('stop-color', stops[i]));
    }
    nodes.forEach(({ parent, pieces }, layer) => {
      const count = used[layer];
      parent.setAttribute('visibility', count ? 'visible' : 'hidden');
      for (let i = count; i < pieces.length; i++) pieces[i].path.setAttribute('display', 'none');
    });
  }
  return { draw, dispose: () => nodes.forEach(({ parent }) => parent.replaceChildren()) };
}
