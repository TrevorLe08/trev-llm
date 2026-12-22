import { existsSync } from 'node:fs';
import path from 'node:path';
import { Browser, computeExecutablePath, getInstalledBrowsers, install, uninstall } from '@puppeteer/browsers';
import { PUPPETEER_REVISIONS } from 'puppeteer-core/internal/revisions.js';
import { DATA_DIR } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';

// The app's own Chromium: Chrome for Testing at the build puppeteer-core was made for, kept in the data folder like
// llama.cpp. Never the Edge or Chrome installed on this computer, so their profiles, cookies and updates stay out of it.
// BROWSER_PATH (dev, tests) wins. Full Chrome in its new headless mode, not chrome-headless-shell: outside pages take
// the shell for a bot more often. It is downloaded only when the user says so (about 200 MB): a feature that needs it
// first asks, through the app's prompt (client ChromiumPrompt.tsx, on /settings/chromium/events) or Settings → Storage.
export const CHROMIUM_DIR = path.join(DATA_DIR, 'chromium');
export const PROFILE_DIR = path.join(DATA_DIR, 'chromium-profile');
export const CHROMIUM_BUILD = PUPPETEER_REVISIONS.chrome;

export const keepProfile = () => getSetting('browser_keep_profile') === '1';
export const setKeepProfile = (on: boolean) => setSetting('browser_keep_profile', on ? '1' : null);

// `wanted`: the feature that last needed it while it was missing, for the prompt to name
export type ChromiumState =
  | { status: 'missing'; build: string; wanted?: string }
  | { status: 'ready'; build: string; path: string }
  | { status: 'downloading'; build: string; done: number; total: number }
  | { status: 'error'; build: string; error: string; wanted?: string };

let job: Promise<string> | null = null;
let state: ChromiumState | null = null; // a download running or failed, or a feature waiting; otherwise read from the folder

const listeners = new Set<(s: ChromiumState) => void>();
export const onChromium = (f: (s: ChromiumState) => void) => (listeners.add(f), () => void listeners.delete(f));
const set = (s: ChromiumState | null) => {
  state = s;
  const now = chromiumState();
  for (const f of listeners) f(now);
};

const exePath = () => computeExecutablePath({ browser: Browser.CHROME, buildId: CHROMIUM_BUILD, cacheDir: CHROMIUM_DIR });

export function chromiumState(): ChromiumState {
  if (process.env.BROWSER_PATH) return { status: 'ready', build: 'BROWSER_PATH', path: process.env.BROWSER_PATH };
  if (state?.status === 'downloading') return state;
  const exe = exePath();
  if (existsSync(exe)) return { status: 'ready', build: CHROMIUM_BUILD, path: exe }; // the folder wins over a feature that asked before
  return state ?? { status: 'missing', build: CHROMIUM_BUILD };
}

// The browser to start, for `need` (what wants it, e.g. "The video"). Not there yet: refused, and the app asks the user.
export function chromiumFor(need: string): Promise<string> {
  const now = chromiumState();
  if (now.status === 'ready') return Promise.resolve(now.path);
  if (job) return job; // the user said yes already: wait for it
  set(now.status === 'error' ? { ...now, wanted: need } : { status: 'missing', build: CHROMIUM_BUILD, wanted: need });
  return Promise.reject(new Error(`${need} needs the app's own browser (Chromium, about 200 MB), which is not downloaded yet. The app asks the user to download it (or Settings → Storage → Download now); try again once it is there`));
}

// The user said yes (the prompt, or Settings → Storage). Progress goes to the listeners.
export function downloadChromium(): Promise<string> {
  const now = chromiumState();
  if (now.status === 'ready') return Promise.resolve(now.path);
  if (job) return job;
  set({ status: 'downloading', build: CHROMIUM_BUILD, done: 0, total: 0 });
  let shown = -1;
  job = install({
    browser: Browser.CHROME,
    buildId: CHROMIUM_BUILD,
    cacheDir: CHROMIUM_DIR,
    downloadProgressCallback: (done, total) => {
      const pct = total ? Math.floor((done / total) * 100) : 0;
      if (pct !== shown) (shown = pct), set({ status: 'downloading', build: CHROMIUM_BUILD, done, total }); // once a percent, not every chunk
    },
  })
    .then(async (b) => {
      // builds an older app version used: ~450 MB each once unpacked
      for (const old of await getInstalledBrowsers({ cacheDir: CHROMIUM_DIR }).catch(() => []))
        if (old.buildId !== CHROMIUM_BUILD) await uninstall({ browser: old.browser, buildId: old.buildId, platform: old.platform, cacheDir: CHROMIUM_DIR }).catch(() => undefined);
      set(null);
      return b.executablePath;
    })
    .catch((e: Error) => {
      set({ status: 'error', build: CHROMIUM_BUILD, error: e.message });
      throw new Error(`the app's browser (Chromium ${CHROMIUM_BUILD}) could not be downloaded: ${e.message}. Try again in Settings → Storage.`);
    })
    .finally(() => (job = null));
  return job;
}
