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
const { projects } = await import('../routes/projects.ts');
const { conversations } = await import('../routes/conversations.ts');
const { chat } = await import('../routes/chat.ts');
const { helperTools, helperTasks, wroteToolCall } = await import('./helpers.ts');
const { projectFiles } = await import('./projects.ts');

// OpenAI-compatible mock: `reply` decides each answer from the request body; every request is kept in `seen`.
type Body = { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[]; tool_choice?: string; reasoning_effort?: string };
type Chunk = { content?: string; call?: { name: string; args: unknown }; drop?: boolean; delay?: number }; // drop: the stream closes with no finish reason and no usage
let reply: (b: Body) => Chunk = () => ({ content: 'ok' });
const seen: Body[] = [];
let inflight = 0; // requests being answered right now, and the most at one time
let peak = 0;
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'small', object: 'model', capabilities: { reasoning: true, thinkingCanDisable: true } }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const b = JSON.parse(raw) as Body;
    seen.push(b);
    if (b.model === 'slow') return; // never answers: only Stop ends it
    if (b.model === 'broken') return void res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'the model is down' } }));
    const r = reply(b);
    inflight++;
    peak = Math.max(peak, inflight);
    res.on('close', () => inflight--);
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
mock.listen(0);
const mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`;

const app = express().use(express.json()).use('/projects', projects).use('/conversations', conversations).use('/', chat);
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
const provider = (id: string, location: 'local' | 'cloud') =>
  run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', id, id.toUpperCase(), 'openai', mockUrl, '', location);
provider('lm', 'local');
provider('cloud', 'cloud');
const lm = get<Parameters<typeof helperTools>[1]>('SELECT * FROM providers WHERE id = ?', 'lm')!;
const cloud = get<Parameters<typeof helperTools>[1]>('SELECT * FROM providers WHERE id = ?', 'cloud')!;
const newProject = async (name: string) => (await call('POST', '/projects', { name })).data.project.id as string;
const delegate = (projectId: string, parent = lm, userText = '') => new Map(helperTools(projectId, parent, userText).entries).get('delegate');
const go = (projectId: string, tasks: unknown, userText = '') => delegate(projectId, lm, userText)!.run({ tasks }, new AbortController().signal);

test('helpers are saved per project; bad lists and cloud helpers in a local-only project are refused', async () => {
  const id = await newProject('Config');
  const v = (await call('PATCH', `/projects/${id}`, { helpers: [{ name: 'reader', providerId: 'lm', model: 'small' }] })).data;
  assert.deepEqual(v.helpers, [{ name: 'reader', providerId: 'lm', model: 'small', when: '', instructions: '' }]);

  const h = (name: string, providerId = 'lm') => ({ name, providerId, model: 'small' });
  assert.equal((await call('PATCH', `/projects/${id}`, { helpers: [h('a'), h('a')] })).status, 400);
  assert.equal((await call('PATCH', `/projects/${id}`, { helpers: ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => h(n)) })).status, 400);
  assert.equal((await call('PATCH', `/projects/${id}`, { helpers: [h('Reader X')] })).status, 400);
  assert.match((await call('PATCH', `/projects/${id}`, { helpers: [h('x', 'gone')] })).data.error, /no longer exists/);
  assert.match((await call('PATCH', `/projects/${id}`, { localOnly: true, helpers: [h('x', 'cloud')] })).data.error, /local only/);
  assert.equal((await call('GET', `/projects/${id}`)).data.helpers.length, 1); // unchanged by the refused ones

  // A cloud helper saved earlier is kept when Local only goes on, but chats leave it out.
  await call('PATCH', `/projects/${id}`, { localOnly: false, helpers: [h('big', 'cloud')] });
  assert.ok(delegate(id));
  assert.equal((await call('PATCH', `/projects/${id}`, { localOnly: true })).status, 200);
  assert.deepEqual(helperTools(id, lm), { entries: [], prompt: '' });
});

test('delegate runs helpers side by side with read-only project tools and returns their answers', async () => {
  const id = await newProject('Thesis');
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'n', 'notes.md', 'text/plain', 17, 'The answer is 42.', Date.now());
  writeFileSync(path.join(UPLOAD_DIR, 'n'), 'The answer is 42.');
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'n' }] });
  await call('PATCH', `/projects/${id}`, { helpers: [{ name: 'reader', providerId: 'lm', model: 'small', when: 'reading long files', instructions: 'Be brief.' }] });
  assert.match(helperTools(id, lm).prompt, /- reader: model small \(on this computer\); use it for: reading long files; it already follows these instructions: "Be brief\."/);
  assert.match(helperTools(id, lm).prompt, /do not mention helpers or say which helper did which part\. Name a helper only when something went wrong/);

  seen.length = 0;
  reply = (b) => {
    const tool = b.messages.find((m) => m.role === 'tool');
    return tool ? { content: `Found: ${String(tool.content)}` } : { call: { name: 'project_read', args: { path: 'notes.md' } } };
  };
  const r = await go(id, [
    { helper: 'reader', task: 'What is the answer?' },
    { helper: 'reader', task: 'Again, please.' },
  ]);
  assert.equal(r.ok, true);
  assert.equal(r.text.match(/Found: The answer is 42\./g)?.length, 2);
  assert.equal(r.helpers?.length, 2);
  assert.equal(r.helpers?.[0].tokens, 240); // two rounds of 120

  const first = seen[0];
  assert.equal(first.model, 'small');
  assert.deepEqual(first.tools?.map((t) => t.function.name).sort(), ['project_list', 'project_read', 'project_search']);
  assert.match(String(first.messages[0].content), /Instructions for you:\nBe brief\.[\s\S]*- notes\.md/);
  assert.equal(projectFiles(id).length, 1); // nothing created

  // While it runs, the chat sees each helper's step; the last report is the finished state.
  const reports: unknown[] = [];
  await delegate(id)!.run({ tasks: [{ helper: 'reader', task: 'x' }] }, new AbortController().signal, (p) => reports.push(p.helpers));
  assert.deepEqual(
    reports.map((r) => (r as { running?: boolean; step?: string }[]).map((h) => (h.running ? h.step : 'done'))),
    [['starting'], ['read notes.md'], ['done']],
  );

  assert.match((await go(id, [{ helper: 'nobody', task: 'x' }])).text, /No helper "nobody"/);
  assert.match((await go(id, [1, 2, 3, 4].map(() => ({ helper: 'reader', task: 'x' })))).text, /1 to 3 tasks/);
});

test('a helper that keeps calling tools must answer after 8 rounds; the model alone runs at most 3 tasks a reply', async () => {
  const id = await newProject('Limits');
  await call('PATCH', `/projects/${id}`, { helpers: [{ name: 'busy', providerId: 'lm', model: 'small' }] });
  seen.length = 0;
  reply = (b) => (b.tool_choice === 'none' ? { content: 'done at last' } : { call: { name: 'project_list', args: {} } });
  const r = await go(id, [{ helper: 'busy', task: 'Look around' }]);
  assert.equal(r.text, '## Task 1 · busy\ndone at last');
  assert.equal(seen.length, 9);
  assert.equal(seen.at(-1)!.tool_choice, 'none');

  reply = () => ({ content: 'ok' });
  const d = delegate(id)!;
  const three = { tasks: [1, 2, 3].map((n) => ({ helper: 'busy', task: `x${n}` })) };
  assert.equal((await d.run(three, new AbortController().signal)).ok, true);
  assert.match((await d.run({ tasks: [{ helper: 'busy', task: 'x' }] }, new AbortController().signal)).text, /limit reached[\s\S]*\/helpers <number>/);
});

test('the model must split the work: the same text to two helpers is refused', async () => {
  const id = await newProject('Split');
  await call('PATCH', `/projects/${id}`, {
    helpers: [
      { name: 'reader', providerId: 'lm', model: 'small' },
      { name: 'writer', providerId: 'lm', model: 'small' },
    ],
  });
  const before = seen.length;
  const r = await go(id, [
    { helper: 'reader', task: 'reader summarises chapter 1 and writer makes a quiz' },
    { helper: 'writer', task: 'Reader summarises  chapter 1 and writer makes a quiz' },
  ]);
  assert.equal(r.ok, false);
  assert.match(r.text, /same text[\s\S]*only its own part/);
  assert.equal(seen.length, before); // nothing was sent
  assert.match(helperTools(id, lm).prompt, /split it: every task holds only that helper's part/);
  reply = () => ({ content: 'ok' });
  assert.equal((await go(id, [{ helper: 'reader', task: 'Summarise chapter 1' }, { helper: 'writer', task: 'Quiz on chapter 1' }])).ok, true);
});

test('a helper that writes its tool call as text did not answer', async () => {
  const names = ['project_search', 'project_read'];
  const raw = '{"name": "project_search", "parameters": {"query": "meta t\\u00f3m t\\u1eaft"}}';
  assert.equal(wroteToolCall(raw, names), true);
  assert.equal(wroteToolCall('```json\n' + raw + '\n```', names), true);
  assert.equal(wroteToolCall(`<tool_call>${raw}</tool_call>`, names), true);
  assert.equal(wroteToolCall('[' + raw + ']', names), true);
  for (const fine of ['Chapter 1 is about solar power.', '{"name": "Alex", "parameters": {}}', '{"name": "project_read"}', '{"answer": 42}', '']) assert.equal(wroteToolCall(fine, names), false, fine);

  const id = await newProject('Text call');
  await call('PATCH', `/projects/${id}`, { helpers: [{ name: 'meta', providerId: 'lm', model: 'small' }] });
  reply = () => ({ content: '{"name": "project_search", "parameters": {"query": "x"}}' });
  const r = await go(id, [{ helper: 'meta', task: 'Find x' }]);
  assert.equal(r.ok, false);
  assert.match(r.text, /## Task 1 · meta \(failed\)\nThe model wrote a tool call as plain text[\s\S]*do not wait for them or retry them/);
  assert.match(helperTools(id, lm).prompt, /- meta: model small \(on this computer\); last time its model wrote tool calls as text/); // later replies are warned
});

test('helperTasks reads who a /helper runs: names, name*n, commas, all', () => {
  const names = ['reader', 'writer'];
  assert.deepEqual(helperTasks('reader', names), ['reader']);
  assert.deepEqual(helperTasks('reader*2,writer', names), ['reader', 'reader', 'writer']);
  assert.deepEqual(helperTasks('all*2', names), ['reader', 'writer', 'reader', 'writer']);
  for (const bad of ['nobody', 'reader*0', 'reader*21', 'reader,', 'all*10,reader*2', '*2', '']) assert.equal(helperTasks(bad, names), undefined, bad);
});

test('only the user lifts the limit on helper tasks, and the work still runs a few at a time', async () => {
  const id = await newProject('Many');
  await call('PATCH', `/projects/${id}`, {
    helpers: [
      { name: 'reader', providerId: 'lm', model: 'small' },
      { name: 'writer', providerId: 'lm', model: 'small' },
    ],
  });
  assert.match(helperTools(id, lm).prompt, /at most 3 helper tasks/);
  assert.match(helperTools(id, lm, '/helpers 7').prompt, /at most 3 helper tasks/); // no request, no permission
  const ask = '/helpers 7 read it all';
  assert.match(helperTools(id, lm, ask).prompt, /allowed up to 7 helper tasks/);
  assert.match((await go(id, [1, 2, 3, 4].map(() => ({ helper: 'reader', task: 'x' })))).text, /1 to 3 tasks/);

  reply = () => ({ content: 'ok', delay: 40 });
  peak = 0;
  const seven = Array.from({ length: 7 }, (_, i) => ({ helper: i % 2 ? 'writer' : 'reader', task: `part ${i}` }));
  const d = delegate(id, lm, ask)!;
  const r = await d.run({ tasks: seven }, new AbortController().signal);
  assert.equal(r.ok, true);
  assert.equal(r.helpers?.length, 7);
  assert.ok(peak > 1 && peak <= 4, `at most 4 at once, saw ${peak}`);
  assert.match((await d.run({ tasks: [seven[0]] }, new AbortController().signal)).text, /limit reached/); // the 8th is beyond what was allowed
});

test('a helper that fails is not waited for or asked again: the model carries on by itself', async () => {
  const id = await newProject('Down');
  await call('PATCH', `/projects/${id}`, {
    helpers: [
      { name: 'down', providerId: 'lm', model: 'broken' },
      { name: 'reader', providerId: 'lm', model: 'small' },
    ],
  });
  reply = () => ({ content: 'fine' });
  const signal = new AbortController().signal;
  const d = delegate(id)!;
  const r = await d.run({ tasks: [{ helper: 'down', task: 'x' }, { helper: 'reader', task: 'y' }] }, signal);
  assert.equal(r.ok, true); // one answered
  assert.match(r.text, /## Task 1 · down \(failed\)\n/);
  assert.match(r.text, /## Task 2 · reader\nfine/);
  assert.match(r.text, /Some helpers failed: do not wait for them or retry them\. Do the missing part yourself/);

  const before = seen.length;
  const again = await d.run({ tasks: [{ helper: 'down', task: 'x' }] }, signal);
  assert.equal(again.ok, false);
  assert.match(again.text, /failed earlier in this reply[\s\S]*do not use it again/);
  assert.equal(seen.length, before); // refused at once, nothing was sent

  const alone = await delegate(id)!.run({ tasks: [{ helper: 'down', task: 'x' }] }, signal);
  assert.equal(alone.ok, false);
  assert.match(alone.text, /No helper answered: do not wait for them or retry them/);
});

test("a helper thinks as much as it was set to, or as its model's own settings say", async () => {
  const id = await newProject('Effort');
  const h = { name: 'thinker', providerId: 'lm', model: 'small' };
  reply = () => ({ content: 'ok' });
  for (const [effort, sent] of [['low', 'low'], [undefined, undefined]] as const) {
    await call('PATCH', `/projects/${id}`, { helpers: [{ ...h, effort }] });
    seen.length = 0;
    await go(id, [{ helper: 'thinker', task: 'x' }]);
    assert.equal(seen[0].reasoning_effort, sent);
  }
  assert.equal((await call('PATCH', `/projects/${id}`, { helpers: [{ ...h, effort: 'max' }] })).status, 400);
});

test('Stop ends a helper that is still waiting for its model', async () => {
  const id = await newProject('Stop');
  await call('PATCH', `/projects/${id}`, { helpers: [{ name: 'slow', providerId: 'lm', model: 'slow' }] });
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 200);
  const t0 = Date.now();
  const r = await delegate(id)!.run({ tasks: [{ helper: 'slow', task: 'x' }] }, ac.signal);
  assert.equal(r.text, '## Task 1 · slow (failed)\nStopped.');
  assert.ok(Date.now() - t0 < 3000);
});

test('handing work to a cloud helper from a local chat asks first', async () => {
  const id = await newProject('Mixed');
  await call('PATCH', `/projects/${id}`, {
    helpers: [
      { name: 'near', providerId: 'lm', model: 'small' },
      { name: 'far', providerId: 'cloud', model: 'big' },
    ],
  });
  const key = (parent: typeof lm, helpers: string[]) => delegate(id, parent)!.approvalKey({ tasks: helpers.map((helper) => ({ helper, task: 'x' })) });
  assert.equal(key(lm, ['near']), null);
  assert.equal(key(lm, ['near', 'far']), 'delegate:cloud/big');
  assert.equal(key(cloud, ['far']), null); // the chat itself already goes to the cloud

  run('DELETE FROM providers WHERE id = ?', 'cloud');
  assert.doesNotMatch(helperTools(id, lm).prompt, /far/); // a helper whose provider is gone is left out
});

// Sends a message (the reply streams as SSE, so only the status and the stored chat matter here).
const say = async (conv: string, content: string, extra: object = {}) => {
  const r = await fetch(`${base}/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content, ...extra }) });
  const text = await r.text();
  return { status: r.status, error: r.status === 200 ? '' : (JSON.parse(text).error as string), text };
};
const messages = async (conv: string) => (await call('GET', `/conversations/${conv}`)).data.messages as { role: string; content: string; steps?: { calls: { name: string; args: string; status: string }[] }[] }[];

