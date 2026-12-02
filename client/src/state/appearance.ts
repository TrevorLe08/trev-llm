import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { get as app, useStore } from '@/state/store.ts';

// Settings → Appearance: a palette per light/dark mode, the font, and a picture behind the whole app.
// The palettes are three colors each; the rest of index.css's tokens are mixed from them.

export interface Palette {
  bg: string;
  fg: string;
  accent: string;
}
export type Mode = 'light' | 'dark';

export const PRESETS: Record<Mode, Record<string, Palette>> = {
  light: {
    'Default Light': { bg: '#fbfcfd', fg: '#181b1f', accent: '#316cb5' },
    'GitHub Light': { bg: '#ffffff', fg: '#1f2328', accent: '#0969da' },
    'Solarized Light': { bg: '#fdf6e3', fg: '#586e75', accent: '#268bd2' },
    'Catppuccin Latte': { bg: '#eff1f5', fg: '#4c4f69', accent: '#8839ef' },
    'Rosé Pine Dawn': { bg: '#faf4ed', fg: '#575279', accent: '#907aa9' },
  },
  dark: {
    'Default Dark': { bg: '#16171a', fg: '#edeef1', accent: '#73a9e1' },
    'Tokyo Night': { bg: '#1a1b26', fg: '#c0caf5', accent: '#7aa2f7' },
    'GitHub Dark': { bg: '#0d1117', fg: '#e6edf3', accent: '#2f81f7' },
    Nord: { bg: '#2e3440', fg: '#d8dee9', accent: '#88c0d0' },
    Dracula: { bg: '#282a36', fg: '#f8f8f2', accent: '#bd93f9' },
    'Catppuccin Mocha': { bg: '#1e1e2e', fg: '#cdd6f4', accent: '#cba6f7' },
  },
};
export const DEFAULT_PRESET: Record<Mode, string> = { light: 'Default Light', dark: 'Default Dark' };
export const CUSTOM = 'Custom';

// Fonts that come with Windows, macOS, Linux or common apps: the menu shows the ones this computer has.
type Generic = 'sans-serif' | 'serif' | 'monospace' | 'cursive';
export const SYSTEM_FONTS: [string, Generic][] = [
  ['Segoe UI', 'sans-serif'],
  ['Aptos', 'sans-serif'],
  ['Arial', 'sans-serif'],
  ['Bahnschrift', 'sans-serif'],
  ['Calibri', 'sans-serif'],
  ['Candara', 'sans-serif'],
  ['Corbel', 'sans-serif'],
  ['Helvetica Neue', 'sans-serif'],
  ['Inter', 'sans-serif'],
  ['Noto Sans', 'sans-serif'],
  ['Open Sans', 'sans-serif'],
  ['Roboto', 'sans-serif'],
  ['San Francisco', 'sans-serif'],
  ['Tahoma', 'sans-serif'],
  ['Trebuchet MS', 'sans-serif'],
  ['Ubuntu', 'sans-serif'],
  ['Verdana', 'sans-serif'],
  ['Book Antiqua', 'serif'],
  ['Cambria', 'serif'],
  ['Constantia', 'serif'],
  ['Garamond', 'serif'],
  ['Georgia', 'serif'],
  ['Palatino Linotype', 'serif'],
  ['Sitka Text', 'serif'],
  ['Times New Roman', 'serif'],
  ['Cascadia Code', 'monospace'],
  ['Consolas', 'monospace'],
  ['Courier New', 'monospace'],
  ['JetBrains Mono', 'monospace'],
  ['Lucida Console', 'monospace'],
  ['Comic Sans MS', 'cursive'],
];
export const DEFAULT_FONT = 'Default';

// Whether a font is on this computer: text set in it measures differently from every generic fallback.
const probe = document.createElement('canvas').getContext('2d');
const measure = (font: string) => {
  probe!.font = `32px ${font}`;
  return probe!.measureText('mmmmmmmmwwwwlli 0123 Đặng Ũ').width;
};
export const isInstalled = (name: string) => !!probe && (['monospace', 'serif', 'sans-serif'] as const).some((g) => measure(`"${name}", ${g}`) !== measure(g));

// A font from Google Fonts: `family` is its name there (what CSS asks for), `label` what the menu shows.
export interface WebFont {
  label: string;
  family: string;
  url: string; // a fonts.googleapis.com stylesheet
}

