import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Browser, Page } from 'puppeteer-core';
import type { Entry } from '../tools/index.ts';
import { fn } from '../chat/projects.ts';
import { headless, PAGE } from '../chat/video-render.ts';
import { LOCAL } from './screenshot.ts';
import { inDir, type AgentOptions } from './tools.ts';

// The agent's hands on a page it made: a headless browser that stays open between calls, read as text with a number
// on each thing to click or type in (Claude Code's read_page and click by ref), so a model that cannot see images uses
// it too. Only this computer's pages, as screenshot: a link that leaves is not followed. Reading runs freely;
// clicking and typing act on a running program, so they ask like a command.

const REF = 'data-agent-ref';
const MAX_TEXT = 6000; // characters of the page's text in one result
const MAX_ITEMS = 150; // things to click listed in one result
const IDLE_MS = 5 * 60_000; // an unused browser is closed
const SETTLE_MS = 5000; // the longest a click waits for the page to finish loading
// The app's own page and API: an agent clicking there could let its own calls through or change the user's settings.
const OWN = new Set([new URL(PAGE).port, String(process.env.API_PORT ?? 7332)].filter(Boolean));
const PLAN_FIRST = 'Not yet: the user wants to see the plan first. Write it with todo_write, then call ask_user with it in short, and wait for the OK.';

interface Session {
  browser: Browser;
  page: Page;
  problems: string[]; // script errors, failed loads and boxes since the last result
  blocked: string; // an address a click led to, not followed
  timer?: NodeJS.Timeout;
}
const sessions = new Map<string, Session>(); // one per working folder ('' for a run in the app only)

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
  if (OWN.has(u.port)) return "This is the app's own page: the agent does not click in the app it runs in.";
  return null;
}

export async function closeBrowser(dir: string | null) {
  const s = sessions.get(dir ?? '');
  sessions.delete(dir ?? '');
  clearTimeout(s?.timer);
  await s?.browser.close().catch(() => undefined);
}

async function session(dir: string | null, open: boolean) {
  let s = sessions.get(dir ?? '');
  if (s && !s.browser.connected) s = undefined;
  if (!s) {
    if (!open) throw new Error('No page is open: call browser_open first.');
    const browser = await headless();
    const page = await browser.newPage();
    const made: Session = (s = { browser, page, problems: [], blocked: '' });
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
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
    page.on('request', (r) => {
      const leaves = r.isNavigationRequest() && r.frame() === page.mainFrame() && !!refusal(r.url(), dir);
      if (leaves) made.blocked = r.url();
      void (leaves ? r.abort() : r.continue()).catch(() => undefined);
    });
    sessions.set(dir ?? '', s);
  }
  clearTimeout(s.timer);
  s.timer = setTimeout(() => void closeBrowser(dir), IDLE_MS).unref();
  return s;
}