test('/helper runs the helper the user picked, and the main model never decides it', async () => {
  const id = await newProject('Forced');
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'f', 'notes.md', 'text/plain', 17, 'The answer is 42.', Date.now());
  writeFileSync(path.join(UPLOAD_DIR, 'f'), 'The answer is 42.');
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'f' }] });
  await call('PATCH', `/projects/${id}`, { helpers: [{ name: 'reader', providerId: 'lm', model: 'small' }] });
  const conv = (await call('POST', '/conversations', { projectId: id })).data.conversation.id as string;

  seen.length = 0;
  reply = (b) => {
    const tool = b.messages.findLast((m) => m.role === 'tool');
    if (b.model === 'small') return tool ? { content: `Found: ${String(tool.content)}` } : { call: { name: 'project_read', args: { path: 'notes.md' } } };
    return { content: `Main: ${tool ? String(tool.content) : 'no helper result'}` }; // the main model would never call delegate itself
  };
  assert.equal((await say(conv, '/helper READER What is the answer?')).status, 200);
  const answer = (await messages(conv)).find((m) => m.role === 'assistant')!;
  const c = answer.steps![0].calls[0];
  assert.equal(c.name, 'delegate');
  assert.equal(c.status, 'done');
  assert.deepEqual(JSON.parse(c.args), { tasks: [{ helper: 'reader', task: 'What is the answer?' }] });
  assert.match(answer.content, /Main: ## Task 1 · reader\nFound: The answer is 42\./);
  const mainCalls = seen.filter((b) => b.model === 'main');
  assert.equal(mainCalls.length, 1); // one request, and it already carried the helper's answer
  assert.ok(mainCalls[0].messages.some((m) => m.role === 'tool'));
  assert.match(String(mainCalls[0].messages[0].content), /starting a message with "\/helper <name> <task>"/);
  assert.match(String(mainCalls[0].messages[0].content), /```ui code block/);
  assert.match(String(mainCalls[0].messages[0].content), /In this project, draw a ```ui block/);

  // What cannot run is refused with what would work, and nothing is saved.
  const before = (await messages(conv)).length;
  for (const bad of ['/helper', '/helper reader', '/helper nobody hi']) assert.match((await say(conv, bad)).error, /Use \/helper <name> <task>\. Helpers here: reader\./);
  assert.equal((await messages(conv)).length, before);
  const bare = (await call('POST', '/conversations', { projectId: await newProject('No helpers') })).data.conversation.id as string;
  assert.match((await say(bare, '/helper reader hi')).error, /no helper/);
});

