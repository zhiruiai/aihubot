import assert from 'node:assert/strict';
import test from 'node:test';
import { openMausCometStops } from '../../web/src/components/openMausComets';

test('OpenMausBot palette rotation and fragment samples match its pinned renderer', () => {
  assert.deepEqual(openMausCometStops(0, 0, [0, 1]), ['#facc15', '#fb923c', '#ec4899']);
  assert.deepEqual(openMausCometStops(0, 1, [0, 1]), ['#34d399', '#22d3ee', '#60a5fa']);
  assert.deepEqual(openMausCometStops(1, 0, [0.25, 0.75]), ['#f8694d', '#f43f5e', '#e743a7']);
  for (const seed of [0, 13, 0xdeadbeef]) {
    for (let lane = 0; lane < 9; lane++) {
      const tail = openMausCometStops(seed, lane, [0, 0.45]);
      const head = openMausCometStops(seed, lane, [0.45, 1]);
      assert.equal(tail[2], head[0]);
      assert.deepEqual(tail, openMausCometStops(seed, lane + 9, [0, 0.45]));
    }
  }
});
