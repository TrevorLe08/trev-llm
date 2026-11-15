import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Browser, KeyInput, MouseOptions, Page } from 'puppeteer-core';
import { z } from 'zod';
import type { Entry } from '../tools/index.ts';
import { fn } from '../chat/projects.ts';
import { headless, PAGE } from '../chat/video-render.ts';
import { LOCAL, ownApp } from './screenshot.ts';
import { inDir, type AgentOptions } from './tools.ts';

// The agent's hands on a page it made: a headless browser that stays open between calls, read as text with a number
// on each thing to click or type in (Claude Code's read_page and click by ref), so a model that cannot see images uses
// it too. Only this computer's pages, as screenshot: a link that leaves is not followed. Reading runs freely;
// clicking and typing act on a running program, so they ask like a command.

const REF = 'data-agent-ref';
const MAX_TEXT = 4000; // characters of the page's text in one result
const MAX_CHANGED = 40; // lines that changed, said as such; more and the page's text is given whole
const MAX_ITEMS = 150; // things to click listed in one result
const IDLE_MS = 5 * 60_000; // an unused browser is closed
const SETTLE_MS = 5000; // the longest a click waits for the page to finish loading
const MAX_HOLD_MS = 5000;
// A key as the model writes it, as the browser names it: "space" is " ", "ctrl" Control, a letter is lower case (a page
// checks e.key === 'w'; "W" would be a shifted one).
const KEYS: Record<string, string> = { space: ' ', spacebar: ' ', ctrl: 'Control', control: 'Control', cmd: 'Meta', meta: 'Meta', win: 'Meta', alt: 'Alt', option: 'Alt', shift: 'Shift', esc: 'Escape', escape: 'Escape', enter: 'Enter', return: 'Enter', tab: 'Tab', del: 'Delete', delete: 'Delete', backspace: 'Backspace', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', pageup: 'PageUp', pagedown: 'PageDown', home: 'Home', end: 'End' };
export const keyName = (k: string) => (k.length === 1 ? k.toLowerCase() : (KEYS[k.toLowerCase()] ?? (/^arrow[a-z]+$/i.test(k) ? `Arrow${k[5].toUpperCase()}${k.slice(6).toLowerCase()}` : k)));
const PLAN_FIRST = 'Not yet: the user wants to see the plan first. Write it with todo_write, then call ask_user with it in short, and wait for the OK.';

interface Session {
  browser: Browser;
  page: Page;
  problems: string[]; // script errors, failed loads and boxes since the last result
  blocked: string; // an address a click led to, not followed
  seen?: { url: string; lines: string[]; items: string }; // the page as the last result gave it, so the next one says only what changed
  timer?: NodeJS.Timeout;
  frame?: Buffer; // the page as it looks now (the screencast's latest picture), for the browser view
  watchers: Set<(frame: Buffer | null) => void>; // the views showing it live; null when it closes
  cursor: [number, number]; // where the mouse is, in the window's pixels
  n: number; // which browser this is, so a view reconnects to a new one
  byUser: string[]; // what the user did in the browser view since the agent's last result
  fit: boolean; // the window takes the browser view's size; not once the agent asked for one (a phone's)
  refused?: string; // why a link the user clicked was not followed, for the view to say (pageState)
}
const sessions = new Map<string, Session>(); // one per chat: two runs never move each other's page
let browsers = 0; // browsers started, for Session.n
const viewSize = new Map<string, { width: number; height: number; deviceScaleFactor: number }>(); // each chat's browser view, for the window to fill it

// Why an address may not be opened, or null when it may.
function refusal(raw: string, dir: string | null): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return `"${raw}" is not an address.`;
  }
  if (u.protocol === 'about:') return null;
  if (u.protocol === 'chrome-error:') return 'The page could not be loaded: is its server running?';
  if (u.protocol === 'file:') {
    try {
      if (dir && inDir(dir, fileURLToPath(u))) return null;
    } catch {
      // outside the folder
    }
    return 'Only files of the working folder can be opened.';
  }
  if (!/^https?:$/.test(u.protocol) || !LOCAL.test(u.hostname)) return 'Only pages on this computer (localhost, 127.0.0.1) can be opened, not the web: read a web page with web_fetch.';
  if (ownApp(u.href)) return "This is the app's own page: the agent does not click in the app it runs in.";
  return null;
}