// Reads a Google Fonts link (a specimen page, a css/css2 URL, or the <link>/@import snippet Google gives) into the
// font's name and its stylesheet. Only Google's own hosts: the stylesheet is put into the page.
export async function parseGoogleFont(input: string): Promise<{ family: string; url: string }> {
  const raw = input.match(/https?:\/\/[^\s"'()<>]+/)?.[0].replace(/&amp;/g, '&');
  let u: URL;
  try {
    u = new URL(raw ?? '');
  } catch {
    throw new Error('Paste a link from fonts.google.com, e.g. https://fonts.google.com/specimen/Inter');
  }
  let family = '';
  let urls: string[] = [];
  if (u.hostname === 'fonts.googleapis.com' && /^\/css2?$/.test(u.pathname)) {
    family = (u.searchParams.get('family') ?? '').split(/[:|]/)[0].trim();
    u.protocol = 'https:';
    urls = [u.href];
  } else if (u.hostname === 'fonts.google.com' && u.pathname.startsWith('/specimen/')) {
    family = decodeURIComponent(u.pathname.split('/')[2] ?? '').replace(/\+/g, ' ').trim();
    const q = encodeURIComponent(family).replace(/%20/g, '+');
    // the usual weights when it has them; a font with one weight only refuses the list, so then just that one
    urls = [`https://fonts.googleapis.com/css2?family=${q}:wght@300;400;500;600;700&display=swap`, `https://fonts.googleapis.com/css2?family=${q}&display=swap`];
  } else {
    throw new Error('Only Google Fonts links work here (fonts.google.com or fonts.googleapis.com).');
  }
  if (!family) throw new Error('No font name in that link.');
  const loads = (url: string) =>
    fetch(url).then(
      (r) => r.ok,
      () => false, // Google answers an unknown font without CORS headers, so it fails like a network error
    );
  for (const url of urls) if (await loads(url)) return { family, url };
  if (!(await loads('https://fonts.googleapis.com/css2?family=Roboto&display=swap'))) throw new Error('Google Fonts could not be reached: check the internet connection.');
  throw new Error(`Google Fonts has no font named “${family}”.`);
}

// What to put in font-family for a menu choice ('' = index.css's own font).
export function fontStack(name: string, custom: WebFont[]) {
  const web = custom.find((f) => f.label === name);
  if (web) return `"${web.family}", system-ui, sans-serif`;
  const sys = SYSTEM_FONTS.find(([n]) => n === name);
  return sys ? `"${sys[0]}", ${sys[1]}` : '';
}

interface Appearance {
  font: string;
  webFonts: WebFont[];
  preset: Record<Mode, string>;
  colors: Record<Mode, Palette>;
  hasImage: boolean; // the picture or video itself is in IndexedDB (videoFile): too big for this store
  video: boolean; // the background is a video, played on a loop; else a picture
  imageOn: boolean; // off: the theme's own background, the picture kept to switch back to
  blur: number; // px
  veil: number; // % of the background color laid over the picture, so text stays readable
  lite: boolean; // for slow computers: no animations, transitions or frosted glass, the background video still
}

const IMAGE_KEY = 'appearance-image';
export const useAppearance = create<Appearance>()(
  persist(
    (): Appearance => ({
      font: DEFAULT_FONT,
      webFonts: [],
      preset: { ...DEFAULT_PRESET },
      colors: { light: PRESETS.light[DEFAULT_PRESET.light], dark: PRESETS.dark[DEFAULT_PRESET.dark] },
      hasImage: false,
      video: false,
      imageOn: true,
      blur: 8,
      veil: 60,
      lite: false,
    }),
    {
      name: 'appearance',
      version: 1,
      // v1: the Default presets became graphite; a saved Default palette takes the new colours (Custom ones are kept)
      migrate: (old) => {
        const a = old as Appearance;
        for (const m of ['light', 'dark'] as const) if (a?.preset?.[m] === DEFAULT_PRESET[m]) a.colors = { ...a.colors, [m]: PRESETS[m][DEFAULT_PRESET[m]] };
        return a;
      },
    },
  ),
);
const set = useAppearance.setState;

export const setFont = (font: string) => set({ font });
// Adds a Google font (or renames one already added) and switches to it.
export const addWebFont = (f: WebFont) => set((s) => ({ webFonts: [...s.webFonts.filter((w) => w.label !== f.label && w.url !== f.url), f], font: f.label }));
export const removeWebFont = (label: string) => set((s) => ({ webFonts: s.webFonts.filter((w) => w.label !== label), font: s.font === label ? DEFAULT_FONT : s.font }));
export const setImageOn = (imageOn: boolean) => set({ imageOn });
export const setBlur = (blur: number) => set({ blur });
export const setVeil = (veil: number) => set({ veil });
export const setLite = (lite: boolean) => set({ lite });
// Lite mode, or the system asked for less motion
export const reducedMotion = () => useAppearance.getState().lite || matchMedia('(prefers-reduced-motion: reduce)').matches;
export const pickPreset = (mode: Mode, name: string) => set((s) => ({ preset: { ...s.preset, [mode]: name }, colors: { ...s.colors, [mode]: PRESETS[mode][name] } }));
export const setColor = (mode: Mode, key: keyof Palette, value: string) =>
  set((s) => {
    const colors = { ...s.colors[mode], [key]: value };
    // back to a preset's name when the colors match one again (e.g. after undoing an edit)
    const name = Object.keys(PRESETS[mode]).find((n) => JSON.stringify(PRESETS[mode][n]) === JSON.stringify(colors)) ?? CUSTOM;
    return { preset: { ...s.preset, [mode]: name }, colors: { ...s.colors, [mode]: colors } };
  });

// The background, in IndexedDB: a picture made at most 2560px wide as a JPEG, or a video kept as it is. (Pictures were
// in localStorage, about 5 MB for the whole app: a big one did not fit, and one saved there is still read: imageCss.)
export async function setImage(file: File) {
  const video = file.type.startsWith('video/');
  if (video && file.size > MAX_VIDEO) throw new Error('too big');
  const blob = video ? file : await shrink(file);
  await videoFile((s) => s.put(blob, VIDEO_KEY), true);
  clearImage();
  void showVideo(false); // the one shown is the old file: apply() makes it again from the new one
  set({ hasImage: true, imageOn: true, video });
}
async function shrink(file: File) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / bmp.width);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
  if (!blob) throw new Error('not a picture');
  return blob;
}
function clearImage() {
  try {
    localStorage.removeItem(IMAGE_KEY);
  } catch {
    // storage blocked: nothing was saved either
  }
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = null;
}
export async function removeImage() {
  clearImage();
  await videoFile((s) => s.delete(VIDEO_KEY), true).catch(() => {});
  set({ hasImage: false, video: false });
}

