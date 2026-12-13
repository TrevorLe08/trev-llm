import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// The chat routes as the page calls them: regenerate, edit, compact, following a reply (/stream), Stop, a viewer leaving.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { all, db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { activeJob } = await import('../../src/core/jobs.ts');

// OpenAI-compatible mock: answers `answer`, its first piece at once; with `hold()` the rest waits for `release()`.
type Body = { messages: { role: string; content: unknown }[] };
let answer = (_b: Body) => ['Hel', 'lo'];
let gate: Promise<void> | null = null;
let release = () => {};
const hold = () => (gate = new Promise<void>((r) => (release = () => ((gate = null), r()))));
const seen: Body[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'small', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', async () => {
    const b = JSON.parse(raw) as Body;
    seen.push(b);
    const [first, ...rest] = answer(b);
    const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'small', ...c })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: first } }] }));
    await gate;
    if (res.destroyed) return; // Stop: the app hung up
    for (const p of rest) res.write(chunk({ choices: [{ index: 0, delta: { content: p } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.write(chunk({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');

const app = express().use(express.json()).use('/conversations', conversations).use('/', chat);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  release();
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const post = async (url: string, body: object = {}, signal?: AbortSignal) => {
  const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  return { status: r.status, text: await r.text() };
};
const model = { providerId: 'lm', model: 'small' };
const newChat = async () => JSON.parse((await post('/conversations')).text).conversation.id as string;
type Row = { id: string; parent_id: string | null; role: string; content: string };
const rows = (conv: string) => all<Row>('SELECT id, parent_id, role, content FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid', conv);
const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 250 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(ok(), what);
};

test('regenerate: a new answer beside the first, under the same question; the first stays', async () => {
  const conv = await newChat();
  answer = () => ['First ', 'answer'];
  assert.equal((await post(`/conversations/${conv}/messages`, { ...model, content: 'Q' })).status, 200);
  const [q, a1] = rows(conv);
  answer = () => ['Second ', 'answer'];
  assert.equal((await post(`/messages/${a1.id}/regenerate`, model)).status, 200);
  const answers = rows(conv).filter((m) => m.role === 'assistant');
  assert.deepEqual(answers.map((m) => [m.parent_id, m.content]), [[q.id, 'First answer'], [q.id, 'Second answer']]);
  // on the question itself (a reply that failed): answered again under it
  assert.equal((await post(`/messages/${q.id}/regenerate`, model)).status, 200);
  assert.equal(rows(conv).filter((m) => m.role === 'assistant' && m.parent_id === q.id).length, 3);
});

test('edit: the changed question is a new branch from the same place and gets its answer; an answer cannot be edited', async () => {
  const conv = await newChat();
  answer = () => ['A', '1'];
  await post(`/conversations/${conv}/messages`, { ...model, content: 'one' });
  answer = () => ['A', '2'];
  await post(`/conversations/${conv}/messages`, { ...model, content: 'two' });
  const [, a1, q2, a2] = rows(conv);
  answer = () => ['A', '2b'];
  assert.equal((await post(`/messages/${q2.id}/edit`, { ...model, content: 'two, said better' })).status, 200);
  const all2 = rows(conv);
  const edited = all2.find((m) => m.content === 'two, said better')!;
  assert.equal(edited.parent_id, a1.id); // beside the old question, not after it
  assert.ok(all2.some((m) => m.id === q2.id) && all2.some((m) => m.id === a2.id)); // the old branch is kept
  assert.equal(all2.find((m) => m.parent_id === edited.id)?.content, 'A2b');
  // the model saw the conversation of the new branch only
  assert.ok(!seen.at(-1)!.messages.some((m) => m.content === 'two'));
  const refused = await post(`/messages/${a2.id}/edit`, { ...model, content: 'x' });
  assert.equal(refused.status, 400);
  assert.match(refused.text, /Only your own messages/);
});

test('compact: refused with nothing to compact; otherwise a summary the next reply is sent instead of the turns before it', async () => {
  const empty = await newChat();
  const nothing = await post(`/conversations/${empty}/compact`, model);
  assert.equal(nothing.status, 400);
  assert.match(nothing.text, /Nothing new to compact/);

  const conv = await newChat();
  answer = () => ['Paris', '.'];
  await post(`/conversations/${conv}/messages`, { ...model, content: 'The capital of France, secret word BANANA?' });
  answer = () => ['They asked about ', 'France.'];
  assert.equal((await post(`/conversations/${conv}/compact`, model)).status, 200);
  assert.equal(rows(conv).filter((m) => m.role === 'summary').at(-1)?.content, 'They asked about France.');
  answer = () => ['O', 'k'];
  seen.length = 0;
  await post(`/conversations/${conv}/messages`, { ...model, content: 'And Spain?' });
  const sent = JSON.stringify(seen[0].messages);
  assert.match(sent, /They asked about France\./);
  assert.doesNotMatch(sent, /BANANA/); // the turns it replaced are not sent
});

test('/stream replays what a reply has sent so far, then follows it to the end; a finished reply is 404', async () => {
  const conv = await newChat();
  answer = () => ['Hel', 'lo'];
  hold();
  const first = post(`/conversations/${conv}/messages`, { ...model, content: 'hi' });
  await until(() => !!activeJob(conv)?.events.some((e) => e.includes('event: delta')), 'the first piece should be out');
  const id = activeJob(conv)!.id;
  const following = fetch(`${base}/messages/${id}/stream`).then((r) => r.text());
  await new Promise((r) => setTimeout(r, 50)); // connected, and given what was sent before it came
  release();
  const text = await following;
  assert.match(text, /event: start[\s\S]*event: delta\ndata: \{"content":"Hel"[\s\S]*"content":"lo"[\s\S]*event: done/);
  await first;
  const gone = await fetch(`${base}/messages/${id}/stream`);
  assert.equal(gone.status, 404);
});

test('Stop in the middle of a reply keeps what it wrote, and the chat is free again', async () => {
  const conv = await newChat();
  answer = () => ['Half ', 'and the rest'];
  hold();
  const sending = post(`/conversations/${conv}/messages`, { ...model, content: 'go' });
  await until(() => !!activeJob(conv)?.events.some((e) => e.includes('event: delta')), 'the first piece should be out');
  assert.equal((await post(`/messages/${activeJob(conv)!.id}/stop`)).status, 200);
  await sending;
  release();
  assert.equal(activeJob(conv), undefined);
  assert.equal(rows(conv).find((m) => m.role === 'assistant')?.content, 'Half ');
  answer = () => ['Next', '.'];
  assert.equal((await post(`/conversations/${conv}/messages`, { ...model, content: 'again' })).status, 200);
});

test('a viewer that goes away (the page closed) does not stop the reply; it is saved whole', async () => {
  const conv = await newChat();
  answer = () => ['All ', 'of it'];
  hold();
  const page = new AbortController();
  const sending = post(`/conversations/${conv}/messages`, { ...model, content: 'go' }, page.signal).catch((e: Error) => e);
  await until(() => !!activeJob(conv)?.events.some((e) => e.includes('event: delta')), 'the first piece should be out');
  page.abort();
  assert.ok((await sending) instanceof Error);
  await until(() => activeJob(conv)!.viewers.size === 0, 'the viewer should be dropped');
  release();
  await until(() => !activeJob(conv), 'the reply should end on its own');
  assert.equal(rows(conv).find((m) => m.role === 'assistant')?.content, 'All of it');
});

test('search finds a chat by its title or a message in any case, accents included; % and _ are plain letters', async () => {
  const a = await newChat();
  const b = await newChat();
  run("UPDATE conversations SET title = 'Ảnh ĐẸP' WHERE id = ?", a);
  run("UPDATE conversations SET title = '100% done' WHERE id = ?", b);
  run("INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES ('sm1', ?, 'user', 'Học Tiếng Việt', 0)", b);
  const find = async (q: string) => ((await (await fetch(`${base}/conversations?q=${encodeURIComponent(q)}`)).json()) as { id: string }[]).map((c) => c.id);
  assert.deepEqual(await find('ảnh đẹp'), [a]);
  assert.deepEqual(await find('tiếng việt'), [b]);
  assert.deepEqual(await find('100%'), [b]);
  assert.ok(!(await find('1_0')).includes(b)); // _ is not "any letter"
});

test('every chat is told it runs in Trev LLM; its Help is a tool only when the message names Trev LLM', async () => {
  const conv = await newChat();
  answer = () => ['Ok'];
  const tools = (b: Body) => ((b as Body & { tools?: { function: { name: string } }[] }).tools ?? []).map((t) => t.function.name);
  seen.length = 0;
  await post(`/conversations/${conv}/messages`, { ...model, content: 'What is 2 + 2?' });
  const sys = String(seen.at(-1)!.messages.find((m) => m.role === 'system')?.content);
  assert.match(sys, /^You run inside Trev LLM, .*Notebooks .*Agent .*This is a plain chat\./s);
  assert.ok(tools(seen.at(-1)!).length > 0, 'this chat has tools');
  assert.ok(!tools(seen.at(-1)!).includes('app_help'));
  // while coding, "this app" and its settings or help are the user's own app: no Help of Trev LLM
  await post(`/conversations/${conv}/messages`, { ...model, content: 'The settings page of this app crashes, help me fix the app' });
  assert.ok(!tools(seen.at(-1)!).includes('app_help'));
  await post(`/conversations/${conv}/messages`, { ...model, content: 'Làm podcast trong Trev LLM thế nào?' });
  assert.ok(tools(seen.at(-1)!).includes('app_help'));
});

test('mid-chat provider switching: allows cloud<->cloud and local<->local, rejects cross-class, strips foreign extras', async () => {
  const mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`;
  run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm2', 'LM2', 'openai', mockUrl, '', 'local');
  run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'cloud1', 'Cloud 1', 'openai', mockUrl, 'k1', 'cloud');
  run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'cloud2', 'Cloud 2', 'openai', mockUrl, 'k2', 'cloud');

  answer = () => ['Ok'];
  const cloudConv = await newChat();
  assert.equal((await post(`/conversations/${cloudConv}/messages`, { providerId: 'cloud1', model: 'small', content: 'start cloud' })).status, 200);
  // Seed a historical tool-using assistant reply on cloud1 containing extra_content & reasoning
  const leaf = all<Row>('SELECT id, parent_id, role, content FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid', cloudConv).at(-1)!;
  run(
    'UPDATE messages SET reasoning = ?, stats_json = ?, steps_json = ? WHERE id = ?',
    'internal thought',
    JSON.stringify({ providerId: 'cloud1' }),
    JSON.stringify([{ content: '', reasoning: 'internal thought', calls: [{ id: 'tc1', name: 'ws_list', args: '{}', status: 'done', result: 'ok', extra: { google: { thought_signature: 'sig' } } }] }]),
    leaf.id,
  );

  seen.length = 0;
  // Switch cloud1 -> cloud2: succeeds and strips foreign extra_content/reasoning_content
  const switchedCloud = await post(`/conversations/${cloudConv}/messages`, { providerId: 'cloud2', model: 'small', content: 'continue on cloud2' });
  assert.equal(switchedCloud.status, 200);
  const sentStr = JSON.stringify(seen.at(-1)!.messages);
  assert.doesNotMatch(sentStr, /thought_signature|extra_content|internal thought/);

  // Reject cloud -> local in the same chat
  const blockedLocal = await post(`/conversations/${cloudConv}/messages`, { providerId: 'lm', model: 'small', content: 'try local' });
  assert.equal(blockedLocal.status, 400);
  assert.match(blockedLocal.text, /cannot switch to a local provider/i);

  // Local -> local succeeds, local -> cloud fails
  const localConv = await newChat();
  assert.equal((await post(`/conversations/${localConv}/messages`, { providerId: 'lm', model: 'small', content: 'start local' })).status, 200);
  assert.equal((await post(`/conversations/${localConv}/messages`, { providerId: 'lm2', model: 'small', content: 'switch local' })).status, 200);
  const blockedCloud = await post(`/conversations/${localConv}/messages`, { providerId: 'cloud1', model: 'small', content: 'try cloud' });
  assert.equal(blockedCloud.status, 400);
  assert.match(blockedCloud.text, /cannot switch to a cloud provider/i);
});