// What the agent or the user typed as an address: a local URL ("localhost:5173" too) or a file of the folder.
function addressOf(target: string, dir: string | null): { url: string } | { why: string } {
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(target)) target = `http://${target}`;
  if (/^[a-z][a-z0-9+.-]+:/i.test(target)) { // "C:\…" is a path, not an address
    const why = refusal(target, dir);
    return why ? { why } : { url: target };
  }
  if (!dir) return { why: 'This run has no working folder: give a local URL (http://localhost:…).' };
  const file = inDir(dir, target);
  if (!existsSync(file) || statSync(file).isDirectory()) return { why: `No file ${target}` };
  const url = pathToFileURL(file).href;
  const why = refusal(url, dir);
  return why ? { why } : { url };
}

export async function closeBrowser(key: string) {
  const s = sessions.get(key);
  sessions.delete(key);
  clearTimeout(s?.timer);
  if (s) unwatch(s);
  await s?.browser.close().catch(() => undefined);
}

// The views showing the page are told it closed, once; a frame the screencast sends while it closes reaches none
function unwatch(s: Session) {
  s.watchers.forEach((w) => w(null));
  s.watchers.clear();
}

// Show the page live as it changes (the app's browser view): `w` gets each new picture, then null when the page closes.
// Null when no page is open; else a function that stops.
export function watchPage(key: string, w: (frame: Buffer | null) => void) {
  const s = sessions.get(key);
  if (!s?.browser.connected) return null;
  s.watchers.add(w);
  if (s.frame) w(s.frame);
  return () => void s.watchers.delete(w);
}

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
// A pointer drawn on the page that follows the mouse, so the user watching sees where the agent moves and clicks.
// Under <html>, not <body>: the page's text (look) does not change.
const showCursor = (s: Session) =>
  s.page
    .evaluate((x, y) => {
      if (document.querySelector('agent-cursor')) return;
      const c = document.createElement('agent-cursor');
      c.style.cssText = `position:fixed;left:-4px;top:-4px;z-index:2147483647;pointer-events:none;display:block;transform:translate(${x}px,${y}px)`;
      c.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" style="display:block;transform-origin:4px 4px"><path d="M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.43 1.43l-1.58 6.13a.5.5 0 0 1-.95.06z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
      document.documentElement.append(c);
      const o = { capture: true, passive: true };
      // moved by glide, not by mousemove: the page gets those once a frame, so the pointer drawn would come late
      addEventListener('mousedown', () => c.firstElementChild!.animate([{ scale: 1 }, { scale: 0.75 }, { scale: 1 }], { duration: 250 }), o);
    }, ...s.cursor)
    .catch(() => undefined);
// The mouse to (x, y) as a hand moves it: in small steps that speed up then slow down, which the page sees as real moves (hover).
async function glide(s: Session, x: number, y: number) {
  await showCursor(s);
  const [x0, y0] = s.cursor;
  const n = Math.min(30, Math.max(6, Math.round(Math.hypot(x - x0, y - y0) / 20)));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    const [px, py] = [x0 + (x - x0) * e, y0 + (y - y0) * e];
    await s.page.mouse.move(px, py);
    await s.page.evaluate((px, py) => document.querySelector<HTMLElement>('agent-cursor')?.style.setProperty('transform', `translate(${px}px,${py}px)`), px, py).catch(() => undefined);
    await sleep(16);
  }
  s.cursor = [x, y];
}

