// Takes the Help screenshots from the sandbox app (run.mjs starts it, seed.mjs fills it), light and dark.
// Writes client/public/help-img/<name>-<light|dark>.png, or to OUT when set.
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const require = createRequire(`${ROOT}/server/package.json`);
const puppeteer = require('puppeteer-core');
const OUT = process.env.OUT ?? `${ROOT}/client/public/help-img`;
const APP = 'http://localhost:7381'; // run.mjs starts the sandbox app there
mkdirSync(OUT, { recursive: true });

const api = (url) => fetch(`${APP}/api${url}`).then((r) => r.json());
const chats = await api('/conversations');
const chat = (t) => chats.find((c) => c.title === t).id;
const trevs = await api('/projects');
const thesis = trevs.find((p) => p.name === 'Renewable energy thesis').id;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STATE = { providerId: '9router', model: 'gemini-4-neon', theme: 'system', effort: 'medium', agentEffort: 'high', showParams: true };

let page;
async function open(url, { w = 1024, h = 820, sidebar = false, wait = 1200 } = {}) {
  await page.setViewport({ width: w, height: h });
  await page.evaluate((s) => {
    const old = JSON.parse(localStorage.getItem('web-genai') ?? '{"state":{},"version":3}');
    localStorage.setItem('web-genai', JSON.stringify({ ...old, state: { ...old.state, ...s } }));
  }, { ...STATE, showSidebar: sidebar });
  await page.goto(APP + url, { waitUntil: 'networkidle0' });
  await page.addStyleTag({ content: '[data-sonner-toaster]{display:none!important}' }); // no "saved" toasts in the shots
  await page.mouse.move(w - 1, h - 1);
  await sleep(wait);
}
// the page without the narrow icon rail on the left (shown while the sidebar is hidden)
async function main(file) {
  const rail = await page.evaluate(() => {
    const a = [...document.querySelectorAll('aside')].find((e) => e.getBoundingClientRect().width < 80 && e.getBoundingClientRect().height > 300);
    return a ? Math.ceil(a.getBoundingClientRect().right) : 0;
  });
  const v = page.viewport();
  await page.screenshot({ captureBeyondViewport: false, path: file, clip: { x: rail, y: 0, width: v.width - rail, height: v.height } });
}
async function el(file, selector, pad = 0) {
  const r = await page.evaluate(
    (sel) => {
      const e = typeof sel === 'string' ? document.querySelector(sel) : null;
      if (!e) return null;
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    },
    selector,
  );
  if (!r) throw new Error(`not found: ${selector}`);
  await page.screenshot({ captureBeyondViewport: false, path: file, clip: { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.width + 2 * pad, height: r.height + 2 * pad } });
}
// waits for CSS animations and transitions to end (menus fade and zoom in)
const settle = () => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity), { timeout: 5000 }).catch(() => {});
const click = async (selector) => {
  await page.locator(selector).click();
  await sleep(300);
  await settle();
};

// the box around several elements (selectors, or [x, y] points), with some room
async function around(file, sels, pad = 8) {
  const r = await page.evaluate((sels) => {
    const rs = sels.map((s) => document.querySelector(s)?.getBoundingClientRect()).filter(Boolean);
    if (!rs.length) return null;
    const x = Math.min(...rs.map((b) => b.left)), y = Math.min(...rs.map((b) => b.top));
    return { x, y, width: Math.max(...rs.map((b) => b.right)) - x, height: Math.max(...rs.map((b) => b.bottom)) - y };
  }, sels);
  if (!r) throw new Error(`not found: ${sels}`);
  const v = page.viewport();
  const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad);
  await page.screenshot({ captureBeyondViewport: false, path: file, clip: { x, y, width: Math.min(v.width - x, r.width + 2 * pad), height: Math.min(v.height - y, r.height + 2 * pad) } });
}
// marks the nearest ancestor of the element with this text that matches `up`, so a CSS selector can reach it
async function mark(text, up, id) {
  const ok = await page.evaluate((text, up, id) => {
    const e = [...document.querySelectorAll('*')].find((x) => x.childElementCount === 0 && x.textContent.trim() === text);
    const t = e?.closest(up);
    if (t) t.setAttribute('data-shot', id);
    return !!t;
  }, text, up, id);
  if (!ok) throw new Error(`no ${up} around "${text}"`);
  return `[data-shot="${id}"]`;
}
const POP = '[data-radix-popper-content-wrapper]';