// The page as text: what it says, then each thing to click or type in with its number. Model-facing.
// `did`: what the call just did, as the first line (the chat shows it on the step: client lib/tool-label.ts).
async function look(s: Session, dir: string | null, did = '') {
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
  const text = p.text.replace(/\n{3,}/g, '\n\n').trim();
  const one = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const items = p.items.map((it, i) =>
    [`[${i + 1}] ${it.kind} "${it.names.map(one).find(Boolean) ?? ''}"`, it.value !== null && `= "${one(it.value)}"`, it.options && `(options: ${it.options.map(one).join(', ')})`, it.on && '(on)', it.disabled && '(disabled)'].filter(Boolean).join(' '),
  );
  return {
    ok: true,
    picture: await s.page.screenshot({ type: 'jpeg', quality: 60 }).catch(() => undefined), // for the user to watch
    text: lead + [
      `${p.title || '(no title)'} · ${s.page.url()}`,
      `Text of the page:\n${text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…[cut]` : text || '(none)'}`,
      `What you can click or type in (the numbers change with every call: use the ones below):\n${items.join('\n') || '(nothing)'}${p.more ? `\n…[only the first ${MAX_ITEMS}]` : ''}`,
      problems.length ? `What went wrong on the page:\n${problems.map((x) => `- ${x}`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}

export function browserTools(dir: string | null, approval: AgentOptions['approval'] = 'ask', mustPlan = false): [string, Entry][] {
  const actKey = () => (approval === 'all' || mustPlan ? null : `agent:${dir ?? ''}:browser`); // held: no card for a refusal
  // Stop ends a call that waits on the page
  const during = async <T>(signal: AbortSignal, work: () => Promise<T>) => {
    const stop = () => void closeBrowser(dir);
    signal.addEventListener('abort', stop);
    try {
      return await work();
    } finally {
      signal.removeEventListener('abort', stop);
    }
  };
  const at = async (a: Record<string, unknown>) => {
    if (mustPlan) throw new Error(PLAN_FIRST);
    const s = await session(dir, false);
    const n = String(a.ref ?? '').replace(/\D/g, ''); // 3, "3", "[3]"
    const el = n ? await s.page.$(`[${REF}="${n}"]`) : null;
    if (!el) throw new Error(`Nothing has the number ${String(a.ref)} on the page now: call browser_snapshot for the current numbers.`);
    // its name, for the step's line
    const name = await el.evaluate((e) => (e.getAttribute('aria-label') || (e as HTMLInputElement).labels?.[0]?.innerText || (e as HTMLElement).innerText || e.getAttribute('placeholder') || e.getAttribute('name') || e.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 60));
    return { s, el, name };
  };
  const settle = (s: Session) => s.page.waitForNetworkIdle({ idleTime: 300, timeout: SETTLE_MS }).catch(() => undefined);
  const ref = { type: 'number', description: 'The number in [ ] of the thing, from the latest result' };
  return [
    [
      'browser_open',
      {
        def: fn(
          'browser_open',
          'Open a page on this computer in a browser to use it: a dev server at http://localhost:… (start it first), or an .html file of the working folder. Returns the text of the page and a numbered list of what can be clicked or typed in; then use browser_click and browser_type with those numbers to try what you built (a form, a button, a menu), and read the result each one returns. The page stays open between calls.',
          { url: { type: 'string', description: 'A local URL (e.g. http://localhost:5173/login) or a file path in the working folder' } },
          ['url'],
        ),
        approvalKey: () => null, // it only looks, and only at this computer
        run: (a, signal) =>
          during(signal, async () => {
            const target = String(a.url ?? '').trim();
            let url = target;
            if (!/^[a-z][a-z0-9+.-]+:/i.test(target)) { // "C:\…" is a path, not an address
              if (!dir) return { ok: false, text: 'This run has no working folder: give a local URL (http://localhost:…).' };
              const file = inDir(dir, target);
              if (!existsSync(file) || statSync(file).isDirectory()) return { ok: false, text: `No file ${target}` };
              url = pathToFileURL(file).href;
            }
            const why = refusal(url, dir);
            if (why) return { ok: false, text: why };
            const s = await session(dir, true);
            s.blocked = '';
            const res = await s.page.goto(url, { waitUntil: 'networkidle0', timeout: 30_000 });
            if (res && !res.ok()) s.problems.unshift(`the page answered ${res.status()} ${res.statusText()}`);
            return look(s, dir);
          }),
      },
    ],
    [
      'browser_snapshot',
      {
        def: fn('browser_snapshot', 'Read the open page again (its text and the numbered things to click or type in), e.g. after waiting for something to load.', {}, []),
        approvalKey: () => null,
        run: (_a, signal) => during(signal, async () => look(await session(dir, false), dir)),
      },
    ],
    [
      'browser_click',
      {
        def: fn('browser_click', 'Click one thing on the open page by its number. Returns the page as it is after the click.', { ref }, ['ref']),
        approvalKey: actKey,
        run: (a, signal) =>
          during(signal, async () => {
            const { s, el, name } = await at(a);
            await el.click();
            await settle(s);
            return look(s, dir, `Clicked "${name}".`);
          }),
      },
    ],
    [
      'browser_type',
      {
        def: fn(
          'browser_type',
          'Type into a field of the open page by its number, in place of what it held; for a select, pick the option with that text. Returns the page as it is afterwards.',
          { ref, text: { type: 'string', description: 'What to type, or the option to pick' }, enter: { type: 'boolean', description: 'Press Enter afterwards, to send the form (default false)' } },
          ['ref', 'text'],
        ),
        approvalKey: actKey,
        run: (a, signal) =>
          during(signal, async () => {
            const { s, el, name } = await at(a);
            const text = String(a.text ?? '');
            if (await el.evaluate((e) => e.tagName === 'SELECT')) {
              const value = await el.evaluate((e, t) => [...(e as HTMLSelectElement).options].find((o) => o.value === t || o.text.trim() === t)?.value, text);
              if (value === undefined) return { ok: false, text: `The select has no option "${text}": its options are in the list.` };
              await el.select(value);
            } else {
              await el.focus();
              // a field's old text is selected and removed; an editable block (no select()) is typed on to
              if (await el.evaluate((e) => 'select' in e && ((e as HTMLInputElement).select(), true))) await s.page.keyboard.press('Backspace');
              await el.type(text);
              if (a.enter === true || a.enter === 'true') await el.press('Enter');
            }
            await settle(s);
            return look(s, dir, `Typed in "${name}".`);
          }),
      },
    ],
  ];
}