async function session(key: string, dir: string | null, open: boolean) {
  let s = sessions.get(key);
  if (s && !s.browser.connected) s = undefined;
  if (!s) {
    if (!open) throw new Error('No page is open: call browser_open first.');
    const browser = await headless();
    const page = await browser.newPage();
    const made: Session = (s = { browser, page, problems: [], blocked: '', watchers: new Set(), cursor: [640, 400], n: ++browsers, byUser: [], fit: true });
    browser.on('disconnected', () => unwatch(made)); // the browser crashed or was closed: the live views end too
    await page.setViewport(viewSize.get(key) ?? { width: 1280, height: 800, deviceScaleFactor: 1 });
    // the page as it changes, for the user to watch live (watchPage)
    const cdp = await page.createCDPSession();
    const show = (frame: Buffer) => {
      made.frame = frame;
      made.watchers.forEach((w) => w(frame));
    };
    // The screencast's pictures are 1x even on a scaled screen (125%, 200%), so the view would blur them: once the page
    // stops changing, a sharp picture at the screen's scale takes the last one's place. Taking it makes the screencast
    // send a frame while it is taken and the same one again after: neither is shown, nor starts another sharp picture.
    let last: string | undefined;
    let shooting = false;
    let still: NodeJS.Timeout | undefined;
    cdp.on('Page.screencastFrame', (f) => {
      void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
      if (shooting || f.data === last) return;
      last = f.data;
      show(Buffer.from(f.data, 'base64'));
      clearTimeout(still);
      if ((page.viewport()?.deviceScaleFactor ?? 1) <= 1 || !made.watchers.size) return;
      still = setTimeout(async () => {
        shooting = true;
        const sharp = await page.screenshot({ type: 'jpeg', quality: 85, optimizeForSpeed: true }).catch(() => undefined);
        shooting = false;
        if (sharp && made.watchers.size) show(Buffer.from(sharp));
      }, 150);
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80 });
    page.on('pageerror', (e) => made.problems.push(`script error: ${(e as Error).message}`));
    page.on('console', (m) => m.type() === 'error' && made.problems.push(`console: ${m.text()}`));
    page.on('requestfailed', (r) => r.url() !== made.blocked && made.problems.push(`failed to load ${r.url()}: ${r.failure()?.errorText ?? ''}`));
    // alert and confirm hold the page until answered
    page.on('dialog', (d) => {
      made.problems.push(`the page showed a ${d.type()} box: "${d.message()}" (answered OK)`);
      void d.accept().catch(() => undefined);
    });
    page.on('popup', (p) => {
      made.problems.push('the click opened a new tab, which was closed: open its address with browser_open to go there');
      void p?.close().catch(() => undefined);
    });
    // a link or a form that leaves this computer is stopped before anything is sent; what the page itself loads (fonts, scripts) is not
    await page.setRequestInterception(true);
    // the app's own server is refused in every frame and every request: an <iframe> of it could be clicked by x, y
    page.on('request', (r) => {
      const leaves = r.isNavigationRequest() && r.frame() === page.mainFrame() && !!refusal(r.url(), dir);
      if (leaves) made.blocked = r.url();
      void (leaves || ownApp(r.url()) ? r.abort() : r.continue()).catch(() => undefined);
    });
    sessions.set(key, s);
  }
  clearTimeout(s.timer);
  s.timer = setTimeout(() => void closeBrowser(key), IDLE_MS).unref();
  return s;
}

