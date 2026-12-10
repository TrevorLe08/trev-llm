import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../browser-globals.ts';

const { get, set, setArtifactFocus, setArtifactFull, sidebarVisible, toggleSidebar } = await import('@/state/store.ts');
const { answerAsk, askShowing } = await import('@/components/layout/AskDialog.tsx');
const { componentHtml, pageBridge, withRuntime } = await import('@/components/projects/PageFrame.tsx');

set({ providerId: 'p', model: 'm' });
const calls: string[] = [];
globalThis.fetch = (async (url: string) => (calls.push(url), new Response(JSON.stringify({ text: 'answer' }), { headers: { 'Content-Type': 'application/json' } }))) as typeof fetch;
const tick = () => new Promise((r) => setTimeout(r, 0));
// the next question the bridge asks, answered: null = Cancel, '' = Allow
async function answer(value: string | null, title = 'Let this page use the AI?') {
  await tick();
  const a = askShowing();
  assert.equal(a?.title, title);
  answerAsk(a, value);
}

test('window.trev.complete: a Cancel holds while the page is open, then it asks again; an Allow holds for good', async () => {
  const open = pageBridge('proj', 'f1', 'pages/qa.jsx');
  const first = open('complete', ['Why?']);
  await answer(null);
  await assert.rejects(first, /did not let this page use the AI/);
  await assert.rejects(open('complete', ['Again?']), /asks again when the page is opened again/); // no new question
  await tick();
  assert.equal(askShowing(), null);
  assert.deepEqual(calls, []);

  const reopened = pageBridge('proj', 'f1', 'pages/qa.jsx'); // the page opened again
  const second = reopened('complete', ['Why?']);
  await answer('');
  assert.equal(await second, 'answer');
  assert.equal(await pageBridge('proj', 'f2', 'pages/qa.jsx')('complete', ['More?']), 'answer'); // a new version: still allowed, not asked
  await tick();
  assert.equal(askShowing(), null);
  assert.deepEqual(calls, ['/api/projects/proj/files/f1/complete', '/api/projects/proj/files/f2/complete']);
});

test('window.trev.tool: Cancel/Allow hold case-insensitively per server+tool, and non-object args reject before prompting', async () => {
  calls.length = 0;
  const open = pageBridge('proj', 'f1', 'Dashboard.html');
  await assert.rejects(open('tool', ['Shop', 'sales', ['bad']]), /arguments must be an object/);
  await assert.rejects(open('tool', ['Shop', 'sales', 'bad']), /arguments must be an object/);
  await tick();
  assert.equal(askShowing(), null);

  const first = open('tool', ['Shop', 'sales', {}]);
  await answer(null, 'Let this page call an MCP tool?');
  await assert.rejects(first, /did not let this page call sales of Shop/);
  await assert.rejects(open('tool', ['shop', 'sales', {}]), /asks again when the page is opened again/);
  await tick();
  assert.equal(askShowing(), null);
  assert.deepEqual(calls, []);

  const reopened = pageBridge('proj', 'f1', 'Dashboard.html');
  const second = reopened('tool', ['Shop', 'sales', { q: 'x' }]);
  await answer('', 'Let this page call an MCP tool?');
  await second;
  await pageBridge('proj', 'f2', 'Dashboard.html')('tool', ['SHOP', 'sales', {}]);
  await tick();
  assert.equal(askShowing(), null);

  const other = reopened('tool', ['Shop', 'refunds', {}]);
  await answer(null, 'Let this page call an MCP tool?');
  await assert.rejects(other, /did not let this page call refunds of Shop/);
  assert.deepEqual(calls, ['/api/projects/proj/files/f1/tool', '/api/projects/proj/files/f2/tool']);
});

test('componentHtml escapes both </script and <!-- inside inline scripts', () => {
  const html = componentHtml({ libs: [], script: 'const s = "<!--<script></script>";' });
  assert.ok(!html.includes('<!--<script>'));
  assert.ok(html.includes('<\\!--'));
  assert.ok(html.includes('<\\/script'));
});

test('withRuntime injects color-scheme matching theme and preserves CSP', () => {
  const darkHtml = withRuntime('<!doctype html><html><body></body></html>', true);
  assert.ok(darkHtml.includes('color-scheme:dark'));
  assert.ok(darkHtml.includes('Content-Security-Policy'));
  const lightHtml = withRuntime('<html><body></body></html>', false);
  assert.ok(lightHtml.includes('color-scheme:light'));
});

test('artifactFocus auto-collapses desktop sidebar until toggled back with toggleSidebar', () => {
  set({ narrow: false, showSidebar: true, artifactFocus: false, sidebarPeek: false, artifactFull: false });
  assert.equal(sidebarVisible(get()), true);
  setArtifactFocus(true);
  assert.equal(sidebarVisible(get()), false);
  toggleSidebar();
  assert.equal(sidebarVisible(get()), true);
  setArtifactFull(true);
  assert.equal(get().artifactFull, true);
  setArtifactFocus(false);
  assert.equal(sidebarVisible(get()), true);
  setArtifactFull(false);
});
