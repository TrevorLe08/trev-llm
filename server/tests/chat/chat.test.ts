import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');

// OpenAI-compatible mock: `reply` decides each answer from the request body; every request is kept in `seen`.
type Body = { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[]; tool_choice?: string; reasoning_effort?: string };
type Chunk = { content?: string; call?: { name: string; args: unknown }; drop?: boolean; delay?: number; refuse?: string }; // drop: the stream closes with no finish reason and no usage; refuse: a 400 with this message
let reply: (b: Body) => Chunk = () => ({ content: 'ok' });
const seen: Body[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'small', object: 'model', capabilities: { reasoning: true, thinkingCanDisable: true } }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const b = JSON.parse(raw) as Body;
    seen.push(b);
    const r = reply(b);
    if (r.refuse) return void res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: r.refuse, type: 'invalid_request_error' } }));
    const delta = r.call
      ? { role: 'assistant', tool_calls: [{ index: 0, id: `c${seen.length}`, type: 'function', function: { name: r.call.name, arguments: JSON.stringify(r.call.args) } }] }
      : { role: 'assistant', content: r.content };
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: b.model, ...(c as object) })}\n\n`;
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(chunk({ choices: [{ index: 0, delta }] }));
      if (r.drop) return void res.end();
      res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: r.call ? 'tool_calls' : 'stop' }] }));
      res.write(chunk({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
      res.end('data: [DONE]\n\n');
    }, r.delay ?? 0);
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
const mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`;

const app = express().use(express.json()).use('/projects', projects).use('/conversations', conversations).use('/', chat);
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
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', mockUrl, '', 'local');

// Sends a message (the reply streams as SSE, so only the status and the stored chat matter here).
const say = async (conv: string, content: string, extra: object = {}) => {
  const r = await fetch(`${base}/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content, ...extra }) });
  const text = await r.text();
  return { status: r.status, error: r.status === 200 ? '' : (JSON.parse(text).error as string), text };
};

test('every chat is taught the interactive format; a project chat is also nudged to use it', async () => {
  const conv = (await call('POST', '/conversations')).data.conversation.id as string;
  seen.length = 0;
  assert.equal((await say(conv, 'hi')).status, 200);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].tools?.map((t) => t.function.name), ['create_file', 'ui_format', 'tool_schema']); // the provider is local: ui shapes come from ui_format
  assert.match(String(seen[0].messages[0].content), /call ui_format once with the types/);
  assert.doesNotMatch(String(seen[0].messages[0].content), /- calculator: \{/);
  const [system, ...rest] = seen[0].messages;
  assert.equal(system.role, 'system');
  assert.match(String(system.content), /```ui code block/); // interactive answers are offered in every chat
  assert.doesNotMatch(String(system.content), /In this (notebook|project)/); // the nudges are for notebook and project chats
  assert.deepEqual(rest, [{ role: 'user', content: 'hi' }]);

  const project = (await call('POST', '/projects', { name: 'Docs' })).data.project.id as string;
  const inProject = (await call('POST', '/conversations', { projectId: project })).data.conversation.id as string;
  seen.length = 0;
  assert.equal((await say(inProject, 'hi')).status, 200);
  assert.match(String(seen[0].messages[0].content), /In this project, draw a ```ui block/);

  // Settings → Personalization → Interactive answers off: the format is not sent; only the rule that goes with the tools is
  seen.length = 0;
  assert.equal((await say(conv, 'hi', { ui: false })).status, 200);
  assert.match(String(seen[0].messages[0].content), /^You run inside Trev LLM, [^\n]*This is a plain chat\. [^\n]*\n\nWhen a tool can do what the user asks, call it with a real tool call[^\n]*\n\nToday is \w+,? \d{1,2} \w+ \d{4}\.$/);
});

test('Stop pressed before the model is asked: nothing is sent and the call ends at once', async () => {
  const { streamRound } = await import('../../src/chat/stream.ts');
  const { getProvider } = await import('../../src/models/providers.ts');
  seen.length = 0;
  reply = () => ({ content: 'a long answer', delay: 2000 });
  const t = Date.now();
  await assert.rejects(streamRound(getProvider('lm'), { model: 'main', messages: [{ role: 'user', content: 'hi' }], stream: true }, AbortSignal.abort(), () => {}, () => {}, { kind: 'chat' }));
  assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`); // was: the whole answer, written unseen
  assert.equal(seen.length, 0);
});