// The page as text: what it says, then each thing to click or type in with its number. Model-facing.
// `did`: what the call just did, as the first line (the chat shows it on the step: client lib/tool-label.ts).
// `whole`: the whole page (open, snapshot); after an action on the same page only what changed, as every result stays
// in the run's context: a page of 4,000 characters read again after each of 20 clicks is 80,000 more.
async function look(s: Session, dir: string | null, did = '', whole = false) {
  const lead = did && `${did}\n\n`;
  // interception does not see every address (file:), so where the page is now is checked too
  const why = s.blocked ? refusal(s.blocked, dir) : refusal(s.page.url(), dir);
  if (why) {
    const at = s.blocked || s.page.url();
    s.blocked = '';
    await s.page.goto('about:blank').catch(() => undefined);
    return { ok: false, text: `${lead}${at} was not opened. ${why} No page is open now: call browser_open again.` };
  }
  // The page hands back what it has; the lines are made here: a helper function declared inside evaluate() does not
  // reach the page as written (tsx wraps it in a call to a function of its own).
  const grab = () =>
    s.page.evaluate(
      (REF, MAX_ITEMS) => {
        document.querySelectorAll(`[${REF}]`).forEach((e) => e.removeAttribute(REF));
        const items: { kind: string; names: (string | null | undefined)[]; value: string | null; options: string[] | null; on: boolean; disabled: boolean }[] = [];
        const all = document.querySelectorAll<HTMLElement>(
          'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=option], [contenteditable=""], [contenteditable=true], [onclick]',
        );
        for (const e of all) {
          const box = e.getBoundingClientRect();
          if (items.length >= MAX_ITEMS || !box.width || !box.height || getComputedStyle(e).visibility === 'hidden') continue;
          const f = e as HTMLInputElement & HTMLSelectElement;
          const tag = e.tagName.toLowerCase();
          e.setAttribute(REF, String(items.length + 1));
          items.push({
            kind: e.getAttribute('role') ?? (tag === 'a' ? 'link' : tag === 'input' ? `input ${f.type}` : tag),
            names: [e.getAttribute('aria-label'), f.labels?.[0]?.innerText, tag === 'select' ? '' : e.innerText, e.getAttribute('placeholder'), e.title, e.querySelector('img')?.alt, e.getAttribute('name')],
            value: /^(input|textarea|select)$/.test(tag) && !/^(checkbox|radio|button|submit|password|file)$/.test(f.type) ? f.value : null,
            options: tag === 'select' ? [...f.options].slice(0, 20).map((o) => o.text) : null,
            on: !!f.checked || e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-selected') === 'true',
            disabled: !!f.disabled || e.getAttribute('aria-disabled') === 'true',
          });
        }
        return { title: document.title, text: document.body?.innerText ?? '', items, more: all.length > MAX_ITEMS };
      },
      REF,
      MAX_ITEMS,
    );
  // a click that loads another page: the old one is gone while it is read
  const p = await grab().catch(() => new Promise((ok) => setTimeout(ok, 500)).then(grab));
  const problems = s.problems.splice(0).slice(0, 20);
  const byUser = s.byUser.splice(0);
  const text = p.text.replace(/\n{3,}/g, '\n\n').trim();
  const one = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const items = p.items
    .map((it, i) =>
      [`[${i + 1}] ${it.kind} "${it.names.map(one).find(Boolean) ?? ''}"`, it.value !== null && `= "${one(it.value)}"`, it.options && `(options: ${it.options.map(one).join(', ')})`, it.on && '(on)', it.disabled && '(disabled)'].filter(Boolean).join(' '),
    )
    .join('\n');
  const url = s.page.url();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const before = s.seen;
  s.seen = { url, lines, items };
  const vp = s.page.viewport()!;
  let textPart = `Text of the page:\n${text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…[cut]` : text || '(none)'}`;
  let itemsPart = `What you can click or type in (the numbers change when the page does: use the latest):\n${items || '(nothing)'}${p.more ? `\n…[only the first ${MAX_ITEMS}]` : ''}`;
  if (!whole && before?.url === url) {
    const was = new Set(before.lines);
    const now = new Set(lines);
    const changed = [...before.lines.filter((l) => !now.has(l)).map((l) => `- ${l}`), ...lines.filter((l) => !was.has(l)).map((l) => `+ ${l}`)].map((l) => l.slice(0, 200));
    if (changed.length <= MAX_CHANGED) textPart = changed.length ? `What changed in the text of the page (- gone, + new):\n${changed.join('\n')}` : 'The text of the page did not change.';
    if (items === before.items) itemsPart = 'What you can click or type in: as before, with the same numbers (browser_snapshot gives the whole page again).';
  }
  return {
    ok: true,
    // for the user to watch, and the model to see: at the window's size in CSS pixels, however sharp the view draws it
    picture: await s.page.screenshot({ type: 'jpeg', quality: 60, ...((vp.deviceScaleFactor ?? 1) > 1 && { clip: { x: 0, y: 0, width: vp.width, height: vp.height, scale: 1 / vp.deviceScaleFactor! } }) }).catch(() => undefined),
    text: lead + [
      `${p.title || '(no title)'} · ${url}${whole ? `\nWindow ${vp.width}×${vp.height} px (x and y of browser_click and browser_drag are pixels in it).` : ''}`,
      textPart,
      itemsPart,
      problems.length ? `What went wrong on the page:\n${problems.map((x) => `- ${x}`).join('\n')}` : '',
      byUser.length ? `Meanwhile the user used the page in the browser view: ${byUser.join(', ')}. The page may not be as you left it.` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}

// `vision`: the model can see images, so browser_snapshot may send the page as a picture (a canvas, a 3D scene, a layout).
// `key`: the chat whose browser it is (its live view: watchPage).
export function browserTools(dir: string | null, approval: AgentOptions['approval'] = 'ask', mustPlan = false, vision: () => boolean = () => false, key = dir ?? ''): [string, Entry][] {
  const actKey = () => (approval === 'all' || mustPlan ? null : `agent:${dir ?? ''}:browser`); // held: no card for a refusal
  // Stop ends a call that waits on the page
  const during = async <T>(signal: AbortSignal, work: () => Promise<T>) => {
    const stop = () => void closeBrowser(key);
    signal.addEventListener('abort', stop);
    try {
      return await work();
    } finally {
      signal.removeEventListener('abort', stop);
    }
  };
  const at = async (a: Record<string, unknown>) => {
    if (mustPlan) throw new Error(PLAN_FIRST);
    const s = await session(key, dir, false);
    const n = String(a.ref ?? '').replace(/\D/g, ''); // 3, "3", "[3]"
    if (!n) throw new Error('Give ref, the number of the thing in the latest result (or x and y for a point of the window).');
    const el = n ? await s.page.$(`[${REF}="${n}"]`) : null;
    if (!el) throw new Error(`Nothing has the number ${String(a.ref)} on the page now: call browser_snapshot for the current numbers.`);
    // out of the window: scrolled to, smoothly, as the user watches
    await el
      .evaluate((e) => {
        const r = e.getBoundingClientRect();
        if (r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth) return;
        e.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        return new Promise((ok) => (addEventListener('scrollend', ok, { once: true, capture: true }), setTimeout(ok, 1000)));
      })
      .catch(() => undefined);
    // where it is, for the pointer the user sees on the step's picture (as parts of the window, 0 to 1)
    const box = await el.boundingBox();
    const vp = s.page.viewport()!;
    const pointer: [number, number] | undefined = box ? [(box.x + box.width / 2) / vp.width, (box.y + box.height / 2) / vp.height] : undefined;
    // its name, for the step's line
    const name = await el.evaluate((e) => (e.getAttribute('aria-label') || (e as HTMLInputElement).labels?.[0]?.innerText || (e as HTMLElement).innerText || e.getAttribute('placeholder') || e.getAttribute('name') || e.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 60));
    return { s, el, name, pointer };
  };
  // x and y in the window's pixels, or null when the call gave none; refused outside the window
  const point = (s: Session, a: Record<string, unknown>) => {
    if (a.x === undefined || a.x === null || a.x === '' || a.y === undefined || a.y === null || a.y === '') return null;
    const vp = s.page.viewport()!;
    const x = Number(a.x);
    const y = Number(a.y);
    if (!(x >= 0 && x < vp.width && y >= 0 && y < vp.height)) throw new Error(`x and y must be inside the window, which is ${vp.width}×${vp.height} px.`);
    return { x, y, pointer: [x / vp.width, y / vp.height] as [number, number] };
  };
  const now = async () => {
    if (mustPlan) throw new Error(PLAN_FIRST);
    return session(key, dir, false);
  };
  const settle = (s: Session) => s.page.waitForNetworkIdle({ idleTime: 300, timeout: SETTLE_MS }).catch(() => undefined);
  const ref = { type: 'number', description: 'Its [number] in the latest result' };
  // shown to the user over the page as the step runs, as run_command's description
  const description = { type: 'string', description: 'For the user: this step in 3 to 10 words' };
  const xy = { x: { type: 'number', description: 'Or: pixels from the left' }, y: { type: 'number', description: 'Pixels from the top' } };
  return [
    [
      'browser_open',
      {
        def: fn(
          'browser_open',
          'Open a page on this computer to try what you built: a dev server at http://localhost:… (start it first) or an .html file of the folder. Returns its text and a numbered list of what can be clicked or typed in, for the other browser_ tools; each of them returns what it changed. The page stays open.',
          {
            url: { type: 'string', description: 'A local URL (e.g. http://localhost:5173/login) or a file path in the working folder' },
            width: { type: 'number', description: 'Window width in pixels (default 1280; 390 to try it as on a phone)' },
            height: { type: 'number', description: 'Window height in pixels (default 800)' },
            description,
          },
          ['url'],
        ),
        approvalKey: () => null, // it only looks, and only at this computer
        run: (a, signal) =>
          during(signal, async () => {
            const to = addressOf(String(a.url ?? '').trim(), dir);
            if ('why' in to) return { ok: false, text: to.why };
            const { url } = to;
            const s = await session(key, dir, true);
            // Stop came while the browser started: it was not there to close yet
            if (signal.aborted) {
              await closeBrowser(key);
              return { ok: false, text: 'Stopped by the user.' };
            }
            s.blocked = '';
            if (a.width || a.height) {
              s.fit = false;
              const vp = s.page.viewport()!;
              await s.page.setViewport({ width: Math.min(2560, Math.max(320, Number(a.width) || vp.width)), height: Math.min(2000, Math.max(240, Number(a.height) || vp.height)), deviceScaleFactor: vp.deviceScaleFactor });
            }
            const res = await s.page.goto(url, { waitUntil: 'networkidle0', timeout: 30_000 });
            if (res && !res.ok()) s.problems.unshift(`the page answered ${res.status()} ${res.statusText()}`);
            return look(s, dir, '', true);
          }),
      },
    ],
    [
      'browser_snapshot',
      {
        def: fn(
          'browser_snapshot',
          'Read the whole open page again (its text and numbered things), e.g. after waiting for it to load.',
          { look: { type: 'boolean', description: 'Also see it as a picture: for a canvas, a 3D scene, a game or a layout' }, description },
          [],
        ),
        approvalKey: () => null,
        run: (a, signal) =>
          during(signal, async () => {
            const r = await look(await session(key, dir, false), dir, '', true);
            if (a.look !== true && a.look !== 'true') return r;
            if (!vision()) return { ...r, text: `${r.text}\n\n(This model cannot see images: no picture was sent.)` };
            return r.picture ? { ...r, text: `${r.text}\n\nThe page as a picture is in the next message.`, image: { type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${Buffer.from(r.picture).toString('base64')}` } } } : r;
          }),
      },
    ],
    [
      'browser_click',
      {
        def: fn('browser_click', 'Click one thing on the open page by its number, or a point (x, y) of a canvas or a picture. Returns what the click changed.', { ref, ...xy, description }, []),
        approvalKey: actKey,
        run: (a, signal) =>
          during(signal, async () => {
            const s0 = await now();
            const p = point(s0, a);
            if (p) {
              await glide(s0, p.x, p.y);
              await s0.page.mouse.click(p.x, p.y);
              await settle(s0);
              return { ...(await look(s0, dir, `Clicked at ${p.x}, ${p.y}.`)), pointer: p.pointer };
            }
            const { s, el, name, pointer } = await at(a);
            const vp = s.page.viewport()!;
            if (pointer) await glide(s, pointer[0] * vp.width, pointer[1] * vp.height);
            await el.click();
            await settle(s);
            return { ...(await look(s, dir, `Clicked "${name}".`)), pointer };
          }),
      },
    ],
    [
      'browser_type',
      {
        def: fn(
          'browser_type',
          'Type into a field by its number, in place of what it held; for a select, pick the option with that text.',
          { ref, text: { type: 'string', description: 'What to type, or the option to pick' }, enter: { type: 'boolean', description: 'Press Enter afterwards, to send the form (default false)' }, description },
          ['ref', 'text'],
        ),
        approvalKey: actKey,
        run: (a, signal) =>
          during(signal, async () => {
            const { s, el, name, pointer } = await at(a);
            const text = String(a.text ?? '');
            if (await el.evaluate((e) => e.tagName === 'SELECT')) {
              const value = await el.evaluate((e, t) => [...(e as HTMLSelectElement).options].find((o) => o.value === t || o.text.trim() === t)?.value, text);
              if (value === undefined) return { ok: false, text: `The select has no option "${text}": its options are in the list.` };
              await el.select(value);
            } else {
              const vp = s.page.viewport()!;
              if (pointer) await glide(s, pointer[0] * vp.width, pointer[1] * vp.height);
              await el.focus();
              // a field's old text is selected and removed; an editable block (no select()) is typed on to
              if (await el.evaluate((e) => 'select' in e && ((e as HTMLInputElement).select(), true))) await s.page.keyboard.press('Backspace');
              await el.type(text, { delay: Math.min(50, 1500 / Math.max(1, text.length)) }); // as typed, for the user watching
              if (a.enter === true || a.enter === 'true') await el.press('Enter');
            }
            await settle(s);
            return { ...(await look(s, dir, `Typed in "${name}".`)), pointer };
          }),
      },
    ],
    [
      'browser_press',
      {
        def: fn(
          'browser_press',
          "Press keys to try the page's keyboard: shortcuts, Escape, Tab, arrows, a game's keys (hold_ms holds one: w for 1000 ms walks). Click what should get them first (a canvas, a field).",
          {
            keys: { type: 'string', description: 'One key or a combination: "Enter", "Escape", "Tab", "ArrowUp", "Space", "w", "Control+z", "Shift+Tab"' },
            hold_ms: { type: 'number', description: `Hold it down this long, at most ${MAX_HOLD_MS} (default: a quick press)` },
            times: { type: 'number', description: 'Press it this many times, at most 20 (default 1)' },
            description,
          },
          ['keys'],
        ),
        approvalKey: actKey,
        run: (a, signal) =>
          during(signal, async () => {
            const s = await now();
            const parts = String(a.keys ?? '').split('+').map((k) => keyName(k.trim())).filter(Boolean);
            if (!parts.length) return { ok: false, text: 'keys is empty: give a key, e.g. "Enter" or "Control+z".' };
            const hold = Math.min(MAX_HOLD_MS, Math.max(0, Number(a.hold_ms) || 0));
            const times = Math.min(20, Math.max(1, Math.floor(Number(a.times) || 1)));
            const kb = s.page.keyboard;
            try {
              for (let i = 0; i < times; i++) {
                for (const k of parts) await kb.down(k as KeyInput);
                if (hold) await new Promise((ok) => setTimeout(ok, hold));
                for (const k of [...parts].reverse()) await kb.up(k as KeyInput);
              }
            } catch (err) {
              return { ok: false, text: `${(err as Error).message}. Keys are named as in a browser: Enter, Escape, Tab, Backspace, ArrowUp, Space, a, 1, F5, Control, Shift, Alt.` };
            }
            await settle(s);
            await new Promise((ok) => setTimeout(ok, 150)); // a frame or two, for what the keys moved
            return look(s, dir, `Pressed ${parts.map((k) => (k === ' ' ? 'Space' : k)).join('+')}${hold ? ` for ${hold} ms` : ''}${times > 1 ? ` ${times} times` : ''}.`);
          }),
      },
    ],
    [
      'browser_drag',
      {
        def: fn(
          'browser_drag',
          'Press the mouse on a thing (ref) or a point (x, y), move it by dx, dy and let go: to turn a 3D view, move a slider, drag an item or draw. Returns what it changed.',
          {
            ref,
            ...xy,
            dx: { type: 'number', description: 'Pixels to move right (negative: left)' },
            dy: { type: 'number', description: 'Pixels to move down (negative: up)' },
            button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Default left; right often pans a 3D view' },
            description,
          },
          ['dx', 'dy'],
        ),
        approvalKey: actKey,
        run: (a, signal) =>
          during(signal, async () => {
            const s0 = await now();
            const vp = s0.page.viewport()!;
            const p = point(s0, a);
            let from: { x: number; y: number };
            let what: string;
            let s = s0;
            if (p) {
              from = p;
              what = `from ${p.x}, ${p.y}`;
            } else {
              const got = await at(a);
              s = got.s;
              if (!got.pointer) return { ok: false, text: 'That thing is not on the screen: scroll to it first, or give x and y.' };
              from = { x: got.pointer[0] * vp.width, y: got.pointer[1] * vp.height };
              what = `"${got.name}"`;
            }
            const dx = Number(a.dx) || 0;
            const dy = Number(a.dy) || 0;
            const to = { x: Math.min(vp.width - 1, Math.max(0, from.x + dx)), y: Math.min(vp.height - 1, Math.max(0, from.y + dy)) };
            const button = a.button === 'right' || a.button === 'middle' ? a.button : 'left';
            const m = s.page.mouse;
            await glide(s, from.x, from.y);
            await m.down({ button });
            await glide(s, to.x, to.y); // in small moves, as a hand does: a page reads each one
            await m.up({ button });
            await settle(s);
            await new Promise((ok) => setTimeout(ok, 150));
            return { ...(await look(s, dir, `Dragged ${what} by ${dx}, ${dy}${button === 'left' ? '' : ` with the ${button} button`}.`)), pointer: [to.x / vp.width, to.y / vp.height] as [number, number] };
          }),
      },
    ],
    [
      'browser_scroll',
      {
        def: fn(
          'browser_scroll',
          'Scroll the page down or up; with ref, scroll that thing into view.',
          { down: { type: 'number', description: 'Pixels to scroll down (negative: up), e.g. 600' }, ref, description },
          [],
        ),
        approvalKey: () => null, // it only moves the view
        run: (a, signal) =>
          during(signal, async () => {
            if (a.ref !== undefined && a.ref !== null && a.ref !== '') {
              const { s, name, pointer } = await at(a);
              return { ...(await look(s, dir, `Scrolled to "${name}".`)), pointer };
            }
            const s = await now();
            const down = Number(a.down) || 600;
            await showCursor(s);
            // in small turns of the wheel, so it scrolls as a hand does
            const turns = Math.max(1, Math.round(Math.abs(down) / 80));
            for (let i = 0; i < turns; i++) {
              await s.page.mouse.wheel({ deltaY: down / turns });
              await sleep(20);
            }
            await sleep(300); // smooth scrolling
            return look(s, dir, `Scrolled ${down > 0 ? 'down' : 'up'} ${Math.abs(down)} px.`);
          }),
      },
    ],
  ];
}

