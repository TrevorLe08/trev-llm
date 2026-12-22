import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Deck } from '../../src/chat/slides.ts';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { z } from 'zod';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.STUDIO_RETRY_MS = '10';
process.env.STREAM_IDLE_MS = '100';
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { KINDS, parseShape, request, studioInput, studioSample, verifyCites } = await import('../../src/chat/studio.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');

// OpenAI-compatible mock: each request takes the next scripted reply; an HTTP status instead fails it.
// think: ms of silence after an empty first chunk, as a gateway sends while the model thinks; stall: goes silent after its words.
type Reply = { content?: string; finish?: string | null; status?: number; think?: number; stall?: boolean };
let script: Reply[] = [];
const seen: { messages: { role: string; content: string }[]; reasoning_effort?: string }[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model', capabilities: { reasoning: true } }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    seen.push(JSON.parse(raw));
    const r = script.shift() ?? { content: 'no more replies' };
    if (r.status) return void res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'The model is overloaded' } }));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const answer = () => {
      res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: r.content ?? '' } }] }));
      if (r.stall) return;
      res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: r.finish === undefined ? 'stop' : r.finish }] }));
      res.write(chunk({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } }));
      res.end('data: [DONE]\n\n');
    };
    if (!r.think) return answer();
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] }));
    setTimeout(answer, r.think);
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'cloud', 'Cloud', 'openai', 'http://127.0.0.1:1/v1', '', 'cloud');

const app = express().use(express.json()).use('/notebooks', notebooks);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
type Verified = { verified: boolean };
type Out = { id: string; status: string; title: string; content: { points: ({ text: string } & Verified)[]; sections: (Verified & { checks?: unknown[] })[]; rows: Verified[]; summary?: { sections: Verified[] }; faq?: Verified[]; table?: { columns: string[]; rows: Verified[] }; cards: { front: string; verified: boolean; page: number | null; source: string }[]; questions: { options: string[]; answer: number; verified: boolean; page: number | null }[] } | null; error: string | null; tries: number; tokens: number | null; sources: { name: string; part: string }[] };
const card = { front: 'RAM', back: 'RAM lưu dữ liệu tạm.', source: 'notes.md', quote: 'RAM lưu dữ liệu tạm' };
const point = (title: string) => JSON.stringify({ title, cards: [card, card, card] });
// Starts one and waits until it is no longer running.
async function make(id: string, replies: Reply[], kind = 'flashcards', options?: object, conversationId?: string) {
  script = replies;
  seen.length = 0;
  const started = (await call('POST', `/notebooks/${id}/studio`, { kind, providerId: 'lm', model: 'main', options, conversationId })).data as Out[];
  for (let i = 0; i < 100; i++) {
    const o = ((await call('GET', `/notebooks/${id}/studio`)).data as Out[]).find((x) => x.id === started[0].id)!;
    if (o.status !== 'running') return o;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still running');
}

test('parseShape: fences and words around the object are fine; bad JSON or shape says what is wrong', () => {
  const shape = z.object({ title: z.string(), points: z.array(z.string()).min(1) });
  assert.deepEqual(parseShape('Here:\n```json\n{"title":"T","points":["a"]}\n```', shape), { ok: true, value: { title: 'T', points: ['a'] } });
  assert.deepEqual(parseShape('no object', shape), { ok: false, error: 'there is no JSON object in it' });
  // braces in the words around the block (LaTeX) do not spoil it; ``` inside the JSON's strings do not cut it short
  assert.deepEqual(parseShape('Note $\\frac{1}{2}$:\n```json\n{"title":"T","points":["a"]}\n```\nSee $x^{2}$.', shape), { ok: true, value: { title: 'T', points: ['a'] } });
  assert.deepEqual(parseShape('```json\n{"title":"T","points":["```js\\nx\\n```"]}\n```', shape), { ok: true, value: { title: 'T', points: ['```js\nx\n```'] } });
  assert.match((parseShape('{"title": "T", "points": ["a",', shape) as { error: string }).error, /^there is no JSON object|^it is not valid JSON/);
  assert.match((parseShape('{"title":"T","points":[}', shape) as { error: string }).error, /^it is not valid JSON/);
  assert.match((parseShape('{"title":"T","points":[]}', shape) as { error: string }).error, /^it does not have the right shape: points:/);
  // raw line breaks and tabs in a string, and LaTeX's \( \{ : repaired, not sent back to the model
  assert.deepEqual(parseShape('{"title":"Deck\n\tone","points":["$\\{x\\}$ and \\(y\\)", "a \\"q\\" \\n b"]}', shape), {
    ok: true,
    value: { title: 'Deck\n\tone', points: ['$\\{x\\}$ and \\(y\\)', 'a "q" \n b'] },
  });
});

test('studioInput: whole sources while they fit, then one cut short, then none', () => {
  const src = (id: string, text: string) => ({ id, name: `${id}.md`, text, selected: 1 }) as Parameters<typeof studioInput>[0][number];
  const r = studioInput([src('a', 'x'.repeat(4000)), src('b', 'y'.repeat(8000)), src('c', 'z'.repeat(400))], 2000);
  assert.deepEqual(r.used.map((u) => u.part), ['all', 'part', 'none']);
  assert.match(r.text, /^--- Source: a\.md ---\nx+\n\n--- Source: b\.md ---\ny+$/);
  assert.ok(r.text.length < 4000 + 8000);
});

test('studioSample: a big source gets passages spread over all of it, or the ones on the topic, within its share', async () => {
  const lines = Array.from({ length: 300 }, (_, i) => `Line ${i} explains the idea number ${i} of this long book in plain words${i >= 150 && i < 156 ? ' and the zebra' : ''}.`);
  const text = lines.join('\n');
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'big', 'big.md', 'text/plain', text.length, text, Date.now());
  writeFileSync(path.join(UPLOAD_DIR, 'big'), text);
  const big = { id: 'big', name: 'big.md', text, selected: 1 } as Parameters<typeof studioInput>[0][number];
  const { estTokens } = await import('../../src/chat/context.ts');

  const spread = await studioSample([big], 2000);
  assert.deepEqual(spread.used.map((u) => u.part), ['part']);
  assert.ok(estTokens(spread.text) < 2100, `${estTokens(spread.text)} tokens`);
  assert.match(spread.text, /Line 0 /); // the start...
  assert.match(spread.text, /Line 2[0-9][0-9] /); // ...and the end are both in it
  assert.match(spread.text, /^--- Source: big\.md ---\n\[Excerpts/);

  const focused = await studioSample([big], 2000, 'zebra');
  assert.match(focused.text, /zebra/);
  assert.doesNotMatch(focused.text, /Line 0 /);
  assert.ok(estTokens(focused.text) < estTokens(spread.text)); // only what matches, not the whole share
});

test('studioSample with a topic: passages of all the sources compete, so a source that does not match gets none', async () => {
  const mk = (id: string, word: string) => {
    const t = Array.from({ length: 120 }, (_, i) => `Row ${i} of ${id} says ${i === 60 ? word : 'nothing special'} in plain words.`).join('\n');
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, `${id}.md`, 'text/plain', t.length, t, Date.now());
    writeFileSync(path.join(UPLOAD_DIR, id), t);
    return { id, name: `${id}.md`, text: t, selected: 1 } as Parameters<typeof studioInput>[0][number];
  };
  const r = await studioSample([mk('d1', 'quokka'), mk('d2', 'wombat'), mk('d3', 'dingo')], 3000, 'quokka');
  assert.deepEqual(r.used.map((u) => u.part), ['part', 'none', 'none']);
  assert.match(r.text, /quokka/);
});

test('studioSample: a tiny source next to a big one is sent whole, not left out as too small', async () => {
  const add = (id: string, t: string) => {
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, `${id}.md`, 'text/plain', t.length, t, Date.now());
    writeFileSync(path.join(UPLOAD_DIR, id), t);
    return { id, name: `${id}.md`, text: t, selected: 1 } as Parameters<typeof studioInput>[0][number];
  };
  const big = add('bigone', Array.from({ length: 400 }, (_, i) => `Row ${i} of a long book in plain words.`).join('\n'));
  const tiny = add('tinyone', 'Ghi chú ngắn.');
  const r = await studioSample([big, tiny], 1000);
  assert.deepEqual(r.used.map((u) => [u.id, u.part]), [['bigone', 'part'], ['tinyone', 'all']]);
  assert.match(r.text, /Ghi chú ngắn\./);
});

test('routeHits: with several sources, at most 5 passages each and only the sources that match about as well as the best', async () => {
  const { routeHits } = await import('../../src/chat/notebooks.ts');
  const p = (id: number, doc: string, score: number) => ({ id, attachment_id: doc, score, text: '', start: 0, page: null, heading: '' });
  const hits = [p(1, 'a', 10), p(2, 'a', 9), p(3, 'a', 8), p(4, 'a', 7), p(5, 'a', 6), p(8, 'a', 5), p(9, 'b', 14), p(6, 'c', 1), p(7, 'd', 6)];
  assert.deepEqual(routeHits(hits, 4).map((h) => h.id), [9, 1, 2, 3, 4, 5]); // 6th of a: over the cap; c and d: under 30% of a's 40
  assert.deepEqual(routeHits(hits, 1), hits); // one source: untouched
  assert.deepEqual(routeHits([], 3), []);
});

test('history: an earlier tool result is sent again cut to its start, with a note saying how much was left out', async () => {
  const { oldResult, OLD_RESULT } = await import('../../src/chat/history.ts');
  assert.equal(oldResult('short'), 'short');
  assert.equal(oldResult(undefined), '');
  const cut = oldResult('x'.repeat(OLD_RESULT + 500));
  assert.ok(cut.startsWith('x'.repeat(OLD_RESULT) + '\n…[500 more characters'));
});

