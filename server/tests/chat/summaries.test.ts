import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import type { Cite } from '../../src/chat/notebooks.ts';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.SUMMARY_RETRY_MS = '10';
const { all, db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { groupsOf, planSections, startSummaries } = await import('../../src/chat/summaries.ts');
const { notebookContext } = await import('../../src/chat/notebooks.ts');
const { studioSample } = await import('../../src/chat/studio.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
const { estTokens } = await import('../../src/chat/context.ts');

// OpenAI-compatible mock: every request is a summary; a status in `fail` fails the next requests instead.
let fail: number[] = [];
let count = 0;
const seen: { messages: { role: string; content: string }[] }[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    seen.push(JSON.parse(raw));
    const status = fail.shift();
    if (status) return void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'The model is overloaded' } }));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: `<think>hmm</think>Summary number ${++count} of what the text says.` } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.write(chunk({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } }));
    res.end('data: [DONE]\n\n');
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
type Summary = { status: string; done: number; total: number; tokens: number; error: string | null; stale: boolean };
type View = { notebook: { id: string }; sources: { id: string; summary?: Summary }[] };
const notebook = async () => (await call('POST', '/notebooks', { name: 'Books' })).data.notebook.id as string;
const summary = async (nb: string, id: string) => ((await call('GET', `/notebooks/${nb}`)).data as View).sources.find((s) => s.id === id)?.summary;
async function finished(nb: string, id: string) {
  for (let i = 0; i < 200; i++) {
    const s = await summary(nb, id);
    if (s && s.status !== 'queued' && s.status !== 'running') return s;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still running');
}

// A source in the notebook; with page starts it is a PDF.
function source(nb: string, id: string, text: string, starts?: number[]) {
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, `${id}.${starts ? 'pdf' : 'md'}`, starts ? 'application/pdf' : 'text/plain', text.length, text, Date.now());
  if (starts) run('INSERT INTO attachment_pages VALUES (?, ?)', id, JSON.stringify(starts));
  run('INSERT INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES (?, ?, ?)', nb, id, Date.now());
}
// `n` pages of about 400 tokens each
function pages(n: number, tag = 'Page') {
  let text = '';
  const starts: number[] = [];
  for (let p = 1; p <= n; p++) {
    if (p > 1) text += '\n\n';
    starts.push(text.length);
    text += `${tag} ${p} ` + 'lorem ipsum dolor sit amet '.repeat(60);
  }
  return { text, starts };
}
const rows = (id: string, level: number) => all<{ idx: number; start: number; end: number; page_from: number | null; page_to: number | null; text: string }>('SELECT * FROM source_summaries WHERE attachment_id = ? AND level = ? ORDER BY idx', id, level);

test('planSections: by pages (at most 10, about 6000 tokens), else at line ends; groupsOf: even groups of at most 15', () => {
  // small pages: the 10-page cap decides
  const small = pages(25);
  const a = planSections(small.text, small.starts);
  assert.deepEqual(a.map((s) => [s.pageFrom, s.pageTo]), [[1, 10], [11, 20], [21, 25]]);
  assert.equal(a[0].start, 0);
  assert.equal(a[1].start, a[0].end); // no gap, no overlap
  assert.equal(a[2].end, small.text.length);
  // big pages (about 2500 tokens): two fit in a section, not three
  const bigText = Array.from({ length: 5 }, (_, i) => `Page ${i} ` + 'a'.repeat(10_000)).join('\n\n');
  const starts = [0, 1, 2, 3, 4].map((i) => bigText.indexOf(`Page ${i} `));
  assert.deepEqual(planSections(bigText, starts).map((s) => [s.pageFrom, s.pageTo]), [[1, 2], [3, 4], [5, 5]]);

  // no pages: cut where a line ends, every section about the target
  const text = Array.from({ length: 300 }, (_, i) => `Line ${i} `.padEnd(399, 'x') + '\n').join('');
  const b = planSections(text, null);
  assert.equal(b.length, 5); // 300 lines of 100 tokens: 60 lines in each
  assert.ok(b.every((s) => s.pageFrom === null && text[s.end - 1] === '\n' && estTokens(text.slice(s.start, s.end)) <= 6000));
  assert.equal(b.at(-1)!.end, text.length);
  // one line longer than a section is cut by characters; blanks only: no section
  assert.ok(planSections('y'.repeat(100_000), null).length >= 4);
  assert.deepEqual(planSections('  \n\n  ', null), []);

  assert.deepEqual(groupsOf(15).map((g) => g.length), [15]);
  assert.deepEqual(groupsOf(16).map((g) => g.length), [8, 8]);
  assert.deepEqual(groupsOf(31).map((g) => g.length), [11, 10, 10]);
  assert.deepEqual(groupsOf(16)[1], [8, 9, 10, 11, 12, 13, 14, 15]);
});