// The user's hands on the same page, from the browser view: what they do goes straight to it (no approval: it is
// their own click), and the agent's next result says they used it. x and y are parts of the window, 0 to 1.
const part = z.number().min(0).max(1);
export const UserInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open'), url: z.string().trim().min(1).max(2000) }),
  z.object({ kind: z.enum(['back', 'forward', 'reload']) }),
  z.object({ kind: z.literal('mouse'), type: z.enum(['down', 'up', 'move']), x: part, y: part, button: z.enum(['left', 'right', 'middle']).default('left'), count: z.number().int().min(1).max(3).default(1) }),
  z.object({ kind: z.literal('wheel'), x: part, y: part, dx: z.number().min(-10_000).max(10_000), dy: z.number().min(-10_000).max(10_000) }),
  z.object({ kind: z.literal('key'), type: z.enum(['down', 'up']), key: z.string().min(1).max(40) }),
  z.object({ kind: z.literal('text'), text: z.string().min(1).max(20_000) }),
  // scale: the screen's pixels per CSS pixel, for a sharp picture on a scaled screen (125%, 200%)
  z.object({ kind: z.literal('size'), width: z.number().int().min(320).max(2560), height: z.number().int().min(240).max(2000), scale: z.number().min(1).max(4).default(1) }),
]);

