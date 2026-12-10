import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-chromium-'));
process.env.DATA_DIR = dataDir;
delete process.env.BROWSER_PATH;
const { CHROMIUM_BUILD, CHROMIUM_DIR, chromiumFor, chromiumState, onChromium } = await import('../../src/chat/chromium.ts');
const { db } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test("the app's Chromium: in the data folder at puppeteer's build, never downloaded unasked, the feature that needs it is told to the prompt, BROWSER_PATH wins", async () => {
  assert.equal(CHROMIUM_DIR, path.join(dataDir, 'chromium'));
  assert.match(CHROMIUM_BUILD, /^\d+\.\d+\.\d+\.\d+$/);
  assert.deepEqual(chromiumState(), { status: 'missing', build: CHROMIUM_BUILD });
  const heard: unknown[] = [];
  const off = onChromium((s) => heard.push(s));
  await assert.rejects(chromiumFor('The video'), /^Error: The video needs the app's own browser \(Chromium, about 200 MB\), which is not downloaded yet/);
  off();
  const asked = { status: 'missing', build: CHROMIUM_BUILD, wanted: 'The video' };
  assert.deepEqual(heard, [asked]); // the app's prompt hears which feature asked
  assert.deepEqual(chromiumState(), asked); // and nothing was downloaded
  // once its folder holds it (downloaded, or put back), it is ready whatever asked before
  const { Browser, computeExecutablePath } = await import('@puppeteer/browsers');
  const exe = computeExecutablePath({ browser: Browser.CHROME, buildId: CHROMIUM_BUILD, cacheDir: CHROMIUM_DIR });
  mkdirSync(path.dirname(exe), { recursive: true });
  writeFileSync(exe, '');
  assert.deepEqual(chromiumState(), { status: 'ready', build: CHROMIUM_BUILD, path: exe });
  assert.equal(await chromiumFor('The video'), exe);
  process.env.BROWSER_PATH = 'C:/some/chrome.exe';
  try {
    assert.equal(await chromiumFor('The video'), 'C:/some/chrome.exe');
    assert.deepEqual(chromiumState(), { status: 'ready', build: 'BROWSER_PATH', path: 'C:/some/chrome.exe' });
  } finally {
    delete process.env.BROWSER_PATH;
  }
});