test('studio: retries with the error, starts over after a cut-off or an outage, gives up clearly', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Study' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'src', 'notes.md', 'text/plain', 20, 'RAM lưu dữ liệu tạm.', Date.now());
  writeFileSync(path.join(UPLOAD_DIR, 'src'), 'RAM lưu dữ liệu tạm.');
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'src' }] });

  // a card has to say where it comes from: one without is told so, and an invented quote is marked
  const bare = { front: 'RAM', back: 'a' };
  const made = { ...bare, source: 'notes.md', quote: 'Một câu không có trong nguồn' };
  let cited = await make(id, [{ content: JSON.stringify({ title: 'T', cards: [bare, bare, bare] }) }, { content: JSON.stringify({ title: 'T', cards: [made, made, made] }) }]);
  assert.match(seen[1].messages.at(-1)!.content, /cards\.0/);
  assert.deepEqual(cited.content?.cards.map((p) => p.verified), [false, false, false]);

  // not JSON, then right: the retry is told what was wrong
  let o = await make(id, [{ content: 'Sure! Here are the points.' }, { content: point('RAM') }]);
  assert.deepEqual([o.status, o.title, o.content?.cards.map((p) => [p.front, p.verified]), o.tries, o.tokens], ['done', 'RAM', Array(3).fill(['RAM', true]), 2, 220]);
  assert.deepEqual(o.sources, [{ id: 'src', name: 'notes.md', part: 'all' }]);
  assert.equal(seen[0].reasoning_effort, 'low'); // a thinking model is kept from spending far more on thinking than on the sources
  assert.match(seen[0].messages[1].content, /^--- Source: notes\.md ---\nRAM lưu[\s\S]*flashcards/); // the sources first, so a prompt cache reuses them
  assert.match(seen[1].messages.at(-1)!.content, /cannot be used: there is no JSON object in it/);
  await make(id, [{ content: point('RAM') }], 'flashcards', { thinking: 'high' });
  assert.equal(seen[0].reasoning_effort, 'high'); // unless more was asked for

  // cut off at the limit, then an outage: both start over (no "carry on" from half an object)
  o = await make(id, [{ content: '{"title":"RAM","car', finish: 'length' }, { status: 503 }, { content: point('Bộ nhớ') }]);
  assert.deepEqual([o.status, o.title], ['done', 'Bộ nhớ']);
  assert.equal(seen[1].messages.length, 2);
  assert.equal(seen[2].messages.length, 2);

  // two bad answers: an error that says why, no content saved, and no third answer paid for
  o = await make(id, [{ content: 'x' }, { content: '{"title":"T"}' }, { content: '{"title":"never asked","cards":["a"]}' }]);
  assert.equal(o.status, 'error');
  assert.equal(seen.length, 2);
  assert.match(o.error!, /^Failed after 2 tries: the answer could not be used: it does not have the right shape: cards/);
  assert.equal(o.content, null);

  // nothing ticked
  await call('PATCH', `/notebooks/${id}/sources/src`, { selected: false });
  o = await make(id, []);
  assert.match(o.error!, /No source is ticked/);
  await call('PATCH', `/notebooks/${id}/sources/src`, { selected: true });

  // refused up front: Auto, an unknown kind (or one now part of the study guide), a cloud provider while Local only mode is on
  assert.match((await call('POST', `/notebooks/${id}/studio`, { kind: 'flashcards', providerId: 'lm', model: 'auto' })).data.error, /Pick a model/);
  for (const kind of ['poem', 'keypoints', 'summary', 'faq', 'table']) assert.equal((await call('POST', `/notebooks/${id}/studio`, { kind, providerId: 'lm', model: 'main' })).status, 400, kind);
  setLocalOnlyMode(true);
  assert.match((await call('POST', `/notebooks/${id}/studio`, { kind: 'flashcards', providerId: 'cloud', model: 'm' })).data.error, /Local only mode is on/);
  setLocalOnlyMode(false);

  // delete one, then the notebook takes the rest with it
  const all = (await call('GET', `/notebooks/${id}/studio`)).data as Out[];
  assert.equal(all.length, 6);
  assert.equal(((await call('DELETE', `/notebooks/${id}/studio/${all[0].id}`)).data as Out[]).length, 5);
  await call('DELETE', `/notebooks/${id}`);
  assert.equal(get<{ n: number }>('SELECT COUNT(*) AS n FROM studio_outputs')!.n, 0);
});

test('a long silence is thinking until the first words arrive; after them it ends the read', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Silence' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'q1', 'notes.md', 'text/plain', 20, 'RAM lưu dữ liệu tạm.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'q1' }] });
  const thought = await make(id, [{ content: point('T'), think: 300 }]);
  assert.deepEqual([thought.status, thought.tries], ['done', 1]);
  const stalled = await make(id, [{ content: '{"title":', stall: true }, { content: '{"title":', stall: true }]);
  assert.match(stalled.error!, /^Failed after 2 tries: LM stopped sending the answer midway/);
});

test('verifyCites: a quote counts when it is in the source, whatever the spacing, line breaks or accents; page from the PDF', async () => {
  const text = 'Trang một.\nBộ nhớ RAM là bộ nhớ\ntruy cập ngẫu nhiên, mất dữ liệu khi tắt máy.\n\nTrang hai.\nỔ cứng lưu dữ liệu lâu dài.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'pdf', 'Giao-trinh.pdf', 'application/pdf', text.length, text, Date.now());
  run('INSERT INTO attachment_pages VALUES (?, ?)', 'pdf', JSON.stringify([0, text.indexOf('Trang hai')]));
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'md', 'ghi-chu.md', 'text/plain', 5, 'Ghi chú ngắn về cache L1 và L2 của CPU.', Date.now());
  const doc = (id: string) => get<Parameters<typeof verifyCites>[0][number]>('SELECT *, 1 AS selected FROM attachments WHERE id = ?', id)!;
  const docs = [doc('pdf'), doc('md')];
  const r = await verifyCites(docs, [
    { source: 'Giao-trinh.pdf', quote: 'RAM là bộ nhớ truy cập ngẫu nhiên' }, // a line break became a space
    { source: 'giao-trinh.PDF', quote: 'o cung luu du lieu lau dai' }, // name case and accents
    { source: 'Giao-trinh.pdf', quote: 'Ổ cứng lưu dữ liệu vĩnh viễn' }, // not in the source
    { source: 'Giao-trinh.pdf', quote: 'RAM' }, // too short to prove anything
    { source: 'ghi-chu.md', quote: 'cache L1 và L2 của CPU' }, // not a PDF: no page
    { source: 'nope.pdf', quote: 'cache L1 và L2 của CPU' }, // a source that is not there
  ]);
  assert.deepEqual(r.map((x) => [x.verified, x.page]), [[true, 1], [true, 2], [false, null], [false, null], [true, null], [false, null]]);
  assert.equal(r[1].source, 'Giao-trinh.pdf'); // the real name
  assert.deepEqual([text.slice(r[1].start!, r[1].start! + r[1].length!), r[1].attachment_id, r[2].start], ['Ổ cứng lưu dữ liệu lâu dài', 'pdf', undefined]); // where it is, for the pictures there
  assert.equal((await verifyCites([docs[1]], [{ source: 'anything', quote: 'Ghi chú ngắn về cache' }]))[0].verified, true); // one source: no doubt which
});

