import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { innerSession } from '../core/auth.ts';

// Edge or Chrome on this computer (BROWSER_PATH, when set, is the only one tried), run headless to photograph slides.
const BROWSERS = process.env.BROWSER_PATH
  ? [process.env.BROWSER_PATH]
  : [
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/microsoft-edge',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
    ];
// The page's address: the built page and Vite in dev both answer here (scripts/start.mjs, client/vite.config.ts).
const PAGE = process.env.PAGE_URL ?? 'http://localhost:7331';

// A video's slides as JPEGs, the cover first, as the app draws them (client pages/VideoFramesPage.tsx): only a browser
// draws them (HTML, KaTeX, icons, the look's fonts), so a headless one opens the page and photographs each slide.
export async function slideFrames(notebookId: string, outputId: string, count: number, signal: AbortSignal): Promise<Uint8Array[]> {
  const exe = BROWSERS.find((p) => existsSync(p));
  if (!exe) throw new Error('no Edge or Chrome found (or set BROWSER_PATH)');
  const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--hide-scrollbars', '--mute-audio'] });
  const stop = () => void browser.close().catch(() => undefined);
  signal.addEventListener('abort', stop);
  const session = innerSession(); // the app may be locked with a password
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
    await browser.setCookie({ name: session.name, value: session.value, domain: new URL(PAGE).hostname, path: '/', httpOnly: true, sameSite: 'Strict' });
    await page.goto(`${PAGE}/video-frames/${notebookId}/${outputId}`, { waitUntil: 'networkidle0', timeout: 120_000 });
    await page.waitForSelector('html[data-frames-ready]', { timeout: 60_000 });
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 30_000 }); // the slides' icons load after them
    const slides = await page.$$('[data-slide]');
    if (slides.length !== count) throw new Error(`the page showed ${slides.length} slides, not ${count}`);
    const frames: Uint8Array[] = [];
    for (const s of slides) frames.push(await s.screenshot({ type: 'jpeg', quality: 90 }));
    return frames;
  } finally {
    signal.removeEventListener('abort', stop);
    session.end();
    await browser.close().catch(() => undefined);
  }
}