test('summaries of a PDF: sections by pages, then one summary of them; ranges, pages and tokens kept; thinking left out', async () => {
  const nb = await notebook();
  const { text, starts } = pages(30);
  source(nb, 'pdf30', text, starts);
  seen.length = 0;
  const r = await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' });
  assert.equal(r.status, 200);
  const s = await finished(nb, 'pdf30');
  assert.deepEqual([s.status, s.done, s.total, s.tokens, s.stale], ['done', 3, 3, 440, false]);
  assert.equal(seen.length, 4);
  const l0 = rows('pdf30', 0);
  assert.deepEqual(l0.map((x) => [x.page_from, x.page_to]), [[1, 10], [11, 20], [21, 30]]);
  assert.equal(l0[1].start, starts[10]);
  assert.match(l0[0].text, /^Summary number \d+/); // no <think> in it
  const top = rows('pdf30', 1);
  assert.deepEqual(top.map((x) => [x.start, x.end, x.page_from, x.page_to]), [[0, text.length, 1, 30]]);
  assert.match(seen[0].messages[1].content, /^Document: pdf30\.pdf, pages 1–10\n\nPage 1 /);
  assert.match(seen[3].messages[1].content, /^Part 1 \(pages 1–10\):\nSummary number \d+ [\s\S]*Part 3 \(pages 21–30\):/);

  // viewing: the whole-source summary and the sections
  const v = (await call('GET', `/notebooks/${nb}/sources/pdf30/summaries`)).data;
  assert.equal(v.document.page_to, 30);
  assert.equal(v.sections.length, 3);

  // the text changes: stale, not used, shown as such; making them again starts over
  run("UPDATE attachments SET text = text || ' more' WHERE id = 'pdf30'");
  assert.equal((await summary(nb, 'pdf30'))!.stale, true);
  assert.equal((await call('GET', `/notebooks/${nb}/sources/pdf30/summaries`)).status, 404);
  assert.equal((await call('GET', `/notebooks/${nb}/summaries/estimate`)).data.sources, 1);
  seen.length = 0;
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' });
  const again = await finished(nb, 'pdf30');
  assert.deepEqual([again.status, again.stale, again.tokens], ['done', false, 440]); // tokens of this run only
  assert.equal(seen.length, 4);
});

test('summaries of a long source: levels down to one; the estimate; resume skips stored sections', async () => {
  const nb = await notebook();
  const text = Array.from({ length: 960 }, (_, i) => `Line ${i} `.padEnd(399, 'x') + '\n').join('');
  source(nb, 'long', text);
  // 16 sections: 16 calls, then 2 of 8 summaries, then 1 of those 2
  const est = (await call('GET', `/notebooks/${nb}/summaries/estimate`)).data;
  assert.deepEqual(est, { sources: 1, calls: 19, inputTokens: Math.round(estTokens(text)) + 16 * 300 + 2 * 300, outputTokens: 19 * 300 });
  seen.length = 0;
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' });
  const s = await finished(nb, 'long');
  assert.deepEqual([s.status, s.done, s.total, s.tokens], ['done', 16, 16, 19 * 110]);
  assert.deepEqual([0, 1, 2].map((l) => rows('long', l).length), [16, 2, 1]);
  assert.deepEqual(rows('long', 1).map((x) => [x.start, x.end]), [[rows('long', 0)[0].start, rows('long', 0)[7].end], [rows('long', 0)[8].start, rows('long', 0)[15].end]]);
  assert.equal(rows('long', 2)[0].page_from, null);
  assert.equal((await call('GET', `/notebooks/${nb}/summaries/estimate`)).data.sources, 0); // fresh: nothing to do

  // a job stopped half way (two sections stored) goes on with the rest only
  const nb2 = await notebook();
  source(nb2, 'half', text);
  run("INSERT INTO summary_jobs (attachment_id, status, provider_id, model, text_len, tokens, created_at, updated_at) VALUES ('half', 'running', 'lm', 'main', ?, 220, 1, 1)", text.length);
  const done = rows('long', 0);
  for (const i of [0, 1]) run("INSERT INTO source_summaries VALUES ('half', 0, ?, ?, ?, NULL, NULL, 'kept')", i, done[i].start, done[i].end);
  seen.length = 0;
  startSummaries();
  const resumed = await finished(nb2, 'half');
  assert.deepEqual([resumed.status, resumed.done], ['done', 16]);
  assert.equal(seen.length, 14 + 3);
  assert.equal(rows('half', 0)[0].text, 'kept');
  assert.equal(resumed.tokens, 220 + 17 * 110);
});