const MAX_VIDEO = 200 * 1024 * 1024;
const VIDEO_KEY = 'background';
// One request on the 'files' store of this browser's 'appearance' database.
async function videoFile<T>(run: (s: IDBObjectStore) => IDBRequest<T>, write = false) {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open('appearance', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
  try {
    return await new Promise<T>((ok, fail) => {
      const tx = db.transaction('files', write ? 'readwrite' : 'readonly');
      const r = run(tx.objectStore('files'));
      tx.oncomplete = () => ok(r.result); // written to disk, not only queued
      tx.onerror = tx.onabort = () => fail(tx.error ?? r.error);
    });
  } finally {
    db.close();
  }
}

// The <video> behind the app (index.css #app-video), made once and kept while the video is shown.
let videoEl: HTMLVideoElement | null = null;
async function showVideo(on: boolean) {
  if (!on) {
    if (videoEl?.src) URL.revokeObjectURL(videoEl.src);
    videoEl?.remove();
    videoEl = null;
    return true;
  }
  if (videoEl) return true;
  const blob = await videoFile<Blob | undefined>((s) => s.get(VIDEO_KEY)).catch(() => undefined);
  if (!blob) return false;
  if (videoEl) return true; // made by a call that finished first
  videoEl = Object.assign(document.createElement('video'), { id: 'app-video', src: URL.createObjectURL(blob), muted: true, loop: true, playsInline: true });
  videoEl.setAttribute('aria-hidden', 'true');
  document.body.prepend(videoEl);
  playVideo();
  return true;
}
// Stopped while the tab is hidden, and for people who asked their system for less motion (then it is a still picture).
const playVideo = () => {
  if (!videoEl) return;
  if (document.hidden || reducedMotion()) videoEl.pause();
  else void videoEl.play().catch(() => {});
};
document.addEventListener('visibilitychange', playVideo);
// The webview sometimes stops the looping video by itself after a while (seen on the Usage page): a check every few
// seconds sets it going again, seeking in place to wake a stuck decoder.
let lastTime = -1;
setInterval(() => {
  if (!videoEl || document.hidden || reducedMotion()) return;
  if (videoEl.paused || videoEl.currentTime === lastTime) {
    videoEl.currentTime = videoEl.currentTime;
    void videoEl.play().catch(() => {});
  }
  lastTime = videoEl.currentTime;
}, 3000);

let imageUrl: string | null = null; // a blob: URL, so the style attribute does not carry megabytes of base64
let loading: Promise<string | null> | null = null; // looks applied one after another share one URL: a second would never be let go
function imageCss() {
  if (imageUrl) return Promise.resolve(imageUrl);
  return (loading ??= (async () => {
    let data: string | null = null;
    try {
      data = localStorage.getItem(IMAGE_KEY);
    } catch {
      // storage blocked
    }
    // a picture saved before they moved to IndexedDB is still in localStorage (a broken one: no picture, not a crash)
    const blob = data
      ? await fetch(data)
          .then((r) => r.blob())
          .catch(() => undefined)
      : await videoFile<Blob | undefined>((s) => s.get(VIDEO_KEY)).catch(() => undefined);
    if (!blob) return null;
    imageUrl = URL.createObjectURL(blob);
    return imageUrl;
  })().finally(() => (loading = null)));
}

const mix = (a: string, pct: number, b: string) => `color-mix(in oklab, ${a} ${pct}%, ${b})`;
// black or white text on the accent, whichever reads better
export const onColor = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? '#0a0a0a' : '#fafafa';
};

