import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { innerSession } from '../core/auth.ts';
import { OUTRO } from './video-file.ts';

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
// The page's address: this server's own port when it serves the built page (pnpm app, the desktop app, which set
// API_PORT), else Vite in dev on 7331 (client/vite.config.ts).
export const PAGE = process.env.PAGE_URL ?? `http://localhost:${process.env.API_PORT ?? 7331}`;

export const headless = () => {
  const exe = BROWSERS.find((p) => existsSync(p));
  if (!exe) throw new Error('no Edge or Chrome found (or set BROWSER_PATH)');
  // without __COMPAT_LAYER (an app started by its installer has it): with it Edge starts itself again without it and
  // quits, so the launch failed ("Code: 0") and left that Edge running
  const { __COMPAT_LAYER, ...env } = process.env;
  const launch = () => puppeteer.launch({ executablePath: exe, headless: true, args: ['--hide-scrollbars', '--mute-audio'], env });
  // Edge now and then quits as it starts ("Failed to launch the browser process: Code: 0", e.g. while it updates): once more, a moment later
  return launch().catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(launch));
};

// A page as a JPEG, as a browser shows it at that size (the agent's screenshot tool): the window only, or with
// `whole` the page down to at most 4000 px; with what went wrong on it (script errors, failed requests, console errors).
// `stop`: why a request is not let through, or null (`main`: the top page is being sent there, a redirect too).
export async function pagePicture(url: string, size: { width: number; height: number; whole: boolean }, signal: AbortSignal, stop: (url: string, main: boolean) => string | null) {
  const browser = await headless();
  const quit = () => void browser.close().catch(() => undefined);
  signal.addEventListener('abort', quit);
  try {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`script error: ${(e as Error).message}`));
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    const refused = new Set<string>();
    page.on('requestfailed', (r) => !refused.has(r.url()) && problems.push(`failed to load ${r.url()}: ${r.failure()?.errorText ?? ''}`));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const why = stop(r.url(), r.isNavigationRequest() && r.frame() === page.mainFrame());
      if (why) refused.add(r.url()) && problems.push(`not loaded: ${r.url()} (${why})`);
      void (why ? r.abort() : r.continue()).catch(() => undefined);
    });
    await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1 });
    const res = await page.goto(url, { waitUntil: 'networkidle0', timeout: 30_000 }).catch((err: Error) => {
      if (refused.size) return null; // a redirect that was stopped: the picture shows where it stopped, the problems say why
      throw err;
    });
    if (res && !res.ok()) problems.unshift(`the page answered ${res.status()} ${res.statusText()}`);
    if (size.whole) {
      const tall = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewport({ width: size.width, height: Math.min(4000, Math.max(size.height, tall)), deviceScaleFactor: 1 });
    }
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 80 });
    return { jpeg, problems: problems.slice(0, 20), height: page.viewport()!.height };
  } finally {
    signal.removeEventListener('abort', quit);
    await browser.close().catch(() => undefined);
  }
}

// A video's slides as JPEGs, the cover first, as the app draws them (client pages/VideoFramesPage.tsx): only a browser
// draws them (HTML, KaTeX, icons, the look's fonts), so a headless one opens the page and photographs each slide.
export async function slideFrames(notebookId: string, outputId: string, count: number, signal: AbortSignal): Promise<{ slides: Uint8Array[]; outro: Uint8Array[] }> {
  const browser = await headless();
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
    // the last scene, frame by frame: its animations held, then set to each frame's time (a recording would skip frames)
    const scene = await page.$('[data-outro]');
    const outro: Uint8Array[] = [];
    if (scene) {
      await page.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
      for (let i = 0; i < OUTRO.fps * OUTRO.seconds; i++) {
        await page.evaluate((ms) => document.getAnimations().forEach((a) => (a.currentTime = ms)), (i * 1000) / OUTRO.fps);
        outro.push(await scene.screenshot({ type: 'jpeg', quality: 90 }));
      }
    }
    return { slides: frames, outro };
  } finally {
    signal.removeEventListener('abort', stop);
    session.end();
    await browser.close().catch(() => undefined);
  }
}