test('summaries: retried after an error, a job that keeps failing says why and can be made again; refused while OCR runs, for Auto, for a cloud model in local only mode', async () => {
  const nb = await notebook();
  const { text, starts } = pages(30);
  source(nb, 'flaky', text, starts);
  fail = [503, 503, 503]; // all three tries of the first call
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' });
  const e = await finished(nb, 'flaky');
  assert.equal(e.status, 'error');
  assert.match(e.error!, /^Failed after 3 tries: .*overloaded/);
  assert.equal(e.done, 0);

  fail = [503, 503]; // two errors, the third try works
  seen.length = 0;
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' });
  const ok = await finished(nb, 'flaky');
  assert.deepEqual([ok.status, ok.error, ok.done], ['done', null, 3]);
  assert.equal(seen.length, 6);

  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'scan', 'scan.pdf', 'application/pdf', 1, '', Date.now());
  run('INSERT INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES (?, ?, ?)', nb, 'scan', Date.now());
  run("INSERT INTO ocr_jobs VALUES ('scan', 'running', '[1]', NULL, 1, 1)");
  const busy = await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main', sources: ['scan'] });
  assert.equal(busy.status, 400);
  assert.match(busy.data.error, /scan\.pdf is still being read \(OCR\)/);
  assert.equal((await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'auto' })).data.error.slice(0, 18), 'Pick a model in th');
  assert.match((await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'nobody', model: 'main' })).data.error, /Provider not found/);

  const stale = await notebook();
  const p = pages(30);
  source(stale, 'again', p.text, p.starts);
  setLocalOnlyMode(true);
  assert.match((await call('POST', `/notebooks/${stale}/summaries`, { providerId: 'cloud', model: 'main' })).data.error, /Local only mode is on/);
  setLocalOnlyMode(false);
  assert.equal((await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' })).status, 400); // nothing left to make
});

test('summaries: a job that failed half way goes on from the sections it made when asked again', async () => {
  const nb = await notebook();
  const { text, starts } = pages(30);
  source(nb, 'halfway', text, starts);
  fail = [0, 503, 503, 503]; // the first section works, every try of the second fails
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' });
  const e = await finished(nb, 'halfway');
  assert.deepEqual([e.status, e.done], ['error', 1]);
  const first = rows('halfway', 0)[0].text;
  seen.length = 0;
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main' });
  const ok = await finished(nb, 'halfway');
  assert.deepEqual([ok.status, ok.done], ['done', 3]);
  assert.equal(seen.length, 3); // sections 2 and 3, then the whole
  assert.equal(rows('halfway', 0)[0].text, first);
});

