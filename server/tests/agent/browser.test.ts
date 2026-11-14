import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { browserTools, closeBrowser } = await import('../../src/agent/browser.ts');

const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'webgenai-browser-')));
after(async () => {
  await closeBrowser(work);
  rmSync(work, { recursive: true, force: true });
});
writeFileSync(
  path.join(work, 'page.html'),
  `<title>Greeter</title>
  <label>Name <input id="n" value="old"></label>
  <select aria-label="Tone"><option value="hi">Hello</option><option value="yo">Hey</option></select>
  <button onclick="out.textContent = tone.value + ' ' + n.value">Greet</button>
  <button style="display:none">Hidden</button>
  <a href="https://example.com/away">Away</a>
  <p id="out"></p>
  <script>const tone = document.querySelector('select')</script>`,
);

const tools = (approval: 'ask' | 'edits' | 'all' = 'ask', mustPlan = false, dir: string | null = work) => new Map(browserTools(dir, approval, mustPlan));
const run = (name: string, args: object = {}, t = tools()) => t.get(name)!.run(args as never, new AbortController().signal);
const ref = (text: string, what: string) => Number(new RegExp(`\\[(\\d+)\\] ${what}`).exec(text)?.[1]);
const browser = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].some(existsSync) || !!process.env.BROWSER_PATH;

test('browser: opens a page of the folder, types, picks, clicks, and does not follow a link to the web', { skip: !browser && 'no Edge or Chrome here' }, async () => {
  const opened = await run('browser_open', { url: 'page.html' });
  assert.equal(opened.ok, true, opened.text);
  assert.match(opened.text, /^Greeter · file:/);
  assert.match(opened.text, /\[\d+\] input text "Name" = "old"/);
  assert.match(opened.text, /\[\d+\] select "Tone" = "hi" \(options: Hello, Hey\)/);
  assert.doesNotMatch(opened.text, /Hidden/);

  const typed = await run('browser_type', { ref: ref(opened.text, 'input text'), text: 'Trev' });
  assert.match(typed.text, /input text "Name" = "Trev"/); // in place of "old"
  const picked = await run('browser_type', { ref: `[${ref(typed.text, 'select')}]`, text: 'Hey' });
  assert.match(picked.text, /select "Tone" = "yo"/);
  assert.match((await run('browser_type', { ref: ref(picked.text, 'select'), text: 'Nope' })).text, /no option "Nope"/);
  const clicked = await run('browser_click', { ref: ref(picked.text, 'button "Greet"') });
  assert.match(clicked.text, /^Clicked "Greet"\.\n\nGreeter · file:[\s\S]*Text of the page:[\s\S]*yo Trev/);
  assert.equal(Buffer.from(clicked.picture!).subarray(0, 2).toString('hex'), 'ffd8'); // a JPEG of the page, for the user
  assert.match(typed.text, /^Typed in "Name"\./);
  assert.match((await run('browser_snapshot')).text, /yo Trev/);

  const away = await run('browser_click', { ref: ref(clicked.text, 'link "Away"') });
  assert.equal(away.ok, false);
  assert.match(away.text, /example\.com\/away was not opened\. Only pages on this computer/);
  await assert.rejects(run('browser_click', { ref: 1 }), /Nothing has the number 1/);
});

test('browser: what it refuses, and when it asks', async () => {
  assert.match((await run('browser_open', { url: 'https://example.com' })).text, /Only pages on this computer/);
  assert.match((await run('browser_open', { url: `http://localhost:${process.env.API_PORT ?? 7332}/` })).text, /the app's own page/);
  assert.match((await run('browser_open', { url: 'nope.html' })).text, /No file nope\.html/);
  assert.match((await run('browser_open', { url: 'page.html' }, tools('ask', false, null))).text, /no working folder/);
  await assert.rejects(run('browser_open', { url: '../outside.html' }), /outside the working folder/);
  await assert.rejects(run('browser_click', { ref: 1 }, tools('ask', false, null)), /No page is open/);
  await assert.rejects(run('browser_click', { ref: 1 }, tools('ask', true)), /plan first/);

  const key = (approval: 'ask' | 'edits' | 'all', name: string, mustPlan = false) => tools(approval, mustPlan).get(name)!.approvalKey({});
  assert.equal(key('ask', 'browser_open'), null);
  assert.equal(key('ask', 'browser_click'), `agent:${work}:browser`);
  assert.equal(key('edits', 'browser_type'), `agent:${work}:browser`);
  assert.equal(key('all', 'browser_click'), null);
  assert.equal(key('ask', 'browser_click', true), null); // refused, so no card
});