// Where the page is, for the view's address bar; open false when no browser is.
export async function pageState(key: string) {
  const s = sessions.get(key);
  if (!s?.browser.connected) return { open: false as const };
  const refused = s.refused; // said once
  s.refused = undefined;
  return { open: true as const, n: s.n, url: s.page.url(), title: await s.page.title().catch(() => ''), refused };
}

// Answered as soon as the page has the input, so the next one is not held up: a link it led to that leaves this
// computer is stopped meanwhile, and pageState says so.
export async function userInput(key: string, dir: string | null, i: z.infer<typeof UserInput>) {
  if (i.kind === 'size') {
    // the view's size, kept for a browser not started yet; the open one's window follows it unless the agent set one
    const size = { width: i.width, height: i.height, deviceScaleFactor: Math.min(2, i.scale) }; // sharper costs more per frame
    viewSize.set(key, size);
    const s = sessions.get(key);
    const vp = s?.page.viewport();
    if (!s?.browser.connected || !s.fit || (vp?.width === size.width && vp.height === size.height && vp.deviceScaleFactor === size.deviceScaleFactor)) return;
    await s.page.setViewport(size);
    if (vp?.width !== size.width || vp.height !== size.height) s.byUser.push(`resized the window to ${i.width}×${i.height} px`);
    return;
  }
  const s = await session(key, dir, i.kind === 'open');
  const note = (what: string) => s.byUser.at(-1) !== what && s.byUser.length < 20 && s.byUser.push(what);
  const nav = { waitUntil: 'domcontentloaded' as const, timeout: 30_000 };
  const vp = s.page.viewport()!;
  const px = (x: number, y: number) => [Math.min(vp.width - 1, x * vp.width), Math.min(vp.height - 1, y * vp.height)] as const;
  if (i.kind === 'open') {
    const to = addressOf(i.url, dir);
    if ('why' in to) throw new Error(to.why);
    s.blocked = '';
    note(`opened ${to.url}`);
    const res = await s.page.goto(to.url, nav);
    if (res && !res.ok()) s.problems.push(`the page answered ${res.status()} ${res.statusText()}`);
  } else if (i.kind === 'back' || i.kind === 'forward' || i.kind === 'reload') {
    note(i.kind === 'reload' ? 'reloaded it' : `went ${i.kind}`);
    await (i.kind === 'back' ? s.page.goBack(nav) : i.kind === 'forward' ? s.page.goForward(nav) : s.page.reload(nav));
  } else if (i.kind === 'mouse') {
    const [x, y] = px(i.x, i.y);
    const how = { button: i.button, clickCount: i.count } as MouseOptions; // clickCount (a double click selects a word) is not in its type, but is read
    await s.page.mouse.move(x, y);
    if (i.type === 'down') {
      note(`clicked at ${Math.round(x)}, ${Math.round(y)}`);
      await s.page.mouse.down(how);
    }
    if (i.type === 'up') {
      await s.page.mouse.up(how);
    }
  } else if (i.kind === 'wheel') {
    await s.page.mouse.move(...px(i.x, i.y));
    await s.page.mouse.wheel({ deltaX: i.dx, deltaY: i.dy });
  } else if (i.kind === 'key') {
    note('typed');
    try {
      await (i.type === 'down' ? s.page.keyboard.down(i.key as KeyInput) : s.page.keyboard.up(i.key as KeyInput));
    } catch {
      // a letter the keyboard layout has no key for ("ư", "é"): typed as text
      if (i.type === 'down' && [...i.key].length === 1) await s.page.keyboard.sendCharacter(i.key);
    }
  } else if (i.kind === 'text') {
    note('pasted text');
    await s.page.keyboard.sendCharacter(i.text);
  }
  // a link it followed is asked for by then; stopped, the page stays as it was, and the agent's next look does not
  // take it for its own
  setTimeout(() => {
    if (!s.blocked) return;
    s.refused = refusal(s.blocked, dir) ?? undefined;
    s.blocked = '';
  }, 150).unref();
}