const VARS = ['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground', 'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent', 'accent-foreground', 'border', 'input', 'ring', 'sidebar', 'sidebar-foreground', 'sidebar-accent', 'sidebar-accent-foreground', 'sidebar-border'];

let applied = 0;
// Puts the chosen look on <html>: index.css's tokens are left alone for a default palette with no picture.
async function apply() {
  const a = useAppearance.getState();
  const mode: Mode = app().dark ? 'dark' : 'light';
  const root = document.documentElement.style;
  root.fontFamily = fontStack(a.font, a.webFonts);
  // the chosen Google font's stylesheet; offline it does not load and the text falls back to the system font
  const web = a.webFonts.find((f) => f.label === a.font);
  let link = document.getElementById('app-web-font') as HTMLLinkElement | null;
  if (web && !link) link = document.head.appendChild(Object.assign(document.createElement('link'), { id: 'app-web-font', rel: 'stylesheet' }));
  if (web && link!.href !== web.url) link!.href = web.url;
  if (!web) link?.remove();

  const run = ++applied;
  const shown = a.hasImage && a.imageOn;
  const url = shown && !a.video ? await imageCss() : null;
  if (run !== applied) return; // a later change is being applied: this one would put back older settings
  const moving = await showVideo(shown && a.video);
  if (run !== applied) return;
  root.setProperty('--app-image', url ? `url("${url}")` : 'none');
  root.setProperty('--app-image-blur', `${a.blur}px`);
  const backdrop = !!url || (shown && a.video && moving);
  document.documentElement.classList.toggle('has-app-image', backdrop);
  document.documentElement.classList.toggle('lite', a.lite);
  playVideo(); // Lite mode switched: pause or play

  if (a.preset[mode] === DEFAULT_PRESET[mode] && !backdrop) return VARS.forEach((v) => root.removeProperty(`--${v}`));
  const { bg, fg, accent } = a.colors[mode];
  // Over a picture or video: one layer of the background color dims it (the pages paint no background of their own), and the
  // sidebar and cards are half see-through. Dialogs, menus and small pieces keep the solid background.
  root.setProperty('--app-image-veil', mix(bg, a.veil, 'transparent'));
  const surface = (c: string) => (backdrop ? mix(c, a.lite ? 85 : 50, 'transparent') : c); // Lite has no frosted glass: less see-through
  const tint = (pct: number) => mix(fg, pct, bg);
  const tokens: Record<string, string> = {
    background: bg,
    foreground: fg,
    card: surface(tint(4)),
    popover: tint(4),
    primary: accent,
    'primary-foreground': onColor(accent),
    secondary: tint(8),
    muted: tint(8),
    accent: tint(8),
    'muted-foreground': tint(62),
    border: mix(fg, 12, 'transparent'),
    input: mix(fg, 16, 'transparent'),
    ring: accent,
    sidebar: surface(tint(3)),
    'sidebar-accent': tint(9),
    'sidebar-border': mix(fg, 12, 'transparent'),
  };
  for (const k of ['card', 'popover', 'secondary', 'accent', 'sidebar', 'sidebar-accent']) tokens[`${k}-foreground`] = fg;
  for (const [k, v] of Object.entries(tokens)) root.setProperty(`--${k}`, v);
}

void apply(); // before the first render, so the page does not flash the default look
useAppearance.subscribe(() => void apply());
useStore.subscribe((s, prev) => s.dark !== prev.dark && void apply());