test('flashcards and quiz: shape checked, quotes marked, quiz options shuffled with the answer kept', async () => {
  assert.equal(KINDS.quiz.shape.safeParse({ title: 'T', questions: Array(3).fill({ question: 'q', options: ['a', 'b'], answer: 2, explanation: 'e', source: 's', quote: 'q' }) }).success, false); // answer out of range
  const id = (await call('POST', '/notebooks', { name: 'Cards' })).data.notebook.id as string;
  const text = 'RAM là bộ nhớ truy cập ngẫu nhiên và mất dữ liệu khi tắt máy. Ổ cứng lưu dữ liệu lâu dài kể cả khi tắt máy.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'k', 'kt.md', 'text/plain', text.length, text, Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'k' }] });
  const card = (front: string, quote: string) => ({ front, back: 'b', source: 'kt.md', quote });
  let o = await make(id, [{ content: JSON.stringify({ title: 'Thẻ', cards: [card('RAM?', 'RAM là bộ nhớ truy cập ngẫu nhiên'), card('Ổ cứng?', 'Ổ cứng lưu dữ liệu mãi mãi'), card('Cả hai?', 'mất dữ liệu khi tắt máy')] }) }], 'flashcards');
  assert.deepEqual([o.status, o.title, o.content?.cards.map((c) => c.verified)], ['done', 'Thẻ', [true, false, true]]);
  assert.match(seen[0].messages[1].content, /--- Source: kt\.md ---[\s\S]*flashcards[\s\S]*"quote"/);
  assert.match(seen[0].messages[1].content, /Every text field is Markdown[\s\S]*never numbered[\s\S]*```cpp\\n#include <iostream>\\n[\s\S]*Maths is always LaTeX[\s\S]*on a line of their own as \$\$/); // code in a block, math in LaTeX, big formulas on their own line

  const q = (n: number) => ({ question: `Câu ${n}?`, options: ['đúng', 'sai 1', 'sai 2', 'sai 3'], answer: 0, explanation: 'vì thế', source: 'kt.md', quote: 'Ổ cứng lưu dữ liệu lâu dài' });
  o = await make(id, [{ content: JSON.stringify({ title: 'Đố', questions: [q(1), q(2), q(3), q(4), q(5), q(6)] }) }], 'quiz');
  assert.equal(o.status, 'done');
  const qs = o.content!.questions;
  assert.ok(qs.every((x) => x.options[x.answer] === 'đúng' && x.verified && [...x.options].sort().join() === ['sai 1', 'sai 2', 'sai 3', 'đúng'].sort().join()));
  assert.ok(qs.some((x) => x.answer !== 0), 'six questions all kept the answer first'); // (1/4)^6 chance of a false alarm

  // a question whose answer is not one of its options is a bad answer: told, and tried again
  o = await make(id, [{ content: JSON.stringify({ title: 'Đố', questions: [{ ...q(1), answer: 7 }, q(2), q(3)] }) }, { content: JSON.stringify({ title: 'Đố', questions: [q(1), q(2), q(3)] }) }], 'quiz');
  assert.equal(o.tries, 2);
  assert.match(seen[1].messages.at(-1)!.content, /answer is not the number of one of the options/);
});

test('the study guide: sections carry checked quotes; the parts picked are made in the same call, a bad one dropped', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Reports' })).data.notebook.id as string;
  const text = 'Bộ nhớ đệm cache nằm giữa CPU và RAM để giảm thời gian chờ. Ổ cứng SSD nhanh hơn HDD vì không có phần cơ khí.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'r', 'ht.md', 'text/plain', text.length, text, Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'r' }] });
  const sec = (heading: string, quote: string) => ({ heading, body: '- ý một\n- ý hai', source: 'ht.md', quote });
  const rep = { title: 'Tóm tắt', sections: [sec('Cache', 'cache nằm giữa CPU và RAM để giảm thời gian chờ'), sec('SSD', 'SSD nhanh hơn HDD vì không có thứ gì cả')] };
  let o = await make(id, [{ content: JSON.stringify(rep) }], 'studyguide');
  assert.deepEqual([o.status, o.content?.sections.map((x) => x.verified)], ['done', [true, false]]);
  // maths and code written so they can be drawn, side parts left out; no parts asked for, none in the request
  assert.match(seen[0].messages[1].content, /--- Source: ht\.md ---[\s\S]*study guide[\s\S]*Every text field is Markdown[\s\S]*"heading"[\s\S]*Leave out side parts/);
  assert.doesNotMatch(seen[0].messages[1].content, /Also put these/);
  // a study guide's questions are kept, and a bad list costs the list, not a second answer
  const checks = [{ question: 'Cache ở đâu?', answer: 'Giữa CPU và RAM.' }];
  let guide = await make(id, [{ content: JSON.stringify({ ...rep, sections: [{ ...rep.sections[0], checks }, rep.sections[1]] }) }], 'studyguide');
  assert.deepEqual(guide.content?.sections.map((x) => x.checks), [checks, undefined]);
  assert.match(seen[0].messages.at(-1)!.content, /"checks": \[\{"question"/);
  guide = await make(id, [{ content: JSON.stringify({ ...rep, sections: [{ ...rep.sections[0], checks: 'none' }, rep.sections[1]] }) }], 'studyguide');
  assert.deepEqual([guide.tries, guide.content?.sections[0].checks], [1, undefined]);
  // fewer than two sections is not a guide
  assert.equal((await make(id, [{ content: JSON.stringify({ title: 'T', sections: [rep.sections[0]] }) }, { content: JSON.stringify(rep) }], 'studyguide')).tries, 2);

  // the parts picked: asked for in the same request, their quotes checked
  const row = (cells: string[], quote: string) => ({ cells, source: 'ht.md', quote });
  const table = { columns: ['Thành phần', 'Đặc điểm'], rows: [row(['Cache', 'giữa CPU và RAM'], 'cache nằm giữa CPU và RAM'), row(['SSD', 'không có cơ khí'], 'SSD nhanh hơn HDD vì không có phần cơ khí')] };
  const points = [{ text: 'Cache giảm thời gian chờ.', source: 'ht.md', quote: 'cache nằm giữa CPU và RAM để giảm thời gian chờ' }];
  const extras = ['summary', 'keypoints', 'faq', 'table'];
  o = await make(id, [{ content: JSON.stringify({ ...rep, summary: { sections: rep.sections }, points, faq: rep.sections, table }) }], 'studyguide', { extras });
  assert.match(seen[0].messages[1].content, /Also put these[\s\S]*"summary"[\s\S]*"points"[\s\S]*"faq"[\s\S]*"table"/);
  assert.deepEqual(
    [o.tries, o.content?.summary?.sections.map((x) => x.verified), o.content?.points.map((x) => x.verified), o.content?.faq?.map((x) => x.verified), o.content?.table?.rows.map((x) => x.verified)],
    [1, [true, false], [true], [true, false], [true, true]],
  );
  // a part missing or ragged is asked for once more on its own (the guide is kept), then checked like the rest
  const ragged = { ...table, rows: [row(['Cache'], 'cache nằm giữa CPU và RAM'), table.rows[1]] };
  o = await make(id, [{ content: JSON.stringify({ ...rep, table: ragged }) }, { content: JSON.stringify({ points, table }) }], 'studyguide', { extras: ['keypoints', 'table'] });
  assert.deepEqual([o.tries, seen.length, o.content?.points.length, o.content?.table?.rows.map((x) => x.verified)], [1, 2, 1, [true, true]]);
  assert.match(seen[1].messages.at(-1)!.content, /only "points", "table"/);
  // still wrong the second time: left out, the guide done
  o = await make(id, [{ content: JSON.stringify({ ...rep, points }) }, { content: JSON.stringify({ table: ragged }) }], 'studyguide', { extras: ['keypoints', 'table'] });
  assert.deepEqual([o.status, o.tries, seen.length, o.content?.table, o.content?.points.length], ['done', 1, 2, undefined, 1]);
});

test('the dialog options: how many, how hard, the language, the topic and which sources; kept to show later; rename', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Options' })).data.notebook.id as string;
  for (const [aid, name, text] of [['o1', 'cpu.md', 'CPU xử lý lệnh.'], ['o2', 'ram.md', 'RAM lưu dữ liệu tạm.']]) {
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', aid, name, 'text/plain', text.length, text, Date.now());
    await call('POST', `/notebooks/${id}/sources`, { files: [{ id: aid }] });
  }
  const cards = JSON.stringify({ title: 'Thẻ', cards: Array(3).fill({ front: 'f', back: 'b', source: 'ram.md', quote: 'RAM lưu dữ liệu tạm' }) });
  const options = { count: 'more', difficulty: 'hard', language: 'English', topic: 'chỉ về RAM', sources: ['o2'] };
  const o = (await make(id, [{ content: cards }], 'flashcards', options)) as Out & { options: object };
  assert.equal(o.status, 'done');
  const user = seen[0].messages[1].content;
  assert.match(user, /--- Source: ram\.md ---[\s\S]*Make 20 to 30 flashcards[\s\S]*Make it hard[\s\S]*chỉ về RAM[\s\S]*Write in English\./);
  assert.doesNotMatch(user, /cpu\.md/); // only the chosen source, though both are ticked
  assert.deepEqual(o.options, options);
  assert.deepEqual(o.sources.map((s) => s.name), ['ram.md']);

  // the defaults: standard count, no difficulty line, the sources' language, every ticked source
  await make(id, [{ content: cards }], 'flashcards');
  assert.match(seen[0].messages[1].content, /cpu\.md[\s\S]*ram\.md[\s\S]*Make 10 to 15 flashcards(?![\s\S]*Make it)[\s\S]*Write in the language of the sources/);
  // another kind from the same sources starts with the same text, which a provider's prompt cache reuses
  const flashcards = seen[0].messages.map((m) => m.content);
  const sec = { heading: 'RAM', body: 'b', source: 'ram.md', quote: 'RAM lưu dữ liệu tạm' };
  await make(id, [{ content: JSON.stringify({ title: 'T', sections: [sec, sec] }) }], 'studyguide');
  const guide = seen[0].messages.map((m) => m.content);
  assert.equal(guide[0], flashcards[0]);
  const shared = flashcards[1].slice(0, flashcards[1].indexOf('\n\n---\n\n'));
  assert.ok(shared.includes('ram.md') && guide[1].startsWith(shared));

  const renamed = (await call('PATCH', `/notebooks/${id}/studio/${o.id}`, { title: '  Thẻ RAM ' })).data as Out[];
  assert.equal(renamed.find((x) => x.id === o.id)?.title, 'Thẻ RAM');
  assert.equal((await call('PATCH', `/notebooks/${id}/studio/nope`, { title: 'x' })).status, 404);
  assert.equal((await call('PATCH', `/notebooks/${id}/studio/${o.id}`, { title: ' ' })).status, 400);

  // the deck as edited: a card added by hand has no passage behind it
  const edited = [{ front: 'RAM?', back: 'bộ nhớ tạm', source: 'ram.md', quote: 'RAM lưu dữ liệu tạm', page: null, verified: true }, { front: 'Mới', back: 'thêm tay' }];
  const after = ((await call('PATCH', `/notebooks/${id}/studio/${o.id}`, { cards: edited })).data as Out[]).find((x) => x.id === o.id)!;
  assert.deepEqual(after.content?.cards.map((c) => [c.front, c.verified, c.source]), [['RAM?', true, 'ram.md'], ['Mới', false, '']]);
  assert.equal((await call('PATCH', `/notebooks/${id}/studio/${o.id}`, { cards: [] })).status, 400); // a deck keeps one card
  const quiz = await make(id, [{ content: JSON.stringify({ title: 'Q', questions: Array(3).fill({ question: 'q', options: ['a', 'b'], answer: 0, explanation: 'e', source: 'ram.md', quote: 'RAM lưu dữ liệu tạm' }) }) }], 'quiz');
  assert.equal((await call('PATCH', `/notebooks/${id}/studio/${quiz.id}`, { cards: edited })).status, 400); // a quiz has no cards
});

test('quiz: each option keeps its reason through the shuffle; a hint is kept; reasons of the wrong length are retried', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Reasons' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'r1', 'r.md', 'text/plain', 10, 'Ổ cứng lưu dữ liệu lâu dài.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'r1' }] });
  const q = { question: 'Lưu lâu dài?', options: ['Ổ cứng', 'RAM', 'Cache', 'Thanh ghi'], answer: 0, explanation: 'e', reasons: ['đúng: ổ cứng', 'sai: RAM', 'sai: cache', 'sai: thanh ghi'], hint: 'không mất khi tắt máy', source: 'r.md', quote: 'Ổ cứng lưu dữ liệu lâu dài' };
  const o = (await make(id, [{ content: JSON.stringify({ title: 'Q', questions: [{ ...q, reasons: ['a'] }, q, q] }) }, { content: JSON.stringify({ title: 'Q', questions: [q, q, q] }) }], 'quiz')) as Out & { content: { questions: { options: string[]; reasons: string[]; hint: string; answer: number }[] } };
  assert.equal(o.tries, 2);
  assert.match(seen[1].messages.at(-1)!.content, /reasons must have one sentence per option/);
  for (const x of o.content.questions) {
    x.options.forEach((opt, i) => assert.match(x.reasons[i], new RegExp(opt === 'Ổ cứng' ? '^đúng' : '^sai')));
    assert.equal(x.options[x.answer], 'Ổ cứng');
    assert.equal(x.hint, 'không mất khi tắt máy');
  }
});

test('quiz types: multi and cloze checked, their answers follow the shuffle; the request asks for the types picked', async () => {
  const shape = (q: unknown) => KINDS.quiz.shape.safeParse({ title: 'T', questions: [q, q, q] }).success;
  const multi = { type: 'multi', question: 'Lưu lâu dài? (Chọn 2)', options: ['Ổ cứng', 'RAM', 'SSD', 'Cache'], answers: [0, 2], explanation: 'e', source: 'r.md', quote: 'Ổ cứng lưu dữ liệu lâu dài' };
  const cloze = { type: 'cloze', question: '___ lưu dữ liệu ___ còn ___ thì mất khi tắt máy.', options: ['lâu dài', 'Ổ cứng', 'RAM', 'cache', 'tạm'], answers: [1, 0, 2], explanation: 'e', source: 'r.md', quote: 'Ổ cứng lưu dữ liệu lâu dài' };
  assert.ok(shape(multi) && shape(cloze));
  assert.ok(!shape({ ...multi, answers: [0] })); // one right option is a single question
  assert.ok(!shape({ ...multi, answers: [0, 1, 2, 3] })); // every option right
  assert.ok(!shape({ ...cloze, answers: [1, 0] })); // a blank with no piece
  assert.ok(!shape({ ...cloze, answers: [1, 1, 2] })); // one piece in two blanks
  assert.ok(!shape({ ...cloze, options: ['lâu dài', 'Ổ cứng', 'RAM', 'tạm'] })); // only one piece to spare
  assert.ok(!shape({ ...cloze, question: 'Không có ô trống.' }));

  const id = (await call('POST', '/notebooks', { name: 'Types' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'ty', 'r.md', 'text/plain', 10, 'Ổ cứng lưu dữ liệu lâu dài.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'ty' }] });
  type Q = { options: string[]; answers: number[] };
  const o = (await make(id, [{ content: JSON.stringify({ title: 'Q', questions: [multi, cloze, multi, cloze, multi, cloze] }) }], 'quiz', { questionTypes: ['multi', 'cloze'] })) as Out & { content: { questions: Q[] } };
  assert.equal(o.status, 'done');
  for (const [i, x] of (o.content.questions as Q[]).entries())
    if (i % 2) assert.deepEqual(x.answers.map((k) => x.options[k]), ['Ổ cứng', 'lâu dài', 'RAM']); // in the order of the blanks
    else assert.deepEqual(x.answers.map((k) => x.options[k]).sort(), ['SSD', 'Ổ cứng'].sort());

  assert.match(request(KINDS.quiz, { questionTypes: ['single', 'cloze'] }), /Mix these types about evenly[\s\S]*"single": 4 options[\s\S]*"cloze": "question" opens with a short instruction[\s\S]*then a line break/);
  assert.doesNotMatch(request(KINDS.quiz, {}), /Mix these types|"multi"/);
});

test('quiz match: checked; its left items stay in order and each keeps its partner through the shuffle', async () => {
  const shape = (q: unknown) => KINDS.quiz.shape.safeParse({ title: 'T', questions: [q, q, q] }).success;
  const match = { type: 'match', question: 'Nối thiết bị với chức năng:', left: ['RAM', 'Ổ cứng', 'CPU'], options: ['xử lý lệnh', 'nhớ tạm', 'lưu lâu dài'], answers: [1, 2, 0], explanation: 'e', source: 'r.md', quote: 'Ổ cứng lưu dữ liệu lâu dài' };
  assert.ok(shape(match));
  assert.ok(!shape({ ...match, left: ['RAM', 'Ổ cứng'], answers: [1, 2] })); // under 3 pairs
  assert.ok(!shape({ ...match, options: [...match.options, 'thừa'] })); // an option with no partner
  assert.ok(!shape({ ...match, answers: [1, 1, 0] })); // one option for two items
  assert.ok(!shape({ ...match, answers: [1, 2] })); // an item with no option
  const eight = [...'abcdefgh'];
  assert.ok(shape({ ...match, left: eight, options: eight.map((x) => x + '!'), answers: [7, 6, 5, 4, 3, 2, 1, 0] })); // up to 8 pairs
  assert.ok(!shape({ type: 'single', question: 'Q?', options: eight.slice(0, 7), answer: 0, explanation: 'e', source: 'r.md', quote: 'q' })); // 7 options only in a match

  const id = (await call('POST', '/notebooks', { name: 'Match' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'mt', 'r.md', 'text/plain', 10, 'Ổ cứng lưu dữ liệu lâu dài.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'mt' }] });
  const o = (await make(id, [{ content: JSON.stringify({ title: 'Q', questions: [match, match, match] }) }], 'quiz', { questionTypes: ['match'] })) as Out & { content: { questions: { left: string[]; options: string[]; answers: number[] }[] } };
  assert.equal(o.status, 'done');
  for (const x of o.content.questions) {
    assert.deepEqual(x.left, ['RAM', 'Ổ cứng', 'CPU']);
    assert.deepEqual(x.answers.map((k) => x.options[k]), ['nhớ tạm', 'lưu lâu dài', 'xử lý lệnh']);
  }
  assert.match(request(KINDS.quiz, { questionTypes: ['match'] }), /"match": "question" is a short instruction[\s\S]*"left" lists 3 to 8/);
});

test("an output is tied to the chat it was made in (for its tokens); a deleted chat leaves it tied to none; a chat of another notebook is refused", async () => {
  const id = (await call('POST', '/notebooks', { name: 'Per chat' })).data.notebook.id as string;
  const other = (await call('POST', '/notebooks', { name: 'Other' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'pc1', 'p.md', 'text/plain', 10, 'RAM lưu dữ liệu tạm.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'pc1' }] });
  const now = Date.now();
  for (const [cid, nid] of [['chat-a', id], ['chat-b', id], ['chat-x', other]]) run('INSERT INTO conversations (id, title, notebook_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', cid, cid, nid, now, now);
  const ok = point('T');
  type Tied = Out & { conversation_id: string | null };
  const a = (await make(id, [{ content: ok }], 'flashcards', undefined, 'chat-a')) as Tied;
  const page = (await make(id, [{ content: ok }])) as Tied; // made on the notebook's page: no chat
  assert.deepEqual([a.conversation_id, page.conversation_id], ['chat-a', null]);
  assert.equal((await call('POST', `/notebooks/${id}/studio`, { kind: 'flashcards', providerId: 'lm', model: 'main', conversationId: 'chat-x' })).status, 400);
  assert.equal((await call('POST', `/notebooks/${id}/studio`, { kind: 'flashcards', providerId: 'lm', model: 'main', conversationId: 'nope' })).status, 400);
  run("DELETE FROM conversations WHERE id = 'chat-a'");
  const after = ((await call('GET', `/notebooks/${id}/studio`)).data as Tied[]).find((x) => x.id === a.id)!;
  assert.equal(after.conversation_id, null);
  assert.equal(after.status, 'done'); // the output stays; only its chat is gone
});

test('mind map: the tree is held to its depth, its width and its size, and the model is told which', () => {
  const shape = KINDS.mindmap.shape;
  const leaf = (label: string) => ({ label });
  const ok = shape.safeParse({ title: 'T', root: { label: '  RAM ', children: [{ label: 'Loại', children: [{ label: 'DDR', children: [leaf('DDR5')] }] }, leaf('Tốc độ')] } });
  assert.equal(ok.success, true);
  assert.equal((ok as unknown as { data: { root: { label: string } } }).data.root.label, 'RAM'); // labels are trimmed

  const err = (root: unknown) => (parseShape(JSON.stringify({ title: 'T', root }), shape) as { ok: boolean; error: string }).error;
  const chain = (n: number): { label: string; children?: unknown[] } => (n ? { label: `L${n}`, children: [chain(n - 1)] } : leaf('end'));
  assert.equal(parseShape(JSON.stringify({ title: 'T', root: chain(3) }), shape).ok, true); // the root and 3 levels
  assert.match(err(chain(4)), /the tree goes 4 levels below the root: at most 3/);
  const many = (n: number) => Array.from({ length: n }, (_, i) => leaf(`n${i}`));
  assert.match(err({ label: 'R', children: [{ label: 'A', children: many(9) }] }), /root\.children\.0: "A" has 9 children: at most 8/);
  assert.equal(parseShape(JSON.stringify({ title: 'T', root: { label: 'R', children: many(10) } }), shape).ok, true); // the root may have 10
  assert.match(err({ label: 'R', children: many(11) }), /"R" has 11 children: at most 10/);
  assert.match(err({ label: 'R', children: Array.from({ length: 10 }, (_, i) => ({ label: `B${i}`, children: many(8) })) }), /the tree has 91 nodes: at most 80 in all/);
  assert.match(err({ label: 'x'.repeat(81) }), /root\.label/);
  assert.match(err({ label: ' ' }), /root\.label/);
});

test('slides: written as the same Markdown as a .pptx made in a chat; a mind map and a deck are made like the other kinds', async () => {
  const shape = KINDS.slides.shape;
  const parsed = (markdown: string) => parseShape(JSON.stringify({ title: 'T', markdown }), shape);
  const ok = parsed(`Theme: forest\n\n## Bước\n1. a\n2. b\nNote: nói\n\n## Dài\n${Array.from({ length: 8 }, (_, i) => `- ý ${i}`).join('\n')}`);
  assert.ok(ok.ok);
  const deck = (ok as unknown as { value: Deck }).value;
  assert.deepEqual([deck.title, deck.theme, deck.slides[0].body, deck.slides[0].notes], ['T', 'forest', { k: 'steps', items: ['a', 'b'] }, 'nói']);
  assert.deepEqual(deck.slides.slice(1).map((s) => s.title), ['Dài (1/2)', 'Dài (2/2)']); // a long list is split, as in a chat
  assert.match((parsed('- x\n- y') as { error: string }).error, /markdown: pptx: start every slide with a "## /);
  assert.match((parsed(`## A\n- ${'y'.repeat(121)}`) as { error: string }).error, /markdown: a bullet is longer than 120 characters/);
  // 5 slides or more: at least 3 layouts, or the model is asked again
  const plain = (n: number) => Array.from({ length: n }, (_, i) => `## S${i}\n- a\n- b`).join('\n\n');
  assert.match((parsed(plain(5)) as { error: string }).error, /markdown: every slide has the same layout \(bullets\): use at least 3 kinds/);
  assert.ok(parsed(`${plain(3)}\n\n## Steps\n1. a\n2. b\n\n## Part two`).ok); // bullets, steps and a divider
  assert.ok(parsed(plain(4)).ok); // a short deck may be plain
  assert.equal(parsed(`## A\n| a | b |\n|---|---|\n| ${'y'.repeat(130)} | z |`).ok, true); // a table row is not a bullet

  const id = (await call('POST', '/notebooks', { name: 'Maps' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'mm', 'mem.md', 'text/plain', 20, 'RAM và cache là bộ nhớ.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'mm' }] });
  const tree = { title: 'Bộ nhớ', root: { label: 'Bộ nhớ', children: [{ label: 'RAM', children: [{ label: 'DDR' }] }, { label: 'Cache' }] } };
  const deep = { title: 'Bộ nhớ', root: { label: 'a', children: [{ label: 'b', children: [{ label: 'c', children: [{ label: 'd', children: [{ label: 'e' }] }] }] }] } };
  let o = await make(id, [{ content: JSON.stringify(deep) }, { content: JSON.stringify(tree) }], 'mindmap', { count: 'fewer', language: 'Vietnamese' });
  assert.deepEqual([o.status, o.tries, (o.content as unknown as typeof tree).root.children.length], ['done', 2, 2]);
  assert.match(seen[0].messages[1].content, /--- Source: mem\.md ---[\s\S]*mind map[\s\S]*3 to 5 main branches/);
  assert.doesNotMatch(seen[0].messages[1].content, /"quote"/); // no citations
  assert.match(seen[1].messages.at(-1)!.content, /the tree goes 4 levels below the root: at most 3/);

  o = await make(id, [{ content: JSON.stringify({ title: 'Bài giảng', markdown: '## Cache\n- một\n- hai\nNote: Giải thích.' }) }], 'slides', { count: 'more' });
  assert.deepEqual([o.status, o.title], ['done', 'Bài giảng']);
  assert.match(seen[0].messages[1].content, /slide deck[\s\S]*13 to 18 slides[\s\S]*Style: whiteboard\|warm[\s\S]*at most 6 bullets[\s\S]*Leave out the `# Deck title` line/);
});

test('slides: the .pptx has a title slide and every slide with its text and notes; the preview is a 1280 x 720 PNG; other outputs are 404', async () => {
  const { unzipSync, strFromU8 } = await import('fflate');
  const id = (await call('POST', '/notebooks', { name: 'Deck' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'dk', 'dk.md', 'text/plain', 20, 'Cache nằm giữa CPU và RAM.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'dk' }] });
  const deck = { title: 'Bộ nhớ đệm', markdown: '## Cache là gì?\n- Nằm giữa CPU và RAM\n- Giảm thời gian chờ\nNote: Nói về vị trí của cache.\n\n## Các cấp\n- L1 nhỏ và nhanh\n- L2 lớn hơn\n- L3 dùng chung' };
  const made = await make(id, [{ content: JSON.stringify(deck) }], 'slides');
  await call('PATCH', `/notebooks/${id}/studio/${made.id}`, { title: 'Bài giảng: Bộ nhớ đệm?' });
  const url = `${base}/notebooks/${id}/studio/${made.id}`;

  const res = await fetch(`${url}/slides.pptx`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.match(res.headers.get('content-disposition')!, /^attachment; filename="Bai giang Bo nho dem.pptx"; filename\*=UTF-8''B%C3%A0i%20gi%E1%BA%A3ng%20B%E1%BB%99%20nh%E1%BB%9B%20%C4%91%E1%BB%87m\.pptx$/);
  const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const xml = (n: string) => strFromU8(zip[n]);
  assert.equal(Object.keys(zip).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length, 3); // title slide + 2
  assert.match(xml('ppt/slides/slide1.xml'), /Bộ nhớ đệm/);
  assert.match(xml('ppt/slides/slide2.xml'), /Cache là gì\?[\s\S]*Nằm giữa CPU và RAM[\s\S]*Giảm thời gian chờ/);
  assert.match(xml('ppt/slides/slide3.xml'), /Các cấp[\s\S]*L1 nhỏ và nhanh[\s\S]*L2 lớn hơn[\s\S]*L3 dùng chung/);
  assert.match(xml('ppt/notesSlides/notesSlide2.xml'), /Nói về vị trí của cache\./);
  assert.match(xml('ppt/slides/slide2.xml'), /sz="2600"/); // the layout's size (two short bullets are cards), no autofit
  assert.doesNotMatch(xml('ppt/slides/slide2.xml'), /normAutofit|spAutoFit/);

  for (const n of [1, 2, 3]) {
    const png = await fetch(`${url}/slides/${n}.png`);
    assert.equal(png.status, 200);
    assert.equal(png.headers.get('content-type'), 'image/png');
    assert.match(png.headers.get('cache-control')!, /private/);
    const b = Buffer.from(await png.arrayBuffer());
    assert.deepEqual([...b.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1280, 720]); // IHDR width and height
  }
  assert.equal((await fetch(`${url}/slides/4.png`)).status, 404); // 3 slides in all
  assert.equal((await fetch(`${url}/slides/0.png`)).status, 404);

  // not slides, not this notebook's
  const other = (await call('POST', '/notebooks', { name: 'Other' })).data.notebook.id as string;
  const points = await make(id, [{ content: '{"title":"T","points":["a"]}' }]);
  assert.equal((await fetch(`${base}/notebooks/${id}/studio/${points.id}/slides.pptx`)).status, 404);
  assert.equal((await fetch(`${base}/notebooks/${other}/studio/${made.id}/slides.pptx`)).status, 404);
  assert.equal((await fetch(`${base}/notebooks/${other}/studio/${made.id}/slides/1.png`)).status, 404);
});

test('infographic: the shape accepts a full and a minimal answer and says what is too long or too many', () => {
  const shape = KINDS.infographic.shape;
  const cite = { source: 'a.pdf', quote: 'một câu trích' };
  const point = (i: number) => ({ icon: 'cpu', heading: `Ý ${i}`, text: 'Một câu giải thích.', ...cite });
  const full = {
    title: 'Bộ nhớ đệm',
    subtitle: 'Vì sao CPU không chờ RAM',
    stats: [{ value: '32 bit', label: 'độ rộng thanh ghi', ...cite }],
    points: [point(1), point(2), point(3), point(4)],
    steps: { heading: 'Cách hoạt động', items: [{ label: 'Tra cache', text: 'CPU tìm trong cache trước.' }, { label: 'Trượt', text: 'Đọc từ RAM.' }, { label: 'Nạp', text: 'Chép vào cache.' }] },
    compare: { heading: 'SRAM và DRAM', columns: ['SRAM', 'DRAM'], rows: [{ label: 'Tốc độ', cells: ['nhanh', 'chậm hơn'] }, { label: 'Giá', cells: ['đắt', 'rẻ'] }] },
    takeaway: 'Cache giữ dữ liệu hay dùng gần CPU.',
  };
  assert.equal(shape.safeParse(full).success, true);
  const minimal = shape.safeParse({ title: 'T', points: [point(1), point(2), point(3)], takeaway: 'x' });
  assert.equal(minimal.success, true);
  assert.deepEqual((minimal as unknown as { data: { stats: unknown[] } }).data.stats, []); // no stats is fine
  assert.equal(shape.safeParse({ ...full, steps: null, compare: null, subtitle: null }).success, true); // so is null for the optional parts

  const err = (v: unknown) => (parseShape(JSON.stringify(v), shape) as { ok: boolean; error: string }).error;
  assert.match(err({ ...full, points: Array.from({ length: 7 }, (_, i) => point(i)) }), /points: at most 6 points/);
  assert.match(err({ ...full, points: [point(1), point(2)] }), /points: at least 3 points/);
  assert.match(err({ ...full, points: [point(1), point(2), { ...point(3), text: 'x'.repeat(300) }] }), /points\.2\.text: longer than 220 characters: shorten it/);
  assert.match(err({ ...full, stats: [{ ...full.stats[0], value: 'x'.repeat(20) }] }), /stats\.0\.value: longer than 12 characters/);
  assert.match(err({ ...full, stats: Array(5).fill(full.stats[0]) }), /stats: at most 4 stats/);
  assert.match(err({ ...full, steps: { ...full.steps, items: full.steps.items.slice(0, 2) } }), /steps\.items: at least 3 steps/);
  assert.match(err({ ...full, compare: { ...full.compare, columns: ['A'] } }), /compare\.columns/);
  assert.match(err({ ...full, takeaway: '' }), /takeaway/);
});

test('infographic: a made one has its stats and points checked against the sources, with pages for a PDF', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Poster' })).data.notebook.id as string;
  const text = 'Trang một.\nBộ xử lý có thanh ghi rộng 32 bit.\n\nTrang hai.\nBộ nhớ đệm cache nằm giữa CPU và RAM để giảm thời gian chờ.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'ig', 'kien-truc.pdf', 'application/pdf', text.length, text, Date.now());
  run('INSERT INTO attachment_pages VALUES (?, ?)', 'ig', JSON.stringify([0, text.indexOf('Trang hai')]));
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'ig' }] });
  const cite = (quote: string) => ({ source: 'kien-truc.pdf', quote });
  const point = (heading: string, quote: string) => ({ icon: 'cpu', heading, text: 'Giải thích ngắn.', ...cite(quote) });
  const answer = {
    title: 'Kiến trúc máy tính',
    stats: [{ value: '32 bit', label: 'độ rộng thanh ghi', ...cite('thanh ghi rộng 32 bit') }, { value: '64 bit', label: 'không có trong tài liệu', ...cite('thanh ghi rộng 64 bit') }],
    points: [point('Thanh ghi', 'Bộ xử lý có thanh ghi rộng 32 bit'), point('Cache', 'cache nằm giữa CPU và RAM'), point('Bịa', 'cache nằm giữa CPU và ổ cứng')],
    takeaway: 'Cache làm CPU nhanh hơn $t^2$ lần.',
  };
  const o = await make(id, [{ content: JSON.stringify(answer) }], 'infographic', { count: 'standard', language: 'Vietnamese' });
  assert.equal(o.status, 'done');
  const c = o.content as unknown as { stats: { verified: boolean; page: number | null }[]; points: { verified: boolean; page: number | null; source: string }[]; steps?: unknown; compare?: unknown };
  assert.deepEqual(c.stats.map((s) => [s.verified, s.page]), [[true, 1], [false, null]]);
  assert.deepEqual(c.points.map((p) => [p.verified, p.page]), [[true, 1], [true, 2], [false, null]]);
  assert.equal(c.steps, undefined);
  assert.equal((o.content as { takeaway?: string }).takeaway, 'Cache làm CPU nhanh hơn t² lần.'); // a poster draws no maths: plain text
  assert.match(seen[0].messages[1].content, /--- Source: kien-truc\.pdf ---[\s\S]*infographic[\s\S]*4 to 5 main ideas[\s\S]*cpu, memory-stick[\s\S]*"quote"/);
  assert.match(seen[0].messages[1].content, /never invented or worked out by you/);

  // too long a point: told what, and tried again
  const long = { ...answer, points: [{ ...answer.points[0], text: 'x'.repeat(300) }, answer.points[1], answer.points[2]] };
  const again = await make(id, [{ content: JSON.stringify(long) }, { content: JSON.stringify(answer) }], 'infographic');
  assert.equal(again.tries, 2);
  assert.match(seen[1].messages.at(-1)!.content, /points\.0\.text: longer than 220 characters/);
});

test('infographic: charts of numbers the sources give, checked like the rest; the style picked in Studio, else by the model', async () => {
  const shape = KINDS.infographic.shape;
  const cite = { source: 'a.pdf', quote: 'một câu trích' };
  const point = (i: number) => ({ icon: 'cpu', heading: `Ý ${i}`, text: 'Một câu.', ...cite });
  const base = { title: 'T', points: [point(1), point(2), point(3)], takeaway: 'x' };
  const chart = { heading: 'Thời gian truy cập', kind: 'column', unit: 'ns', items: [{ label: 'L1', value: 1 }, { label: 'RAM', value: 100 }], ...cite };
  const ok = shape.safeParse({ ...base, style: 'warm', charts: [chart], pointsHeading: 'Ý chính' });
  assert.equal(ok.success, true);
  assert.deepEqual((shape.safeParse(base) as unknown as { data: { charts: unknown[] } }).data.charts, []); // none is fine
  assert.equal((shape.safeParse({ ...base, style: 'midnight', charts: [{ ...chart, kind: 'radar' }] }) as unknown as { data: { style: unknown; charts: { kind: string }[] } }).data.style, null); // unknown: the default
  assert.equal((shape.safeParse({ ...base, charts: [{ ...chart, kind: 'radar' }] }) as unknown as { data: { charts: { kind: string }[] } }).data.charts[0].kind, 'column');
  const err = (v: unknown) => (parseShape(JSON.stringify(v), shape) as { ok: boolean; error: string }).error;
  assert.match(err({ ...base, charts: [{ ...chart, items: [{ label: 'L1', value: '1 ns' }, chart.items[1]] }] }), /charts\.0\.items\.0\.value: a number, without its unit/);
  assert.match(err({ ...base, charts: [chart, chart, chart] }), /charts: at most 2 charts/);
  assert.match(err({ ...base, charts: [{ ...chart, items: [chart.items[0]] }] }), /charts\.0\.items: at least 2 items/);
  // more panels of ideas
  const group = { heading: 'Lỗi hay gặp', points: [point(4), point(5)] };
  assert.deepEqual((shape.safeParse({ ...base, groups: [group] }) as unknown as { data: { groups: unknown[] } }).data.groups, [group]);
  assert.match(err({ ...base, groups: [group, group, group, group] }), /groups: at most 3 groups/);
  assert.match(err({ ...base, groups: [{ ...group, points: [point(4)] }] }), /groups\.0\.points: at least 2 points/);

  // the model picks the style, or is not asked when it was picked in Studio, which then wins
  assert.match(request(KINDS.infographic, {}), /"style": the poster's look[\s\S]*whiteboard\|warm[\s\S]*chalk: chalk on a green board/);
  assert.doesNotMatch(request(KINDS.infographic, { poster: 'warm' }), /"style": the poster's look/);
  // the detail level: Concise, Standard or Detailed
  assert.match(request(KINDS.infographic, { count: 'fewer' }), /"points": 3 to 4 main ideas[\s\S]*Keep it concise[\s\S]*"groups" left empty/);
  assert.match(request(KINDS.infographic, { count: 'more' }), /"points": 5 to 6 main ideas[\s\S]*Make it detailed/);
  assert.doesNotMatch(request(KINDS.infographic, {}), /Keep it concise|Make it detailed/);
  // a brief video: about a minute, no parts; asked of another kind, the standard amount
  assert.match(request(KINDS.video, { count: 'brief' }), /a slide deck of 4 to 5 slides, with 1 to 1\.5 minutes[\s\S]*This is a brief video: no slide announcing the parts/);
  assert.doesNotMatch(request(KINDS.video, {}), /This is a brief video/);
  assert.match(request(KINDS.flashcards, { count: 'brief' }), /10 to 15/);
  // a deck's format: for a talk, or to read on its own
  assert.match(request(KINDS.slides, { deckFormat: 'presenter' }), /Presenter format[\s\S]*explanation in Note:/);
  assert.match(request(KINDS.slides, { deckFormat: 'detailed' }), /Detailed format[\s\S]*each bullet a full sentence that explains its point \(at most 120 characters\)/);
  assert.doesNotMatch(request(KINDS.slides, {}), /Presenter format|Detailed format/);
  const id = (await call('POST', '/notebooks', { name: 'Poster 2' })).data.notebook.id as string;
  const text = 'Truy cập L1 mất 1 ns, còn RAM mất 100 ns.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'ig2', 'a.md', 'text/markdown', text.length, text, Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'ig2' }] });
  const cited = (quote: string) => ({ source: 'a.md', quote });
  const answer = { ...base, style: 'chalk', points: base.points.map((p) => ({ ...p, ...cited('RAM mất 100 ns') })), groups: [{ heading: 'Khác', points: [{ ...point(4), ...cited('Truy cập L1 mất 1 ns, còn RAM') }, { ...point(5), ...cited('L1 mất 9 ns') }] }], charts: [{ ...chart, ...cited('L1 mất 1 ns, còn RAM mất 100 ns') }, { ...chart, ...cited('L1 mất 5 ns') }] };
  const own = await make(id, [{ content: JSON.stringify(answer) }], 'infographic');
  const c = own.content as unknown as { style: string; charts: { verified: boolean; unit?: string }[] };
  assert.deepEqual([c.style, c.charts.map((x) => x.verified)], ['chalk', [true, false]]);
  assert.deepEqual((own.content as unknown as { groups: { points: { verified: boolean }[] }[] }).groups[0].points.map((p) => p.verified), [true, false]);
  const picked = await make(id, [{ content: JSON.stringify(answer) }], 'infographic', { poster: 'warm' });
  assert.equal((picked.content as unknown as { style: string }).style, 'warm');
});

test('reports: a ```ui block in a body is checked by the same parser as a chat one', () => {
  const shape = KINDS.studyguide.shape;
  const cite = { source: 'a.md', quote: 'words from the source' };
  const ui =(block: unknown) => `Text.\n\n\`\`\`ui\n${JSON.stringify(block)}\n\`\`\``;
  const doc = (body: string) => JSON.stringify({ title: 'T', sections: [{ heading: 'A', body, ...cite }, { heading: 'B', body: 'plain', ...cite }] });
  assert.equal(parseShape(doc(ui({ type: 'stats', items: [{ label: 'Tốc độ', value: '4×' }] })), shape).ok, true);
  assert.match((parseShape(doc(ui({ type: 'chart', labels: ['a', 'b'], series: [{ values: [1] }] })), shape) as { error: string }).error, /ui block: series\[0\]\.values needs one number per label/);
  assert.match((parseShape(doc(ui({ type: 'video' })), shape) as { error: string }).error, /unknown type "video"/);
  assert.doesNotMatch(request(KINDS.studyguide, {}), /- timeline: /); // Interactive answers off: no format, no tokens
  assert.match(request(KINDS.studyguide, { ui: true }), /- timeline: /); // on: the format the chat is taught
  assert.equal(KINDS.interactive, undefined);
});

test('quiz: the plain request by default, the one that develops and links the sources only in Extend mode', () => {
  const plain = request(KINDS.quiz, { count: 'fewer' });
  assert.match(plain, /^Write 5 to 6 multiple-choice questions to test understanding/);
  assert.doesNotMatch(plain, /No question may already be in the sources/);
  const extended = request(KINDS.quiz, { count: 'fewer', extend: true });
  assert.match(extended, /^Write 5 to 6 multiple-choice questions that make the student use/);
  assert.match(extended, /join two sources/);
  assert.doesNotMatch(extended, /each source from start to end/); // this line is what sent questions to the appendix
  assert.equal(request(KINDS.flashcards, { extend: true }), request(KINDS.flashcards, {})); // only the quiz has it
});

test('quiz: one question too many or a bad one is dropped, not paid for again; the model is told the limit', () => {
  const q = { question: 'q', options: ['a', 'b'], answer: 1, explanation: 'e', source: 's', quote: 'q' };
  const parsed = (questions: unknown[]) => KINDS.quiz.shape.safeParse({ title: 'T', questions });
  const many = parsed(Array(60).fill(q));
  assert.equal((many.data as unknown as { questions: unknown[] }).questions.length, 50);
  const some = parsed([q, { ...q, answer: 9 }, q, { nothing: 1 }, q]);
  assert.equal((some.data as unknown as { questions: unknown[] }).questions.length, 3);
  assert.equal(parsed([q, { ...q, answer: 9 }]).success, false); // too few left to be a quiz
  assert.match(request(KINDS.quiz, { topic: '60 câu chương 1' }), /write exactly that many instead of the number above; 50 at most/);
  assert.doesNotMatch(request(KINDS.quiz, {}), /50 at most/);
  assert.doesNotMatch(request(KINDS.flashcards, { topic: 'x' }), /at most, even/);
});

test('slides with review: stop once written, made from the Markdown the person edited, a bad edit refused', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Review' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'rv', 'rv.md', 'text/plain', 20, 'Cache nằm giữa CPU và RAM.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'rv' }] });
  const written = { title: 'Bộ nhớ đệm', markdown: '## Cache là gì?\n- Nằm giữa CPU và RAM\nNote: Vị trí của cache.' };
  const o = await make(id, [{ content: JSON.stringify(written) }], 'slides', { review: true });
  assert.equal(o.status, 'outline');
  assert.deepEqual(o.content, written); // the Markdown as written, to edit

  const go = (body: object) => call('POST', `/notebooks/${id}/studio/${o.id}/continue`, body);
  const bad = await go({ title: 'Bộ nhớ đệm', markdown: `## Cache\n- ${'quá dài '.repeat(30)}\nNote: x` });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /^These slides cannot be made yet: .*a bullet is longer than/);
  const edited = { title: 'Cache, đã sửa', markdown: '## Cache là gì?\n- Nằm giữa CPU và RAM\n- Nhanh hơn RAM\nNote: Vị trí và tốc độ.' };
  assert.equal((await go(edited)).status, 200);
  let done: Out | undefined;
  for (let i = 0; i < 100 && done?.status !== 'done'; i++) {
    done = ((await call('GET', `/notebooks/${id}/studio`)).data as Out[]).find((x) => x.id === o.id);
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(done!.status, 'done');
  assert.equal(done!.title, 'Cache, đã sửa');
  assert.deepEqual((done!.content as unknown as { slides: { bullets: string[] }[] }).slides[0].bullets, ['Nằm giữa CPU và RAM', 'Nhanh hơn RAM']);
  assert.equal((await go(edited)).status, 400); // only once: it is no longer waiting
  assert.equal((await call('POST', `/notebooks/${id}/studio/nope/continue`, edited)).status, 404);
});

test('video in outline state refuses recordAgain instead of crashing and bricking the item', async () => {
  const id = (await call('POST', '/notebooks', { name: 'VideoOutline' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'vo1', 'vo.md', 'text/plain', 20, 'Cache nằm giữa CPU và RAM.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'vo1' }] });
  const written = { title: 'Video thử', markdown: '## Cache\n- Nằm giữa CPU và RAM\nNote: Giới thiệu cache.' };
  const o = await make(id, [{ content: JSON.stringify(written) }], 'video', { review: true });
  assert.equal(o.status, 'outline');

  const rec = await call('POST', `/notebooks/${id}/studio/${o.id}/record`, {});
  assert.equal(rec.status, 400);
  const after = ((await call('GET', `/notebooks/${id}/studio`)).data as Out[]).find((x) => x.id === o.id)!;
  assert.equal(after.status, 'outline');
});

test('studioTool forwards review for slides/video, rejects it for other kinds, and make strips saved json_schema', async () => {
  const { studioTool } = await import('../../src/chat/studio.ts');
  const { saveSettings } = await import('../../src/models/model-settings.ts');
  const id = (await call('POST', '/notebooks', { name: 'ToolReview' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'tr1', 'tr.md', 'text/plain', 20, 'Cache nằm giữa CPU và RAM.', Date.now());
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'tr1' }] });
  const convId = 'conv-studio-test';
  run('INSERT INTO conversations (id, title, notebook_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', convId, 'Studio chat', id, Date.now(), Date.now());
  const provider = { id: 'p-studio', name: 'Mock', kind: 'openai' as const, base_url: `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, api_key: '', location: 'local' as const, icon: '' };
  run('INSERT OR IGNORE INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', provider.id, provider.name, provider.kind, provider.base_url, provider.api_key, provider.location);
  saveSettings(provider.id, 'main', '', { json_schema: JSON.stringify({ name: 'custom_user_schema', schema: { type: 'object', properties: { foo: { type: 'string' } } } }) });

  const [, tool] = studioTool(id, convId, () => ({ provider, model: 'main' }), false);
  const bad = await tool.run({ kind: 'quiz', review: true }, new AbortController().signal);
  assert.equal(bad.ok, false);
  assert.match(bad.text, /review is for slides and video only/);

  script = [{ content: JSON.stringify({ title: 'Slide review', markdown: '## Cache\n- Nhanh\nNote: Ghi chú.' }) }];
  seen.length = 0;
  const ok = await tool.run({ kind: 'slides', review: true }, new AbortController().signal);
  assert.equal(ok.ok, true);

  let found: Out | undefined;
  for (let i = 0; i < 100 && !found?.status?.match(/outline|done|error/); i++) {
    found = ((await call('GET', `/notebooks/${id}/studio`)).data as Out[]).at(0);
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(found?.status, 'outline');
  assert.equal((seen[0] as unknown as { response_format?: unknown }).response_format, undefined);
  saveSettings(provider.id, 'main', '', {});
});

test('the Studio list gives each item the pictures and voices made for it, per model, apart from its words', async () => {
  const nb = (await call('POST', '/notebooks', { name: 'Media' })).data.notebook.id as string;
  const { logUsage } = await import('../../src/core/usage.ts');
  run("INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, options, created_at, updated_at) VALUES ('so-m', ?, 'video', 'V', 'done', 'lm', 'main', '{}', 1, 1)", nb);
  logUsage({ kind: 'studio', studioId: 'so-m' }, 'lm', 'main', { input: 100, output: 10 }); // its words: counted by the item's own tokens
  logUsage({ kind: 'image', studioId: 'so-m' }, 'cloud', 'banana', { input: 20, output: 0, picture: 1290 });
  logUsage({ kind: 'image', studioId: 'so-m' }, 'cloud', 'banana', { input: 20, output: 0, picture: 1290 });
  logUsage({ kind: 'speech', studioId: 'so-m' }, 'cloud', 'tts', { input: 50, output: 400 });
  logUsage({ kind: 'image' }, 'cloud', 'banana', { input: 20, output: 0, picture: 1290 }); // a chat's picture: not this item's
  const item = (await call('GET', `/notebooks/${nb}/studio`)).data.find((o: { id: string }) => o.id === 'so-m');
  const media = [...item.media].sort((a: { model: string }, b: { model: string }) => a.model.localeCompare(b.model));
  assert.deepEqual(
    media.map((m: { model: string; requests: number; picture: number; output: number }) => [m.model, m.requests, m.picture, m.output]),
    [['banana', 2, 2580, 0], ['tts', 1, 0, 400]],
  );
});

test('speechText expands code symbols for TTS while keeping real identifiers intact', async () => {
  const { speechText } = await import('../../src/chat/speech.ts');
  const vi = speechText('Trong C++, pHead->next != nullptr và chạy trong O(1).');
  assert.equal(vi, 'Trong C cộng cộng, pHead trỏ tới next khác nullptr và chạy trong O 1.');
  const en = speechText('In C++, pHead->next == nullptr takes O(n log n).', 'English');
  assert.equal(en, 'In C plus plus, pHead arrow next equals nullptr takes big O of n log n.');
});

test('studioBudget separates local (6k/10k) and cloud (12k/30k) caps while respecting model context', async () => {
  const { studioBudget } = await import('../../src/chat/studio.ts');
  const bigModel = { maxContext: 128_000, loaded: [] } as unknown as Parameters<typeof studioBudget>[2];
  const smallModel = { maxContext: 8_192, loaded: [] } as unknown as Parameters<typeof studioBudget>[2];
  assert.equal(studioBudget({}, { location: 'local' }, bigModel, true), 6_000);
  assert.equal(studioBudget({ room: 30_000 }, { location: 'local' }, bigModel, true), 10_000);
  assert.equal(studioBudget({ room: 30_000 }, { location: 'local' }, bigModel, false), 6_000);
  assert.equal(studioBudget({ room: 30_000 }, { location: 'local' }, smallModel, true), 4_096);
  assert.equal(studioBudget({}, { location: 'cloud' }, bigModel, true), 12_000);
  assert.equal(studioBudget({ room: 30_000 }, { location: 'cloud' }, bigModel, true), 30_000);
});

test('repairJson handles LaTeX \\underline/\\uparrow, BOM, and trailing commas without breaking valid \\uXXXX', () => {
  const shape = z.object({ title: z.string(), points: z.array(z.string()).min(1) });
  assert.deepEqual(
    parseShape('\uFEFF{"title":"Caf\\u00e9","points":["$\\underline{x} \\uparrow$",],}', shape),
    { ok: true, value: { title: 'Café', points: ['$\\underline{x} \\uparrow$'] } },
  );
  assert.equal(parseShape('{"title":"T","points":[}', shape).ok, false);
});

test('flashcards drop malformed extra items when at least 3 valid cards exist, and podcast splits long multi-sentence lines', () => {
  const validCard = { front: 'Q', back: 'A', source: 'notes.md', quote: 'some exact words from the source' };
  const fc = parseShape(
    JSON.stringify({ title: 'Cards', cards: [validCard, { front: '', back: 'bad' }, validCard, validCard, validCard] }),
    KINDS.flashcards.shape,
  );
  assert.equal(fc.ok, true);
  if (fc.ok) assert.equal((fc.value as unknown as { cards: unknown[] }).cards.length, 4);

  const tooFew = parseShape(JSON.stringify({ title: 'Cards', cards: [validCard, validCard, { front: '' }] }), KINDS.flashcards.shape);
  assert.equal(tooFew.ok, false);

  const longSpeech = `${'Câu thứ nhất giải thích ngắn gọn ý chính của bài học hôm nay. '.repeat(4)}Câu cuối chốt lại kiến thức quan trọng. ` + 'Thêm một câu nữa để vượt quá bốn trăm ký tự cho chắc chắn. '.repeat(3);
  assert.ok(longSpeech.length > 400);
  const pod = parseShape(
    JSON.stringify({
      title: 'Pod',
      speakers: [{ name: 'Lan', role: 'host' }, { name: 'Minh', role: 'guest' }],
      lines: [
        { speaker: 'Lan', text: 'Chào Minh.' },
        { speaker: 'Minh', text: longSpeech },
        { speaker: 'Lan', text: 'Rất rõ ràng.' },
        { speaker: 'Minh', text: 'Cảm ơn.' },
      ],
    }),
    KINDS.podcast.shapeFor!({ style: 'talk', speakers: 2 }),
  );
  assert.equal(pod.ok, true);
  if (pod.ok) {
    const lines = (pod.value as unknown as { lines: { speaker: number; text: string }[] }).lines;
    assert.ok(lines.length > 4);
    assert.ok(lines.every((l) => l.text.length <= 400));
  }
});

test('slides: illustrate places source:<id> and page:<sourceId>:<page> without an image model and blocks other notebooks or invalid pages', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { savePages } = await import('../../src/routes/uploads.ts');
  const nbA = (await call('POST', '/notebooks', { name: 'SlideVisualsA' })).data.notebook.id as string;
  const nbB = (await call('POST', '/notebooks', { name: 'SlideVisualsB' })).data.notebook.id as string;
  const now = Date.now();

  // Minimal 1-page vector PDF for nbA and another for nbB.
  const makePdf = (label: string) => {
    const stream = `0.1 0.3 0.8 RG 2 w 40 200 180 80 re S\nBT /F1 18 Tf 70 235 Td (${label}) Tj ET`;
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    ];
    let out = '%PDF-1.4\n';
    const at: number[] = [];
    objs.forEach((o, i) => {
      at.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  };

  const c = createCanvas(120, 80);
  const g = c.getContext('2d');
  g.fillStyle = '#0ea5e9';
  g.fillRect(0, 0, 120, 80);
  const pngBytes = await c.encode('png');

  const pdfA = 'pdf-vis-a';
  const imgA = 'img-vis-a';
  const pdfB = 'pdf-vis-b';
  const imgB = 'img-vis-b';
  writeFileSync(path.join(UPLOAD_DIR, pdfA), makePdf('Flowchart A'));
  writeFileSync(path.join(UPLOAD_DIR, imgA), pngBytes);
  writeFileSync(path.join(UPLOAD_DIR, pdfB), makePdf('Secret B'));
  writeFileSync(path.join(UPLOAD_DIR, imgB), pngBytes);

  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', pdfA, 'algo.pdf', 'application/pdf', 100, 'Page 1 flowchart.', now);
  savePages(pdfA, [0]);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', imgA, 'algo.pdf, page 1.png', 'image/png', pngBytes.length, null, now);
  run('INSERT INTO source_images VALUES (?, ?, ?, NULL, NULL, ?, ?)', imgA, pdfA, 1, 120, 80);
  await call('POST', `/notebooks/${nbA}/sources`, { files: [{ id: pdfA }] });

  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', pdfB, 'secret.pdf', 'application/pdf', 100, 'Secret page.', now);
  savePages(pdfB, [0]);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', imgB, 'secret.pdf, page 1.png', 'image/png', pngBytes.length, null, now);
  run('INSERT INTO source_images VALUES (?, ?, ?, NULL, NULL, ?, ?)', imgB, pdfB, 1, 120, 80);
  await call('POST', `/notebooks/${nbB}/sources`, { files: [{ id: pdfB }] });

  // Prompt catalog includes source: and page: entries even without an Image model.
  const docs = await import('../../src/chat/notebooks.ts').then((m) => m.readable(nbA));
  const askText = request(KINDS.slides, {}, docs);
  assert.match(askText, new RegExp(`source:${imgA}`));
  assert.match(askText, new RegExp(`page:${pdfA}:<pageNumber>`));
  assert.match(askText, /Do NOT invent free-text `Image:` descriptions/);
  assert.match(askText, new RegExp(`source:${imgA} .*: "Page 1 flowchart\\."`)); // what stands around it, to pick it by

  // a source that is itself a picture, even with no text in it, is offered and placed
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, NULL, ?)', 'pic-src', 'so-do.png', 'image/png', pngBytes.length, now);
  writeFileSync(path.join(UPLOAD_DIR, 'pic-src'), pngBytes);
  await call('POST', `/notebooks/${nbA}/sources`, { files: [{ id: 'pic-src' }] });
  const own = (await make(nbA, [{ content: JSON.stringify({ title: 'Ảnh', markdown: '## Sơ đồ\nImage: source:pic-src\n- Một ý\nNote: Xem hình.' }) }], 'slides')) as Out & { content: Deck };
  assert.equal(own.content.slides[0].picture, 'png');

  const deckMd = [
    `## Hình nguồn`,
    `Layout: picture`,
    `Image: source:${imgA}`,
    `Hình trích từ giáo trình.`,
    `Note: Hình gốc trang 1.`,
    ``,
    `## Sơ đồ PDF`,
    `Image: page:${pdfA}:1`,
    `- Khởi tạo tổng`,
    `Note: Trang PDF vẽ bằng shape.`,
    ``,
    `## Kiểm tra ranh giới`,
    `Image: source:${imgB}`,
    `1. Không được lấy ảnh notebook khác`,
    `2. Phải bỏ qua`,
    `Note: Phải bỏ qua.`,
    ``,
    `## Trang PDF khác notebook`,
    `Image: page:${pdfB}:1`,
    `> Không được render PDF notebook khác`,
    `> — Kiểm thử`,
    `Note: Phải bỏ qua.`,
    ``,
    `## Trang lỗi`,
    `Image: page:${pdfA}:99`,
    `- Trang ngoài phạm vi phải bỏ qua`,
    `Note: Ngoài phạm vi trang.`,
    ``,
    `## Prompt tự do`,
    `Image: a cute robot drawing`,
    `- Bỏ qua khi chưa chọn model vẽ ảnh`,
    `Note: Không có Image model.`,
  ].join('\n');

  const made = (await make(nbA, [{ content: JSON.stringify({ title: 'Slide Hình Nguồn', markdown: deckMd }) }], 'slides')) as Out & {
    content: Deck;
  };
  assert.equal(made.status, 'done');
  assert.equal(made.content.slides[0].picture, 'png');
  assert.equal(made.content.slides[1].picture, 'png');
  assert.equal(made.content.slides[2].picture, undefined);
  assert.equal(made.content.slides[3].picture, undefined);
  assert.equal(made.content.slides[4].picture, undefined);
  assert.equal(made.content.slides[5].picture, undefined);

  const r0 = await fetch(`${base}/notebooks/${nbA}/studio/${made.id}/picture/0`);
  assert.equal(r0.status, 200);
  assert.equal(r0.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await r0.arrayBuffer()), pngBytes);

  const r1 = await fetch(`${base}/notebooks/${nbA}/studio/${made.id}/picture/1`);
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await r1.arrayBuffer()).length > 100);

  // Revise slide can also attach/place a source:<id> visual immediately.
  script = [
    {
      content: JSON.stringify({
        markdown: `## Hình nguồn cập nhật\nLayout: picture\nImage: source:${imgA}\nMô tả mới cho hình trang 1.\nNote: Đã cập nhật ghi chú.`,
      }),
    },
  ];
  const rev = await call('POST', `/notebooks/${nbA}/studio/${made.id}/revise`, { slide: 2, instruction: 'attach source image' });
  assert.equal(rev.status, 200);
  const revSlide = (rev.data as { id: string; content: Deck }[]).find((x) => x.id === made.id)!.content.slides[2];
  assert.equal(revSlide.title, 'Hình nguồn cập nhật');
  assert.equal(revSlide.picture, 'png');
});