const SHOTS = {
  chat: async (f) => {
    await open(`/chat/${chat('Biology exam revision plan')}`, { w: 1240 });
    await main(f);
  },
  context: async (f) => {
    await open(`/chat/${chat('Biology exam revision plan')}`, { w: 1240 });
    await el(f, 'aside[class*="bg-sidebar/50"]');
  },
  'model-picker': async (f) => {
    await open('/', { w: 1024, h: 820 });
    await click('.composer-frame ::-p-text(Gemini 4 Neon)');
    await around(f, [POP, '.composer-frame button[aria-expanded="true"]'], 10);
  },
  slash: async (f) => {
    await open(`/chat/${chat('Photosynthesis in two sentences')}`, { w: 1240 });
    await page.click('textarea[aria-label="Message"]');
    await page.keyboard.type('/');
    await sleep(600);
    await around(f, ['[role="listbox"]', '.composer-frame'], 10);
  },
  search: async (f) => {
    await open('/', { w: 1024 });
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyK');
    await page.keyboard.up('Control');
    await sleep(700);
    await settle();
    await page.evaluate(() => {
      const box = [...document.querySelectorAll('[role="dialog"]')].filter((d) => { const r = d.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; })[0];
      box.setAttribute('data-shot', 'search');
    });
    await el(f, '[data-shot="search"]');
  },
  'project-side': async (f) => {
    await open(`/trevs/${thesis}/chat/${chat('Summary of chapter 2')}`, { w: 1240 });
    await page.evaluate(() => {
      let e = [...document.querySelectorAll('a')].find((a) => a.textContent.includes('Add or manage on the Trev page'));
      const end = e.getBoundingClientRect().bottom + 20;
      while (e && e.getBoundingClientRect().top > 2) e = e.parentElement;
      e.setAttribute('data-shot', 'trev-panel');
      e.setAttribute('data-end', String(end));
    });
    const r = await page.evaluate(() => {
      const e = document.querySelector('[data-shot="trev-panel"]');
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: Number(e.dataset.end) - b.y };
    });
    await page.screenshot({ captureBeyondViewport: false, path: f, clip: r });
  },
  'provider-add': async (f) => {
    await open('/settings/providers', { w: 1024, h: 1000 });
    await click('::-p-text(Add provider)');
    const service = await mark('Service', 'form, [role="dialog"], .rounded-xl', 'add');
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), service);
    await click(`${service} [role="combobox"]`);
    await click('[role="option"] ::-p-text(Google Gemini)');
    await page.mouse.move(1, 1);
    await sleep(500);
    await el(f, service);
  },
  'provider-service': async (f) => {
    await open('/settings/providers', { w: 1024, h: 1000 });
    await click('::-p-text(Add provider)');
    const service = await mark('Service', 'form, [role="dialog"], .rounded-xl', 'add');
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), service);
    await click(`${service} [role="combobox"]`);
    await sleep(800);
    await around(f, [`${service} [role="combobox"]`, '[role="listbox"]', `${service} label`], 12);
  },
  'embedding-local': async (f) => {
    await open('/models?tab=embedding', { w: 1100, h: 900 });
    await click('section[aria-label="Models to pick from"] [role="combobox"]');
    await click('[role="option"] ::-p-text(llama.cpp)');
    await sleep(1200);
    await el(f, 'section[aria-label="Models to pick from"]');
  },
  'embedding-confirm': async (f) => {
    await fetch(`${APP}/api/settings/embedding`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"choice":null}' });
    await open('/models?tab=embedding', { w: 1100, h: 900 });
    await click('section[aria-label="Models to pick from"] [role="combobox"]');
    await click('[role="option"] ::-p-text(Google Gemini)');
    await sleep(1000);
    await click('[aria-label="More for gemini-embedding-001"]');
    await click('[role="menuitem"] ::-p-text(Use this model)');
    await sleep(500);
    await el(f, '[role="alertdialog"], [role="dialog"]:not([aria-label="Sidebar"])');
  },
  'embedding-tab': async (f) => {
    await open('/models?tab=embedding', { w: 1100, h: 1400 });
    if (!(await page.$('[role="progressbar"]'))) {
      await click('section[aria-label="Models to pick from"] [role="combobox"]');
      await click('[role="option"] ::-p-text(Google Gemini)');
      await sleep(1000);
      await click('[aria-label="More for gemini-embedding-001"]');
      await click('[role="menuitem"] ::-p-text(Use this model)');
      await click('::-p-text(Send to Google Gemini)');
    }
    await click('::-p-text(Embed all sources now)').catch(() => {});
    await sleep(4000);
    await page.mouse.move(1099, 1399);
    const card = await page.evaluate(() => {
      let e = document.querySelector('[role="progressbar"]');
      while (e && !/rounded-xl/.test(e.className)) e = e.parentElement;
      e.setAttribute('data-shot', 'embed-card');
      return '[data-shot="embed-card"]';
    });
    await el(f, card, 1);
  },
  privacy: async (f) => {
    await open('/settings/privacy', { h: 800 });
    await main(f);
  },
  personalization: async (f) => {
    await open('/settings/personalization', { h: 800 });
    await main(f);
  },
  'mcp-add': async (f) => {
    await open('/mcp');
    await click('::-p-text(Add server)');
    await el(f, '[role="dialog"]:not([aria-label="Sidebar"])');
  },
  'icon-picker': async (f) => {
    await open('/models');
    await click('[aria-label*="ydrogen"][title="Change the icon"]');
    await sleep(700);
    await el(f, POP);
  },
  composer: async (f) => {
    await open('/');
    await el(f, '.composer-frame', 0).then(async () => {
      const r = await page.evaluate(() => {
        const a = document.querySelector('.composer-frame').getBoundingClientRect();
        const b = document.querySelector('.composer-frame').parentElement.getBoundingClientRect();
        return { x: a.x - 10, y: a.y - 10, width: a.width + 20, height: b.bottom - a.y + 4 };
      });
      await page.screenshot({ captureBeyondViewport: false, path: f, clip: r });
    });
  },
  sidebar: async (f) => {
    await open('/', { w: 1280, sidebar: true });
    await el(f, 'aside.bg-sidebar');
  },
  models: async (f) => {
    await open('/models');
    await main(f);
  },
  'models-agent': async (f) => {
    await open('/models?tab=roles', { h: 760 });
    await main(f);
  },
  usage: async (f) => {
    await open('/usage');
    await click('::-p-text(7 days)');
    await sleep(800);
    await main(f);
  },
  'usage-filters': async (f) => {
    await open('/usage');
    await click('::-p-text(7 days)');
    await click('::-p-text(Show filters)');
    await click('::-p-text(Chat replies)').catch(() => {});
    await click('::-p-text(Studio)').catch(() => {});
    await sleep(800);
    await main(f);
  },
  agent: async (f) => {
    await open('/agent');
    await click('section[aria-label="Where it works"] ::-p-text(study-app)');
    await main(f);
  },
  skills: async (f) => {
    await open('/skills');
    await main(f);
  },
  project: async (f) => {
    await open(`/trevs/${thesis}`);
    await main(f);
  },
};

const only = process.argv.slice(2);
// the browsers the app's own video export looks for (server/src/chat/video-render.ts)
const BROWSER = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
].find((p) => existsSync(p));
if (!BROWSER) throw new Error('No Edge or Chrome found');
const browser = await puppeteer.launch({ executablePath: BROWSER, headless: true, userDataDir: path.join(process.env.SHOTS_DIR, 'profile'), args: ['--hide-scrollbars', '--force-device-scale-factor=1'] });
page = await browser.newPage();
await page.goto(APP, { waitUntil: 'networkidle0' });
for (const theme of ['light', 'dark']) {
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
  for (const [name, take] of Object.entries(SHOTS)) {
    if (only.length && !only.includes(name)) continue;
    try {
      await take(path.join(OUT, `${name}-${theme}.png`));
      console.log('ok', name, theme);
    } catch (e) {
      console.log('FAIL', name, theme, e.message.split('\n')[0]);
    }
  }
}
await browser.close();
