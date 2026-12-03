'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const photometry = require('../../../server/workers/lunar-review-worker/photometry.cjs');

const meter = photometry();
const size = 120;
function disc(lit) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x);
      const v = lit(x, y) ? 215 : 23;
      data.set([v, v, v, 255], i);
    }
  }
  return data;
}

test('an upper quarter requires a lit right half, even when total brightness is correct', () => {
  const good = meter.measure(
    disc((x) => x >= 60),
    size,
    0,
  );
  const reversed = meter.measure(
    disc((x) => x < 60),
    size,
    0,
  );
  assert.equal(reversed.fraction, good.fraction);
  assert.deepEqual(meter.failures([good]), []);
  assert.ok(meter.failures([reversed]).includes('quarter_orientation'));
});

test('a sequence of full moons fails even if every frame decodes successfully', () => {
  const moon = disc(() => true);
  assert.ok(
    meter
      .failures(meter.times.map((t) => meter.measure(moon, size, t)))
      .includes('full_moon_transition'),
  );
});

test('monotonic bright area alone cannot pass the terminator-shape check', () => {
  const bands = disc((x, y) => (x + y) % 4 !== 0);
  const result = meter.measure(bands, size, 0.5);
  assert.ok(meter.failures([result]).includes('terminator_shape'));
});