test('infographic: aspect ratio, PATCH aspect, reviseInfographic with verified citations, and undoRevise', async () => {
  const nb = (await call('POST', '/notebooks', { name: 'InfoRevise' })).data.notebook.id as string;
  const now = Date.now();
  const srcText = 'CPU cache reduces latency to 1 ns compared with 100 ns in RAM. Cache hits reach 95% on sequential code.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'inf-src', 'cache.md', 'text/plain', srcText.length, srcText, now);
  writeFileSync(path.join(UPLOAD_DIR, 'inf-src'), srcText);
  await call('POST', `/notebooks/${nb}/sources`, { files: [{ id: 'inf-src' }] });

  const initialPoster = {
    title: 'Memory Cache',
    subtitle: 'Why latency matters',
    stats: [{ value: '1 ns', label: 'L1 latency', source: 'cache.md', quote: 'CPU cache reduces latency to 1 ns compared with 100 ns in RAM' }],
    pointsHeading: 'Core ideas',
    points: [
      { icon: 'cpu', heading: 'Fast L1', text: 'CPU cache cuts latency dramatically.', source: 'cache.md', quote: 'CPU cache reduces latency to 1 ns compared with 100 ns in RAM' },
      { icon: 'zap', heading: 'High hit rate', text: 'Sequential access gets 95% hits.', source: 'cache.md', quote: 'Cache hits reach 95% on sequential code' },
      { icon: 'layers', heading: 'RAM fallback', text: 'RAM takes 100 ns on miss.', source: 'cache.md', quote: 'compared with 100 ns in RAM' },
    ],
    takeaway: 'Locality drives cache speed.',
  };
  const made = (await make(nb, [{ content: JSON.stringify(initialPoster) }], 'infographic', { aspect: 'landscape' })) as Out & {
    content: { title: string; style?: string; aspect?: string; stats: { verified: boolean }[]; undo?: unknown };
  };
  assert.equal(made.status, 'done');
  assert.equal(made.content.aspect, 'landscape');

  // Switch aspect & style via PATCH
  const patched = await call('PATCH', `/notebooks/${nb}/studio/${made.id}`, { style: 'neon', aspect: 'square' });
  assert.equal(patched.status, 200);
  const afterPatch = (patched.data as (typeof made)[]).find((x) => x.id === made.id)!;
  assert.equal(afterPatch.content.style, 'neon');
  assert.equal(afterPatch.content.aspect, 'square');

  // Non-infographic rejects aspect updates
  const deckMade = (await make(nb, [{ content: JSON.stringify({ title: 'Deck', markdown: '## One\n- Point\nNote: n' }) }], 'slides')) as Out;
  const badPatch = await call('PATCH', `/notebooks/${nb}/studio/${deckMade.id}`, { aspect: 'landscape' });
  assert.equal(badPatch.status, 400);

  // Revise infographic keeps style/aspect, verifies quotes, and stores undo snapshot
  script = [
    {
      content: JSON.stringify({
        ...initialPoster,
        title: 'Memory Cache Revised',
        points: [
          ...initialPoster.points.slice(0, 2),
          { icon: 'layers', heading: 'Sequential speed', text: 'Sequential code reaches 95% hits.', source: 'cache.md', quote: 'Cache hits reach 95% on sequential code' },
        ],
      }),
    },
  ];
  const revised = await call('POST', `/notebooks/${nb}/studio/${made.id}/revise`, { instruction: 'focus point 3 on hit rate' });
  assert.equal(revised.status, 200);
  const afterRevise = (revised.data as (typeof made)[]).find((x) => x.id === made.id)!;
  assert.equal(afterRevise.content.title, 'Memory Cache Revised');
  assert.equal(afterRevise.content.style, 'neon');
  assert.equal(afterRevise.content.aspect, 'square');
  assert.equal(afterRevise.content.stats[0].verified, true);
  assert.ok(afterRevise.content.undo);

  // Undo restores previous title and clears undo
  const undone = await call('POST', `/notebooks/${nb}/studio/${made.id}/revise`, { undo: true });
  assert.equal(undone.status, 200);
  const afterUndo = (undone.data as (typeof made)[]).find((x) => x.id === made.id)!;
  assert.equal(afterUndo.content.title, 'Memory Cache');
  assert.equal(afterUndo.content.undo, undefined);
});