test('/helper with several names: the user picks the helpers, the model writes each its own task; /helpers allows more', async () => {
  const id = await newProject('Fan out');
  await call('PATCH', `/projects/${id}`, {
    helpers: [
      { name: 'reader', providerId: 'lm', model: 'small' },
      { name: 'writer', providerId: 'lm', model: 'small' },
    ],
  });
  const conv = (await call('POST', '/conversations', { projectId: id })).data.conversation.id as string;
  const own = [
    { helper: 'reader', task: 'Read chapter 1' },
    { helper: 'reader', task: 'Read chapter 2' },
    { helper: 'writer', task: 'Draft a quiz on chapters 1 and 2' },
  ];
  reply = (b) => {
    const tool = b.messages.findLast((m) => m.role === 'tool');
    if (b.model === 'small') return { content: `seen: ${String(b.messages.at(-1)!.content)}` };
    if (!tool && /the user picked these helpers: reader ×2, writer\. Call delegate once/.test(String(b.messages[0].content))) return { call: { name: 'delegate', args: { tasks: own } } };
    return { content: `Main: ${tool ? String(tool.content) : 'no helper result'}` };
  };
  const small = () => seen.filter((b) => b.model === 'small').length;

  seen.length = 0;
  assert.equal((await say(conv, '/helper reader*2,writer reader reads chapters 1 and 2, writer makes a quiz')).status, 200);
  const first = (await messages(conv)).filter((m) => m.role === 'assistant').at(-1)!;
  assert.deepEqual(JSON.parse(first.steps![0].calls[0].args).tasks, own); // written by the model, not the user's sentence copied
  assert.equal(small(), 3);
  assert.match(first.content, /seen: Read chapter 2[\s\S]*seen: Draft a quiz/);
  assert.equal(helperTools(id, lm, '/helper reader,writer x').forced, undefined);
  assert.deepEqual(helperTools(id, lm, '/helper reader x').forced, [{ helper: 'reader', task: 'x' }]);

  // Only the picked helpers, each as many times as it was named.
  const d = delegate(id, lm, '/helper reader,writer a summary and a quiz')!;
  const sig = new AbortController().signal;
  reply = () => ({ content: 'ok' });
  assert.match((await d.run({ tasks: [{ helper: 'reader', task: 'a' }, { helper: 'reader', task: 'b' }] }, sig)).text, /picked reader, writer for this message, so "reader" gets no more tasks/);
  assert.equal((await d.run({ tasks: [{ helper: 'reader', task: 'a' }] }, sig)).ok, true);
  assert.match((await d.run({ tasks: [{ helper: 'reader', task: 'c' }] }, sig)).text, /"reader" gets no task/);
  assert.equal((await d.run({ tasks: [{ helper: 'writer', task: 'd' }] }, sig)).ok, true);

  seen.length = 0;
  assert.equal((await say(conv, '/helpers 5 compare the files')).status, 200);
  const main = seen.find((b) => b.model === 'main')!;
  assert.match(String(main.messages[0].content), /allowed up to 5 helper tasks/);
  assert.equal(small(), 0); // permission only: the model decides what to hand over

  const before = (await messages(conv)).length;
  for (const bad of ['/helper reader*0 x', '/helper reader*21 x', '/helper reader,nobody x']) assert.match((await say(conv, bad)).error, /Use \/helper <name> <task>/);
  for (const bad of ['/helpers', '/helpers 0 x', '/helpers 21 x', '/helpers 5']) assert.match((await say(conv, bad)).error, /Use \/helpers <1 to 20> <request>/);
  assert.equal((await messages(conv)).length, before);
});

test('outside a project /helper is plain text and the model is told nothing about helpers', async () => {
  const conv = (await call('POST', '/conversations')).data.conversation.id as string;
  seen.length = 0;
  reply = () => ({ content: 'Sorry, I do not know that command.' });
  assert.equal((await say(conv, '/helper reader read my notes')).status, 200);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].tools?.map((t) => t.function.name), ['create_file']); // no delegate
  const [system, ...rest] = seen[0].messages;
  assert.equal(system.role, 'system');
  assert.match(String(system.content), /```ui code block/); // interactive answers are offered in every chat
  assert.doesNotMatch(String(system.content), /In this (notebook|project)/); // the nudges are for notebook and project chats
  assert.doesNotMatch(String(system.content), /helper/);
  assert.deepEqual(rest, [{ role: 'user', content: '/helper reader read my notes' }]);

  // Settings → Personalization → Interactive answers off: the format is not sent (nor anything else here)
  seen.length = 0;
  assert.equal((await say(conv, 'hi', { ui: false })).status, 200);
  assert.ok(seen[0].messages.every((m) => m.role !== 'system'));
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
