import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../browser-globals.ts';

const { set } = await import('@/state/store.ts');
const { answerAsk, askShowing } = await import('@/components/layout/AskDialog.tsx');
const { pageBridge } = await import('@/components/projects/PageFrame.tsx');

set({ providerId: 'p', model: 'm' });
const calls: string[] = [];
globalThis.fetch = (async (url: string) => (calls.push(url), new Response(JSON.stringify({ text: 'answer' }), { headers: { 'Content-Type': 'application/json' } }))) as typeof fetch;
const tick = () => new Promise((r) => setTimeout(r, 0));
// the next question the bridge asks, answered: null = Cancel, '' = Allow
async function answer(value: string | null) {
  await tick();
  const a = askShowing();
  assert.equal(a?.title, 'Let this page use the AI?');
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