test('notebooks view exposes academic citation metadata from notebook_sources.meta_json', async () => {
  const nb = (await call('POST', '/notebooks', { name: 'CitationsNb' })).data.notebook.id as string;
  const now = Date.now();
  const body = 'Transformer attention paper abstract.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'cite-src', 'Vaswani2017.pdf', 'text/plain', body.length, body, now);
  writeFileSync(path.join(UPLOAD_DIR, 'cite-src'), body);
  run(
    'INSERT INTO notebook_sources (notebook_id, attachment_id, added_at, meta_json) VALUES (?, ?, ?, ?)',
    nb,
    'cite-src',
    now,
    JSON.stringify({
      title: 'Attention Is All You Need',
      authors: ['Ashish Vaswani', 'Noam Shazeer'],
      year: 2017,
      venue: 'NeurIPS',
      doi: '10.5555/3295222.3295349',
      arxiv: '1706.03762',
      url: 'https://arxiv.org/abs/1706.03762',
    }),
  );
  const view = (await call('GET', `/notebooks/${nb}`)).data as {
    sources: { id: string; citation?: { title?: string; authors?: string[]; year?: number; venue?: string; doi?: string; arxiv?: string; url?: string } }[];
  };
  const src = view.sources.find((s) => s.id === 'cite-src')!;
  assert.deepEqual(src.citation, {
    title: 'Attention Is All You Need',
    authors: ['Ashish Vaswani', 'Noam Shazeer'],
    year: 2017,
    venue: 'NeurIPS',
    doi: '10.5555/3295222.3295349',
    arxiv: '1706.03762',
    url: 'https://arxiv.org/abs/1706.03762',
  });
});
