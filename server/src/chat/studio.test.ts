import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { z } from 'zod';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.STUDIO_RETRY_MS = '10';
const { db, get, run, UPLOAD_DIR } = await import('../core/db.ts');
const { HttpError } = await import('../core/http.ts');
const { notebooks } = await import('../routes/notebooks.ts');
const { parseShape, studioInput } = await import('./studio.ts');
const { setLocalOnlyMode } = await import('./privacy.ts');

// OpenAI-compatible mock: each request takes the next scripted reply; an HTTP status instead fails it.
type Reply = { content?: string; finish?: string | null; status?: number };
let script: Reply[] = [];
const seen: { messages: { role: string; content: string }[] }[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    seen.push(JSON.parse(raw));
    const r = script.shift() ?? { content: 'no more replies' };
    if (r.status) return void res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'The model is overloaded' } }));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: r.content ?? '' } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: r.finish === undefined ? 'stop' : r.finish }] }));
    res.write(chunk({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } }));
    res.end('data: [DONE]\n\n');
  });
});
mock.listen(0);
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'cloud', 'Cloud', 'openai', 'http://127.0.0.1:1/v1', '', 'cloud');

const app = express().use(express.json()).use('/notebooks', notebooks);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0);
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
type Out = { id: string; status: string; title: string; content: { points: string[] } | null; error: string | null; tries: number; tokens: number | null; sources: { name: string; part: string }[] };
// Starts one and waits until it is no longer running.
async function make(id: string, replies: Reply[]) {
  script = replies;
  seen.length = 0;
  const started = (await call('POST', `/notebooks/${id}/studio`, { kind: 'keypoints', providerId: 'lm', model: 'main' })).data as Out[];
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
  assert.match((parseShape('{"title": "T", "points": ["a",', shape) as { error: string }).error, /^there is no JSON object|^it is not valid JSON/);
  assert.match((parseShape('{"title":"T","points":[}', shape) as { error: string }).error, /^it is not valid JSON/);
  assert.match((parseShape('{"title":"T","points":[]}', shape) as { error: string }).error, /^it does not have the right shape: points:/);
});

test('studioInput: whole sources while they fit, then one cut short, then none', () => {
  const src = (id: string, text: string) => ({ id, name: `${id}.md`, text, selected: 1 }) as Parameters<typeof studioInput>[0][number];
  const r = studioInput([src('a', 'x'.repeat(4000)), src('b', 'y'.repeat(8000)), src('c', 'z'.repeat(400))], 2000);
  assert.deepEqual(r.used.map((u) => u.part), ['all', 'part', 'none']);
  assert.match(r.text, /^--- Source: a\.md ---\nx+\n\n--- Source: b\.md ---\ny+$/);
  assert.ok(r.text.length < 4000 + 8000);
});

test('studio: retries with the error, starts over after a cut-off or an outage, gives up clearly', async () => {
  const id = (await call('POST', '/notebooks', { name: 'Study' })).data.notebook.id as string;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'src', 'notes.md', 'text/plain', 20, 'RAM lưu dữ liệu tạm.', Date.now());
  writeFileSync(path.join(UPLOAD_DIR, 'src'), 'RAM lưu dữ liệu tạm.');
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'src' }] });

  // not JSON, then the wrong shape, then right: the retries are told what was wrong
  let o = await make(id, [{ content: 'Sure! Here are the points.' }, { content: '{"title":"RAM","points":[]}' }, { content: '{"title":"RAM","points":["RAM lưu dữ liệu tạm."]}' }]);
  assert.deepEqual([o.status, o.title, o.content?.points, o.tries, o.tokens], ['done', 'RAM', ['RAM lưu dữ liệu tạm.'], 3, 330]);
  assert.deepEqual(o.sources, [{ id: 'src', name: 'notes.md', part: 'all' }]);
  assert.match(seen[0].messages[1].content, /key points[\s\S]*--- Source: notes\.md ---\nRAM lưu/);
  assert.match(seen[1].messages.at(-1)!.content, /cannot be used: there is no JSON object in it/);
  assert.match(seen[2].messages.at(-1)!.content, /does not have the right shape: points/);

  // cut off at the limit, then an outage: both start over (no "carry on" from half an object)
  o = await make(id, [{ content: '{"title":"RAM","poi', finish: 'length' }, { status: 503 }, { content: '{"title":"Bộ nhớ","points":["a"]}' }]);
  assert.deepEqual([o.status, o.title], ['done', 'Bộ nhớ']);
  assert.equal(seen[1].messages.length, 2);
  assert.equal(seen[2].messages.length, 2);

  // three bad answers: an error that says why, and no content saved
  o = await make(id, [{ content: 'x' }, { content: 'y' }, { content: '{"title":"T"}' }]);
  assert.equal(o.status, 'error');
  assert.match(o.error!, /^Failed after 3 tries: the answer could not be used: it does not have the right shape: points/);
  assert.equal(o.content, null);

  // nothing ticked
  await call('PATCH', `/notebooks/${id}/sources/src`, { selected: false });
  o = await make(id, []);
  assert.match(o.error!, /No source is ticked/);
  await call('PATCH', `/notebooks/${id}/sources/src`, { selected: true });

  // refused up front: Auto, an unknown kind, a cloud provider while Local only mode is on
  assert.match((await call('POST', `/notebooks/${id}/studio`, { kind: 'keypoints', providerId: 'lm', model: 'auto' })).data.error, /Pick a model/);
  assert.equal((await call('POST', `/notebooks/${id}/studio`, { kind: 'poem', providerId: 'lm', model: 'main' })).status, 400);
  setLocalOnlyMode(true);
  assert.match((await call('POST', `/notebooks/${id}/studio`, { kind: 'keypoints', providerId: 'cloud', model: 'm' })).data.error, /Local only mode is on/);
  setLocalOnlyMode(false);

  // delete one, then the notebook takes the rest with it
  const all = (await call('GET', `/notebooks/${id}/studio`)).data as Out[];
  assert.equal(all.length, 4);
  assert.equal(((await call('DELETE', `/notebooks/${id}/studio/${all[0].id}`)).data as Out[]).length, 3);
  await call('DELETE', `/notebooks/${id}`);
  assert.equal(get<{ n: number }>('SELECT COUNT(*) AS n FROM studio_outputs')!.n, 0);
});