test('an effort level the provider refuses is asked again one level lower, down to none', async () => {
  const { streamRound } = await import('../../src/chat/stream.ts');
  const { getProvider } = await import('../../src/models/providers.ts');
  const ask = (reasoning_effort: string) =>
    streamRound(getProvider('lm'), { model: 'main', messages: [{ role: 'user', content: 'hi' }], stream: true, reasoning_effort } as never, new AbortController().signal, () => {}, () => {}, { kind: 'chat' });
  const refuse = (ok: (e?: string) => boolean) => (b: Body): Chunk => (ok(b.reasoning_effort) ? { content: 'ok' } : { refuse: `Unsupported value: 'reasoning_effort' does not support '${b.reasoning_effort}' with this model.` });

  seen.length = 0;
  reply = refuse((e) => e !== 'max' && e !== 'xhigh');
  assert.equal((await ask('max')).finish, 'stop');
  assert.deepEqual(seen.map((b) => b.reasoning_effort), ['max', 'xhigh', 'high']);
  seen.length = 0; // kept: the next request starts at the level it took
  assert.equal((await ask('max')).finish, 'stop');
  assert.deepEqual(seen.map((b) => b.reasoning_effort), ['high']);
  seen.length = 0; // a lower level than that is sent as it is
  assert.equal((await ask('low')).finish, 'stop');
  assert.deepEqual(seen.map((b) => b.reasoning_effort), ['low']);

  seen.length = 0;
  reply = refuse((e) => e === undefined); // takes no effort at all: off
  assert.equal((await ask('high')).finish, 'stop');
  assert.deepEqual(seen.map((b) => b.reasoning_effort), ['high', 'medium', 'low', undefined]);
  seen.length = 0; // it took none: none is sent from now on
  assert.equal((await ask('max')).finish, 'stop');
  assert.deepEqual(seen.map((b) => b.reasoning_effort), [undefined]);

  seen.length = 0;
  reply = () => ({ refuse: 'Invalid model name' }); // another fault: not asked again
  await assert.rejects(ask('high'), /Invalid model name/);
  assert.equal(seen.length, 1);
  reply = () => ({ content: 'ok' });
});

test('a stream the upstream closes early is carried on, up to twice, as one answer', async () => {
  const conv = (await call('POST', '/conversations')).data.conversation.id as string;
  seen.length = 0;
  reply = (b) => (b.messages.at(-1)?.role === 'user' && /cut off/.test(String(b.messages.at(-1)!.content)) ? { content: 'ld!' } : { content: 'Hello wor', drop: true });
  const sent = await say(conv, 'Say hello');
  assert.equal(sent.status, 200);
  assert.match(sent.text, /carry on \(1\/2\)/); // the wait is labelled as that, not as a fresh "Waiting for…"
  assert.equal(sent.text.match(/Waiting for/g)?.length, 1);
  const answer = (await call('GET', `/conversations/${conv}`)).data.messages.find((m: { role: string }) => m.role === 'assistant');
  assert.equal(answer.content, 'Hello world!');
  assert.equal(answer.stats.finishReason, 'stop');
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[1].messages.slice(-2).map((m) => m.role), ['assistant', 'user']); // what it wrote so far, then "carry on"
  assert.equal(seen[1].messages.at(-2)!.content, 'Hello wor');

  // Still dropping after two tries: what was written stays, flagged as cut off.
  const again = (await call('POST', '/conversations')).data.conversation.id as string;
  seen.length = 0;
  reply = () => ({ content: 'ab', drop: true });
  await say(again, 'Say hello');
  const cutMsg = (await call('GET', `/conversations/${again}`)).data.messages.find((m: { role: string }) => m.role === 'assistant');
  assert.equal(seen.length, 3); // the first try and two resumes
  assert.equal(cutMsg.content, 'ababab');
  assert.equal(cutMsg.stats.finishReason, 'dropped');
  assert.equal(seen[2].messages.filter((m) => m.role === 'assistant').length, 1); // the second resume replaced the first, it did not stack
});

test('a file made with create_file in an ordinary chat is kept with the reply and deleted with the chat', async () => {
  const conv = (await call('POST', '/conversations')).data.conversation.id as string;
  reply = (b) => (b.messages.at(-1)?.role === 'tool' ? { content: 'Here it is.' } : { call: { name: 'create_file', args: { name: 'plan.xlsx', content: '## Plan\n\n| Task | Days |\n|---|---|\n| Draft | 3 |' } } });
  assert.equal((await say(conv, 'Make me a plan as a spreadsheet')).status, 200);
  const answer = (await call('GET', `/conversations/${conv}`)).data.messages.find((m: { role: string }) => m.role === 'assistant');
  assert.equal(answer.content, 'Here it is.');
  assert.equal(answer.attachments.length, 1);
  const [file] = answer.attachments as { id: string; name: string; mime: string }[];
  assert.equal(file.name, 'plan.xlsx');
  assert.match(file.mime, /spreadsheetml/);
  assert.ok(get('SELECT 1 FROM attachments WHERE id = ?', file.id));

  assert.equal((await call('DELETE', `/conversations/${conv}`)).status, 200);
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', file.id), undefined);
  assert.equal(existsSync(path.join(UPLOAD_DIR, file.id)), false);
});
