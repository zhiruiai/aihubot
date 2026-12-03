import { chromium } from 'playwright-core';
import renderer from './browser.cjs';

// The only input is the generated media. The page has no accounts, network or filesystem access.
async function readRequest() {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    total += chunk.length;
    if (total > 28 * 1024 * 1024) throw Error('Invalid request size');
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (
    !input ||
    ![input.image, input.video].every(
      (v) => v === null || (typeof v === 'string' && v.length > 0),
    ) ||
    !['zh-CN', 'en'].includes(input.language)
  )
    throw Error('Invalid review request');
  return { image: input.image, video: input.video, language: input.language };
}

async function run() {
  const input = await readRequest();
  const executablePath = process.env.OPENBOT_BROWSER_EXECUTABLE;
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    headless: true,
    chromiumSandbox: true,
    args: ['--disable-background-networking', '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const page = await browser.newPage({
      offline: true,
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    await page.route('**/*', (route) => route.abort());
    await page.evaluate(`globalThis.renderLunarLesson = (${renderer.reviewScript()})`);
    const result = await page.evaluate(
      (data) =>
        (
          globalThis as unknown as {
            renderLunarLesson: (request: typeof data) => Promise<unknown>;
          }
        ).renderLunarLesson(data),
      input,
    );
    process.stdout.write(JSON.stringify(result) + '\n');
  } finally {
    await browser.close();
  }
}

try {
  await run();
} catch {
  process.stdout.write('{"error":"LUNAR_REVIEW_FAILED"}\n');
  process.exitCode = 1;
}