test('overview: when the sections do not fit, the summaries a level up are sent, so the whole source is covered', async () => {
  const nb = await notebook();
  const text = 'x'.repeat(160_000);
  source(nb, 'huge', text);
  run("INSERT INTO summary_jobs (attachment_id, status, provider_id, model, text_len, tokens, created_at, updated_at) VALUES ('huge', 'done', 'lm', 'main', ?, 0, 1, 1)", text.length);
  const add = (level: number, idx: number, start: number, end: number, words: number) =>
    run('INSERT INTO source_summaries VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)', 'huge', level, idx, start, end, `L${level}#${idx} ` + 'word '.repeat(words));
  for (let i = 0; i < 16; i++) add(0, i, i * 10_000, (i + 1) * 10_000, 900); // 16 sections of ~1100 tokens: more than the room
  add(1, 0, 0, 80_000, 250);
  add(1, 1, 80_000, 160_000, 250);
  add(2, 0, 0, 160_000, 250);
  const cites: Cite[] = [];
  const plan = await notebookContext(nb, 100_000, ['anything'], cites, true);
  assert.deepEqual(cites.map((c) => [c.start, c.length]), [[0, 160_000], [0, 80_000], [80_000, 80_000]]);
  assert.match(plan.text, /L2#0[\s\S]*L1#0[\s\S]*L1#1/);
  assert.doesNotMatch(plan.text, /L0#/);
});

test('estimate for a 300-page book', async () => {
  const nb = await notebook();
  const { text, starts } = pages(300);
  source(nb, 'book300', text, starts);
  const e = (await call('GET', `/notebooks/${nb}/summaries/estimate`)).data;
  // 30 sections of 10 pages, 2 summaries of 15, 1 of those 2
  assert.deepEqual(e, { sources: 1, calls: 33, inputTokens: Math.round(estTokens(text)) + 30 * 300 + 2 * 300, outputTokens: 33 * 300 });
  console.log('300 pages of ~400 tokens:', JSON.stringify(e));
});

test('overview: sources with summaries send them as citations, the others passages; off is as before', async () => {
  const nb = await notebook();
  const { text, starts } = pages(30, 'Alpha');
  source(nb, 'sumd', text, starts);
  source(nb, 'plain', 'Beta explains the zebra crossing rules in a few words.');
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main', sources: ['sumd'] });
  await finished(nb, 'sumd');

  const cites: Cite[] = [];
  const plan = await notebookContext(nb, 100_000, ['zebra crossing'], cites, true);
  assert.match(plan.text, /AI-written summaries[\s\S]*check it with source_search or source_read/);
  assert.match(plan.text, /\[1\] sumd\.pdf · Summary, pages 1–30\nSummary number \d+/);
  assert.match(plan.text, /\[2\] sumd\.pdf · Summary, pages 1–10\n/);
  assert.match(plan.text, /\[4\] sumd\.pdf · Summary, pages 21–30\n/);
  assert.match(plan.text, /\[5\] plain\.md\nBeta explains the zebra/); // a source without summaries: passages, numbered on
  assert.deepEqual([cites.length, cites[0].heading, cites[0].page, cites[0].start, cites[0].length], [5, 'Summary, pages 1–30', 1, 0, text.length]);
  assert.deepEqual([cites[1].page, cites[1].start, cites[1].length], [1, 0, starts[10]]);
  assert.equal(cites[4].name, 'plain.md');
  assert.equal(plan.sources!.passages, 5);

  // off: exactly what it was
  const off = await notebookContext(nb, 100_000, ['zebra crossing'], []);
  assert.doesNotMatch(off.text, /Summary|summaries/);
  assert.match(off.text, /\[1\] plain\.md\nBeta explains/);
  assert.equal(off.text, (await notebookContext(nb, 100_000, ['zebra crossing'], [], false)).text);
  // on, but nothing is summarised: the same as off
  run("UPDATE attachments SET text = text || ' x' WHERE id = 'sumd'");
  const stale = await notebookContext(nb, 100_000, ['zebra crossing'], [], true);
  const staleOff = await notebookContext(nb, 100_000, ['zebra crossing'], [], false);
  assert.equal(stale.text, staleOff.text);
});

test('studio without a topic: a big source with summaries gives half its share to them, marked, and half to real passages', async () => {
  const nb = await notebook();
  const { text, starts } = pages(30, 'Gamma');
  source(nb, 'gam', text, starts);
  await call('POST', `/notebooks/${nb}/summaries`, { providerId: 'lm', model: 'main', sources: ['gam'] });
  await finished(nb, 'gam');
  const doc = { id: 'gam', name: 'gam.pdf', text, selected: 1 } as Parameters<typeof studioSample>[0][number];
  const r = await studioSample([doc], 3000);
  assert.match(r.text, /^--- Source: gam\.pdf ---\n\[Excerpts of this source, in order: the rest is left out\.\]\n\[Summary of pages 1–10, written by AI: do not quote it\]\nSummary number \d+/);
  assert.match(r.text, /\[Summary of pages 21–30, written by AI: do not quote it\]/);
  assert.match(r.text, /\[page \d+\] \S/); // real passages, with their pages
  assert.ok(estTokens(r.text) < 3100, `${estTokens(r.text)} tokens`);
  assert.deepEqual(r.used.map((u) => u.part), ['part']);
  // with a topic: no summaries
  assert.doesNotMatch((await studioSample([doc], 3000, 'Gamma lorem')).text, /Summary of/);
  // overview, too little room for its sections: the level above covers all of it, and real passages still fit
  run("UPDATE source_summaries SET text = text || ? WHERE attachment_id = 'gam' AND level = 0", ' long'.repeat(1000));
  const level = (t: string) => (t.match(/\[Summary of pages/g) ?? []).length;
  const top = await studioSample([doc], 3000, undefined, true);
  assert.equal(level(top.text), 1);
  assert.match(top.text, /\[Summary of pages 1–30, written by AI/);
  assert.match(top.text, /\[page \d+\] \S/);
});
