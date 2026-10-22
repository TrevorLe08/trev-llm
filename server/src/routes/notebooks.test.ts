import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run, UPLOAD_DIR } = await import('../core/db.ts');
const { HttpError } = await import('../core/http.ts');
const { notebooks } = await import('./notebooks.ts');
const { projects } = await import('./projects.ts');
const { conversations } = await import('./conversations.ts');
const { chat } = await import('./chat.ts');
const { notebookContext, notebookTools } = await import('../chat/notebooks.ts');

// OpenAI-compatible mock: answers "ok" and keeps every request.
const seen: { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] }[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    seen.push(JSON.parse(raw));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'ok' } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.write(chunk({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 1 } }));
    res.end('data: [DONE]\n\n');
  });
});
mock.listen(0);
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');

const app = express().use(express.json()).use('/notebooks', notebooks).use('/projects', projects).use('/conversations', conversations).use('/', chat);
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
const file = (id: string, name: string, text: string) => {
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, name, 'text/plain', text.length, text, Date.now());
  writeFileSync(path.join(UPLOAD_DIR, id), text);
};
type View = { notebook: { id: string; name: string }; sources: { id: string; name: string; selected: boolean; tokens: number }[] };

test('notebooks: create, rename, add, select and remove sources; delete keeps files used elsewhere', async () => {
  const v = (await call('POST', '/notebooks', { name: 'Computer architecture' })).data as View;
  const id = v.notebook.id;
  assert.deepEqual(v.sources, []);
  assert.equal((await call('POST', '/notebooks', { name: ' ' })).status, 400);

  file('s1', 'chapter1.md', 'Binary numbers use two digits.');
  file('s2', 'chapter2.md', 'Two’s complement stores negative integers.');
  file('s3', 'shared.md', 'Also used by a project.');
  let r = (await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's1' }] })).data as View;
  assert.deepEqual(r.sources.map((s) => [s.name, s.selected]), [['chapter1.md', true], ['chapter2.md', true], ['shared.md', true]]);
  assert.equal((await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'nope' }] })).status, 400);

  r = (await call('PATCH', `/notebooks/${id}/sources/s2`, { selected: false })).data as View;
  assert.equal(r.sources.find((s) => s.id === 's2')?.selected, false);
  assert.equal((await call('PATCH', `/notebooks/${id}/sources/zzz`, { selected: false })).status, 404);
  assert.equal(((await call('PATCH', `/notebooks/${id}`, { name: 'CA' })).data as View).notebook.name, 'CA');
  assert.equal((await call('GET', `/notebooks/${id}/sources/s1/text`)).data.text, 'Binary numbers use two digits.');

  const list = (await call('GET', '/notebooks')).data as { id: string; sources: number; chats: number }[];
  assert.deepEqual(list.map((n) => [n.id, n.sources, n.chats]), [[id, 3, 0]]);

  // Removing a source drops its file when nothing else uses it.
  await call('DELETE', `/notebooks/${id}/sources/s1`);
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', 's1'), undefined);
  assert.equal(existsSync(path.join(UPLOAD_DIR, 's1')), false);

  // A file a project also uses survives the notebook; one only the notebook used goes with it.
  const p = (await call('POST', '/projects', { name: 'P' })).data.project.id;
  await call('POST', `/projects/${p}/files`, { files: [{ id: 's3' }] });
  const conv = (await call('POST', '/conversations', { notebookId: id })).data.conversation.id;
  assert.equal((await call('DELETE', `/notebooks/${id}`)).status, 200);
  assert.ok(get('SELECT 1 FROM attachments WHERE id = ?', 's3'));
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', 's2'), undefined);
  assert.equal(get('SELECT 1 FROM conversations WHERE id = ?', conv), undefined);
  assert.equal((await call('GET', `/notebooks/${id}`)).status, 404);
});

test("a notebook chat reads only the selected sources, whole while they fit, and searches the rest", async () => {
  const id = ((await call('POST', '/notebooks', { name: 'Study' })).data as View).notebook.id;
  file('a', 'integrals.md', 'Tích phân là phép toán ngược của đạo hàm.');
  file('b', 'secret.md', 'This one is left out.');
  file('c', 'long.md', `Chương 2 Đạo hàm\n${'Đạo hàm đo tốc độ thay đổi. '.repeat(400)}`);
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  await call('PATCH', `/notebooks/${id}/sources/b`, { selected: false });

  const all = notebookContext(id, 100_000).text;
  assert.match(all, /notebook "Study"[\s\S]*--- Source: integrals\.md ---\nTích phân/);
  assert.match(all, /The full text of every source is below/);
  assert.doesNotMatch(all, /secret|left out/);
  const some = notebookContext(id, 100).text;
  assert.match(some, /The full text of 1 of the 2 sources is below\. For the others, call source_search/);
  assert.doesNotMatch(some, /--- Source: long\.md ---/);

  const tools = new Map(notebookTools(id));
  const found = await tools.get('source_search')!.run({ query: 'dao ham toc do' }, new AbortController().signal);
  assert.match(found.text, /^\[1\] long\.md · Chương 2 Đạo hàm \(source_read offset \d+\)/);
  assert.equal((await tools.get('source_search')!.run({ query: 'left out' }, new AbortController().signal)).text, 'No matches.'); // not selected
  assert.match((await tools.get('source_read')!.run({ name: 'integrals.md' }, new AbortController().signal)).text, /^Tích phân/);
  assert.equal((await tools.get('source_read')!.run({ name: 'secret.md' }, new AbortController().signal)).ok, false);

  // Through a real reply: the system prompt carries the notebook, the tools are the source tools, nothing of projects.
  const conv = (await call('POST', '/conversations', { notebookId: id })).data.conversation;
  assert.equal(conv.notebook_id, id);
  seen.length = 0;
  const res = await fetch(`${base}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content: 'What is an integral?' }) });
  await res.text();
  assert.equal(res.status, 200);
  assert.match(String(seen[0].messages[0].content), /notebook "Study"[\s\S]*Tích phân/);
  assert.doesNotMatch(String(seen[0].messages[0].content), /left out/);
  assert.deepEqual(seen[0].tools?.map((t) => t.function.name).sort(), ['source_read', 'source_search']);

  const list = (await call('GET', '/conversations')).data as { id: string; notebook_id: string | null }[];
  assert.equal(list.find((c) => c.id === conv.id)?.notebook_id, id);
  file('att', 'x.md', 'x');
  const sent = await fetch(`${base}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content: 'hi', attachmentIds: ['att'] }) });
  assert.match((await sent.json()).error, /add the file as a source/);
  const p = (await call('POST', '/projects', { name: 'Q' })).data.project.id;
  assert.match((await call('PATCH', `/conversations/${conv.id}`, { projectId: p })).data.error, /stays in that notebook/);
  assert.equal((await call('POST', '/conversations', { notebookId: id, projectId: p })).status, 400);
  assert.equal((await call('POST', '/conversations', { notebookId: 'nope' })).status, 404);
  assert.match(notebookContext(((await call('POST', '/notebooks', { name: 'Empty' })).data as View).notebook.id, 1000).text, /No source is selected yet/);
});
