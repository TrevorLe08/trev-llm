import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { innerSession } from '../core/auth.ts';
import { chromiumFor } from './chromium.ts';
import { pageLib } from './page-libs.ts';
import { OUTRO } from './video-file.ts';

// The page's address: this server's own port when it serves the built page (pnpm app, the desktop app, which set
// API_PORT), else Vite in dev on 7331 (client/vite.config.ts).
export const PAGE = process.env.PAGE_URL ?? `http://localhost:${process.env.API_PORT ?? 7331}`;

// A headless browser for `need` (what wants it, named when the app asks to download it): the app's own Chromium
// (chromium.ts), or BROWSER_PATH. Its profile is
// a new empty one each time (puppeteer's, removed when it closes): chats run browsers side by side, and one profile
// folder is locked by the first browser that opens it.
const BASE_ARGS = ['--hide-scrollbars', '--mute-audio'];

export function headlessArgs(gpu: boolean, platform = process.platform): string[] {
  if (!gpu) return [...BASE_ARGS];
  if (platform === 'win32') return [...BASE_ARGS, '--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist'];
  if (platform === 'darwin') return [...BASE_ARGS, '--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'];
  return [...BASE_ARGS, '--enable-webgl', '--ignore-gpu-blocklist'];
}

export const headless = async (need: string, opts?: { userDataDir?: string; args?: string[] }) => {
  const exe = await chromiumFor(need);
  if (!existsSync(exe)) throw new Error(`no browser at BROWSER_PATH (${exe})`);
  // without __COMPAT_LAYER (an app started by its installer has it): with it Edge starts itself again without it and
  // quits, so the launch failed ("Code: 0") and left that Edge running
  const { __COMPAT_LAYER, ...env } = process.env;
  const launch = (gpu: boolean) => puppeteer.launch({ executablePath: exe, headless: true, args: [...headlessArgs(gpu), ...(opts?.args ?? [])], env, ...(opts?.userDataDir ? { userDataDir: opts.userDataDir } : {}) });
  // Prefer hardware GPU for WebGL/Three.js, falling back to software rendering if GPU launch fails or Edge is updating
  return launch(true).catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(() => launch(false)));
};

// A page as a JPEG, as a browser shows it at that size (the agent's screenshot tool): the window only, or with
// `whole` the page down to at most 4000 px; with what went wrong on it (script errors, failed requests, console errors).
// `stop`: why a request is not let through, or null (`main`: the top page is being sent there, a redirect too).
export async function pagePicture(url: string, size: { width: number; height: number; whole: boolean }, signal: AbortSignal, stop: (url: string, main: boolean) => string | null) {
  const browser = await headless('A screenshot of a page');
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
  const browser = await headless('The video');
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

const LIB_TAG = /<script\b[^>]*\ssrc=["']\/api\/page-libs\/([\w.-]+)["'][^>]*>\s*<\/script>/gi;
const inlineDeckLibs = (html: string) =>
  html.replace(LIB_TAG, (_, name: string) => {
    const js = pageLib(name);
    return js ? `<script>${js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>` : '';
  });

// Renders each <section class="slide"> in a self-contained .deck.html presentation to JPEG (1920x1080) offline:
// all external network requests are aborted before they leave the browser.
export async function renderHtmlDeck(html: string, signal: AbortSignal): Promise<{ images: Buffer[]; notes: string[] }> {
  const prepared = inlineDeckLibs(html);
  const browser = await headless('Exporting slides');
  const stop = () => void browser.close().catch(() => undefined);
  signal.addEventListener('abort', stop);
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const u = r.url();
      if (u === 'about:blank' || u.startsWith('data:') || u.startsWith('blob:')) void r.continue().catch(() => undefined);
      else void r.abort().catch(() => undefined);
    });
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1.5 });
    await page.setContent(prepared, { waitUntil: 'load', timeout: 30_000 });
    await page.addStyleTag({
      content:
        'html,body{margin:0!important;padding:0!important;width:1280px!important;height:720px!important;overflow:hidden!important;background:transparent!important;}' +
        'body::before,body::after{display:none!important;}' +
        'aside.notes,.notes,[data-trev-chrome="1"]{display:none!important;}' +
        '[data-trev-wrap="1"]{display:contents!important;}' +
        '[data-trev-hidden="1"]{display:none!important;}' +
        '[data-trev-show="1"]{display:flex!important;}' +
        'section.slide,section[data-slide]{position:relative!important;width:1280px!important;height:720px!important;min-width:1280px!important;max-width:1280px!important;min-height:720px!important;max-height:720px!important;margin:0!important;border-radius:0!important;box-sizing:border-box!important;overflow:hidden!important;animation:none!important;}',
    });
    await page.evaluate(() => {
      const list = [...document.querySelectorAll<HTMLElement>('section.slide, section[data-slide]')];
      const wraps = new Set<HTMLElement>();
      for (const s of list) {
        let p = s.parentElement;
        while (p && p !== document.body && p !== document.documentElement) {
          wraps.add(p);
          p.setAttribute('data-trev-wrap', '1');
          p = p.parentElement;
        }
      }
      const markChrome = (parent: Element | null) => {
        if (!parent) return;
        for (const ch of parent.children) {
          if (ch.matches('section.slide, section[data-slide], style, script, link')) continue;
          if (wraps.has(ch as HTMLElement)) markChrome(ch);
          else ch.setAttribute('data-trev-chrome', '1');
        }
      };
      markChrome(document.body);
      return document.fonts?.ready;
    }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 250));
    const handles = await page.$$('section.slide, section[data-slide]');
    if (!handles.length) throw new Error('No <section class="slide"> slides found in this deck');
    if (handles.length > 60) throw new Error(`Too many slides (${handles.length}; max 60)`);
    const images: Buffer[] = [];
    const notes: string[] = [];
    for (let i = 0; i < handles.length; i++) {
      const note = await page.evaluate((idx) => {
        const all = [...document.querySelectorAll<HTMLElement>('section.slide, section[data-slide]')];
        all.forEach((el, j) => {
          if (j === idx) {
            el.removeAttribute('data-trev-hidden');
            el.classList.add('active');
            if (getComputedStyle(el).display === 'none') el.setAttribute('data-trev-show', '1');
            else el.removeAttribute('data-trev-show');
          } else {
            el.removeAttribute('data-trev-show');
            el.setAttribute('data-trev-hidden', '1');
            el.classList.remove('active');
          }
        });
        return all[idx]?.querySelector('aside.notes, .notes')?.textContent?.trim() ?? '';
      }, i);
      notes.push(note);
      await new Promise((r) => setTimeout(r, 40));
      images.push(Buffer.from(await handles[i].screenshot({ type: 'jpeg', quality: 92 })));
    }
    return { images, notes };
  } finally {
    signal.removeEventListener('abort', stop);
    await browser.close().catch(() => undefined);
  }
}
