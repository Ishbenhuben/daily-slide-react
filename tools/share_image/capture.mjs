// Renders the splash screen to the PNG used as the link preview image
// (og:image) when a post is shared. Needs `npm run dev:local` running.
//
//   node tools/share_image/capture.mjs [baseUrl] [chromePath]
//
// Writes assets/share-image.png at 1200×630, the size link previews use.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const baseUrl = process.argv[2] ?? 'http://localhost:5173';
const chromePath =
  process.argv[3] ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const outFile = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../assets/share-image.png'
);
const WIDTH = 600;
const HEIGHT = 315;
const SCALE = 2;
const PORT = 9361;

const profile = mkdtempSync(join(tmpdir(), 'twistie-share-'));
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore' }
);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  let page;
  for (let i = 0; i < 50 && !page; i += 1) {
    try {
      const targets = await (
        await fetch(`http://127.0.0.1:${PORT}/json/list`)
      ).json();
      page = targets.find((target) => target.type === 'page');
    } catch {
      // Chrome is still starting.
    }
    if (!page) {
      await sleep(200);
    }
  }
  if (!page) {
    throw new Error('Chrome did not start');
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve));
  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      nextId += 1;
      pending.set(nextId, resolve);
      ws.send(JSON.stringify({ id: nextId, method, params }));
    });
  const evaluate = (expression) =>
    send('Runtime.evaluate', { expression, awaitPromise: true });

  await send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: SCALE,
    mobile: false,
  });
  // A still frame: no motion, so the entrance is already settled.
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await send('Page.navigate', { url: `${baseUrl}/splash.html` });
  await sleep(1500);
  // Just the name, large and centred on the background: no logo, button,
  // tagline or date (the image is reused every day).
  const fontLoaded = await evaluate(`(async () => {
    const style = document.createElement('style');
    style.textContent = [
      '.splash { border: 0; }',
      '.brand { inset: 0; justify-content: center; transform: none; }',
      '.wordmark { margin: 0; font-size: 104px; letter-spacing: -4px; line-height: 1; }',
      '.tile-mark, .tagline, .start-button, .daily-footer { display: none; }',
      '*, *::before, *::after { animation-play-state: paused !important; }',
    ].join('\\n');
    document.head.append(style);
    await document.fonts.load('700 27px Rubik');
    await document.fonts.ready;
    document.getAnimations().forEach((animation) => {
      animation.currentTime = 0;
      animation.pause();
    });
    return document.fonts.check('700 27px Rubik');
  })()`);
  if (fontLoaded.result?.result?.value !== true) {
    throw new Error('The Rubik font did not load');
  }
  await sleep(300);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (!shot.result) {
    throw new Error(`Screenshot failed: ${JSON.stringify(shot.error)}`);
  }
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, Buffer.from(shot.result.data, 'base64'));
  console.log(`Wrote ${outFile} (${WIDTH * SCALE}×${HEIGHT * SCALE})`);
  ws.close();
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
