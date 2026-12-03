'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const worker = resolve(__dirname, '../../../server/workers/lunar-review-worker/index.ts');
const options = { skip: process.env.OPENBOT_BROWSER_TEST !== '1', timeout: 60_000 };

function run(input) {
  return spawnSync(process.execPath, ['--import', 'tsx', worker], {
    input: JSON.stringify({ language: 'en', ...input }),
    encoding: 'utf8',
    timeout: 55_000,
    maxBuffer: 4 * 1024 * 1024,
  });
}

function completed(image, video) {
  const proc = run({ image, video });
  assert.equal(proc.status, 0, proc.error?.message || proc.stderr || proc.stdout.slice(0, 100));
  const result = JSON.parse(proc.stdout);
  assert.ok(Buffer.from(result.image, 'base64').subarray(1, 4).equals(Buffer.from('PNG')));
  assert.ok(['video/mp4', 'video/webm'].includes(result.videoMime));
  assert.ok(Buffer.from(result.video, 'base64').length > 1024);
  const { image: still, video: clip } = result.report;
  assert.ok(still.after.right > 0.9 && still.after.left < 0.1);
  assert.equal(clip.sampledFrames, 9);
  assert.equal(clip.after.length, 9);
  assert.ok(clip.after[0].right > 0.9 && clip.after[0].left < 0.1);
  assert.ok(clip.after.at(-1).fraction > 0.9);
  return result.report;
}

function checkedSimulation(audit) {
  assert.equal(audit.source, 'phase-simulation');
  assert.equal(audit.outcome, 'passed');
  assert.deepEqual(audit.reasons, []);
  assert.equal(Object.hasOwn(audit, 'before'), false);
}

test('a generated image supplies the surface for a verified phase animation', options, () => {
  const darkPixel = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  const report = completed(darkPixel, null);
  assert.equal(report.image.source, 'image-model');
  assert.equal(report.image.outcome, 'repaired');
  assert.ok(report.image.before);
  checkedSimulation(report.video);
});

test('two explicitly missing sources produce measured static and moving diagrams', options, () => {
  const report = completed(null, null);
  checkedSimulation(report.image);
  checkedSimulation(report.video);
});

test('a missing still image does not replace an available video draft', options, () => {
  const source = readFileSync(
    resolve(__dirname, '../../../server/api/tests/media_support/unlit-moon.mp4'),
  );
  const report = completed(null, source.toString('base64'));
  checkedSimulation(report.image);
  assert.equal(report.video.source, 'video-model');
  assert.equal(report.video.outcome, 'repaired');
  assert.equal(report.video.before.length, 9);
});

test('absent or malformed source fields cannot authorize a simulation', options, () => {
  for (const input of [
    { video: null },
    { image: null },
    { image: '', video: null },
    { image: null, video: false },
  ]) {
    const result = run(input);
    assert.equal(result.status, 1);
    assert.deepEqual(JSON.parse(result.stdout), { error: 'LUNAR_REVIEW_FAILED' });
  }
});

test('waxing gibbous near full has a distinct label and never displays 100%', async () => {
  const { chromium } = require('playwright-core');
  const makeSlides = require('../../../server/workers/lunar-review-worker/slides.cjs');
  const browser = await chromium.launch(
    process.env.OPENBOT_BROWSER_EXECUTABLE
      ? { executablePath: process.env.OPENBOT_BROWSER_EXECUTABLE, headless: true }
      : { channel: 'chrome', headless: true },
  );
  try {
    const page = await browser.newPage();
    const labels = await page.evaluate(
      '(' +
        ((factory) => {
          const lesson = factory(false);
          const recorded = [];
          globalThis.CanvasRenderingContext2D.prototype.fillText = (label) => recorded.push(label);
          return [0, 0.97, 1].map((phase) => {
            recorded.length = 0;
            lesson.draw(lesson.surface, null, phase, true, true);
            return recorded.slice();
          });
        }).toString() +
        ')(' +
        makeSlides.toString() +
        ')',
    );
    assert.ok(labels[0].includes('上弦月') && labels[0].includes('50%'));
    assert.ok(
      labels[1].includes('盈凸月') && labels[1].includes('>99%') && !labels[1].includes('100%'),
    );
    assert.ok(labels[2].includes('满月') && labels[2].includes('100%'));
  } finally {
    await browser.close();
  }
});
