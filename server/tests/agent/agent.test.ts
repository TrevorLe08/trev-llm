import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import type { SelfCheck } from '../../src/agent/tools.ts';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.AGENT_RETRY_MS = '10'; // a retried request does not wait seconds here
const { db, run } = await import('../../src/core/db.ts');
const { endJob, startJob } = await import('../../src/core/jobs.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { conversations, messages } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { agentOptions, agentParts, agentTools, ultraOptions, dropOldResults, agentBudget, todoNudge, TODO_NUDGE, editText, inDir, pruneOldImages, psAnd, syntaxNote, isCheck, isProjectCheck, projectChecks, RUN_ENV } = await import('../../src/agent/tools.ts');
const { browserTools } = await import('../../src/agent/browser.ts');
const { webTools } = await import('../../src/agent/web.ts');
const { canonicalCall, normalizeToolResult } = await import('../../src/agent/repair.ts');
const { MIDRUN, OLD_RESULT, OLD_THOUGHT, toApiMessages } = await import('../../src/chat/history.ts');
const { appAgentTools } = await import('../../src/agent/app.ts');
const { notebookAgentTools } = await import('../../src/agent/notebooks.ts');

const work = mkdtempSync(path.join(tmpdir(), 'webgenai-agent-'));
mkdirSync(path.join(work, 'src'));
writeFileSync(path.join(work, 'src', 'main.cpp'), 'int main() {\r\n  return 1;\r\n}\r\n');

// OpenAI-compatible mock answering with a tool call or text, chosen from the request; every request is kept in `seen`.
type Body = { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[]; tool_choice?: string };
type Call = { name: string; args: unknown };
// `calls`: several tool calls in one reply; `status`: the request fails with it instead
// `thinking`: reasoning_content sent before the answer, as DeepSeek does
let reply: (b: Body) => { content?: string; call?: Call; calls?: Call[]; status?: number; usage?: { prompt_tokens: number; completion_tokens: number }; sameId?: string; thinking?: string } = () => ({ content: 'ok' });
const seen: Body[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'small', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const b = JSON.parse(raw) as Body;
    seen.push(b);
    const r = reply(b);
    if (r.status) return void res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'overloaded' } }));
    const calls = r.calls ?? (r.call ? [r.call] : []);
    const delta = calls.length
      ? { role: 'assistant', tool_calls: calls.map((c, i) => ({ index: i, id: r.sameId ?? `c${seen.length}${i ? `_${i}` : ''}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
      : { role: 'assistant', content: r.content };
    const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', ...c })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (r.thinking) res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: r.thinking } }] }));
    res.write(chunk({ choices: [{ index: 0, delta }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }));
    if (r.usage) res.write(chunk({ choices: [], usage: r.usage }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');

const app = express().use(express.json()).use('/conversations', conversations).use('/messages', messages).use('/', chat);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.closeAllConnections();
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true, maxRetries: 10 }); // Windows: a run's child process can still hold it for a moment
});
const post = async (url: string, body: unknown) => {
  const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
};

test('a path is kept inside the working folder', () => {
  assert.equal(inDir(work, 'src/new/a.txt', true), path.join(work, 'src', 'new', 'a.txt'));
  assert.throws(() => inDir(work, '../x.txt'), /outside the working folder/);
  assert.throws(() => inDir(work, path.join(tmpdir(), 'x.txt')), /outside the working folder/);
  assert.throws(() => inDir(work, '.git/config', true), /\.git/);
  // .git as Windows finds it too: another case, trailing dots, its short name
  for (const p of ['.GIT/config', '.Git/hooks/pre-commit', '.git./config', 'GIT~1/config']) assert.throws(() => inDir(work, p, true), /\.git/, p);
  assert.equal(inDir(work, '.gitignore', true), path.join(work, '.gitignore'));
});

test('a link out of the folder is refused, also one to a file that does not exist yet, and ws_search skips it', async (t) => {
  const outside = mkdtempSync(path.join(tmpdir(), 'webgenai-outside-'));
  writeFileSync(path.join(outside, 'secret.txt'), 'needle outside');
  // folder links: on Windows a junction, which needs no Developer Mode
  try {
    symlinkSync(outside, path.join(work, 'linked'), 'junction');
    symlinkSync(path.join(outside, 'not-yet'), path.join(work, 'dangling'), 'junction');
  } catch {
    rmSync(outside, { recursive: true, force: true });
    return t.skip('this computer does not let a program make links');
  }
  try {
    assert.throws(() => inDir(work, 'linked/secret.txt'), /outside the working folder/);
    assert.throws(() => inDir(work, 'dangling/new.txt', true), /link to something that does not exist/);
    const search = agentTools(work).find(([n]) => n === 'ws_search')![1];
    const r = await search.run({ query: 'needle outside' }, new AbortController().signal);
    assert.ok(!r.text.includes('needle outside'), r.text);
  } finally {
    rmSync(path.join(work, 'linked'), { force: true, recursive: false });
    rmSync(path.join(work, 'dangling'), { force: true, recursive: false });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('ws_edit refuses a file that is not UTF-8 instead of damaging its letters', async () => {
  const latin1 = Buffer.from('caf\xe9 = 1\n', 'latin1');
  writeFileSync(path.join(work, 'old.txt'), latin1);
  const edit = agentTools(work, 'all').find(([n]) => n === 'ws_edit')![1];
  const r = await edit.run({ path: 'old.txt', old_str: '= 1', new_str: '= 2' }, new AbortController().signal);
  assert.equal(r.ok, false);
  assert.match(r.text, /not UTF-8/);
  assert.deepEqual(readFileSync(path.join(work, 'old.txt')), latin1);
  rmSync(path.join(work, 'old.txt'));
});

test('an edit replaces the one place old_str is, keeps CRLF, and says why when it cannot', () => {
  let saved = '';
  const text = 'a\r\nb\r\nc\r\nb\r\n';
  assert.match(
    editText(text, 'a\nb', 'x\ny', (t) => (saved = t)),
    /^line 1\n- a\n- b\n\+ x\n\+ y\nCheck that no line/,
  ); // the model sees what it removed
  assert.equal(saved, 'x\r\ny\r\nc\r\nb\r\n');
  assert.throws(() => editText(text, 'b', 'z', () => {}), /appears 2 times \(lines 2, 4\)/);
  assert.throws(() => editText(text, 'zz', 'z', () => {}), /not found/);
  // Gemma 4 E4B copied "3: " + "  return" as three spaces: matched anyway, and the new line indented as the file is
  const code = 'int main() {\n  int a = 2;\n  return a;\n}\n';
  assert.match(
    editText(code, '   return a;', '   printf("%d", a);\n   return 0;', (t) => (saved = t)),
    /^line 3 \(matched ignoring indentation\)\n- {3}return a;\n\+ {3}printf/,
  );
  assert.equal(saved, 'int main() {\n  int a = 2;\n  printf("%d", a);\n  return 0;\n}\n');
  assert.throws(() => editText('  x;\n  x;\n', '   x;', 'y;', () => {}), /not found/); // two loose matches: no guess
  // replace_all: every place, CRLF kept
  assert.match(editText(text, 'b', 'z', (t) => (saved = t), true), /^2 places \(lines 2, 4\)\n- b\n\+ z/);
  assert.equal(saved, 'a\r\nz\r\nc\r\nz\r\n');
});

test('an edit whose new text is in the file already says so; ws_search and ws_list take a file; plan first asks with keys never kept', async () => {
  // a whole-file ws_write already put the new lines in, and the model edits the old ones again
  assert.throws(() => editText('a\n  if (x) y();\nb\n', '  if (z) w();', '  if (x) y();', () => {}), /new_str is already in the file at line 2: this change looks done already/);
  const none = new AbortController().signal;
  const tools = new Map(agentTools(work, 'all'));
  assert.equal((await tools.get('ws_search')!.run({ query: 'return', path: 'src/main.cpp' }, none)).text, 'src/main.cpp:2: return 1;');
  assert.equal((await tools.get('ws_list')!.run({ path: 'src/main.cpp' }, none)).text, 'src/main.cpp');
  // before a plan is OK'd: asked even in "all" mode, and Always is not kept
  const held = new Map(agentTools(work, 'all', true));
  const writeKey = held.get('ws_edit')!.approvalKey({ path: 'src/main.cpp' })!;
  assert.equal(writeKey, `plan-first:agent:${work}:write`);
  assert.equal(held.get('run_command')!.approvalKey({ command: 'node --check a.js' }), `plan-first:agent:${work}:run:node --check`);
  const { allowAlways, isAlwaysAllowed } = await import('../../src/tools/index.ts');
  allowAlways(writeKey);
  assert.equal(isAlwaysAllowed(writeKey), false);
});

test('ws_list takes a pattern, ws_search a regex and a glob, ws_write keeps a file the run has not read, run_command a time limit', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-tools-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'src'));
  writeFileSync(path.join(dir, 'src', 'a.ts'), 'class UserService {}\nconst x = 1;\n');
  writeFileSync(path.join(dir, 'src', 'b.md'), 'class NoteService\n');
  const tools = Object.fromEntries(agentTools(dir));
  const go = async (name: string, a: Record<string, unknown>) => (await tools[name].run(a, new AbortController().signal)).text;
  assert.equal(await go('ws_list', { pattern: '*.ts' }), 'src/a.ts'); // a bare *.ts is any .ts file
  assert.equal(await go('ws_list', { pattern: 'src/**/*.md' }), 'src/b.md');
  assert.equal(await go('ws_list', { pattern: '*.py' }), 'No file matches *.py.');
  assert.equal(await go('ws_search', { query: 'class \\w+Service', regex: true, glob: '*.ts' }), 'src/a.ts:1: class UserService {}');
  assert.equal(await go('ws_search', { query: 'class \\w+Service' }), 'No matches.'); // plain text unless regex is set
  // a regex that backtracks without end is stopped, with why, instead of hanging the server
  writeFileSync(path.join(dir, 'src', 'slow.txt'), `${'a'.repeat(40)}!\n`);
  const started = Date.now();
  await assert.rejects(tools.ws_search.run({ query: '(a+)+$', regex: true, glob: '*.txt' }, new AbortController().signal), /took over 3 s: nested repeats/);
  assert.ok(Date.now() - started < 6000);
  assert.equal(await go('ws_search', { query: 'a+!$', regex: true, glob: '*.txt' }), `src/slow.txt:1: ${'a'.repeat(40)}!`);
  // a long file in parts: append adds to the end, the parts joined on a line break; an unread file is still refused
  assert.equal(await go('ws_write', { path: 'src/long.md', content: '# A\nline 1', append: true }), 'Created src/long.md: 2 lines, 2 in all.');
  assert.equal(await go('ws_write', { path: 'src/long.md', content: 'line 2\nline 3\n', append: true }), 'Added to src/long.md: 3 lines, 5 in all.');
  assert.equal(readFileSync(path.join(dir, 'src', 'long.md'), 'utf8'), '# A\nline 1\nline 2\nline 3\n');
  assert.match(await go('ws_write', { path: 'src/b.md', content: 'more', append: true }), /already exists and you have not read it/);
  // an existing file is replaced whole only once the run has read it, and the refusal shows no approval card
  assert.equal(tools.ws_write.approvalKey({ path: 'src/a.ts' }), null);
  assert.match(await go('ws_write', { path: 'src/a.ts', content: 'x' }), /already exists and you have not read it/);
  assert.match(readFileSync(path.join(dir, 'src', 'a.ts'), 'utf8'), /^class UserService/);
  await go('ws_read', { path: 'src/a.ts' });
  assert.equal(tools.ws_write.approvalKey({ path: 'src/a.ts' }), `agent:${dir}:write`);
  assert.match(await go('ws_write', { path: 'src/a.ts', content: 'x' }), /^Replaced src\/a\.ts/);
  assert.match(await go('run_command', { command: 'node -e "setTimeout(() => {}, 20000)"', timeout_s: 1 }), /^exit code: timeout sau 1s/);
});

test('reads in one reply all run, a provider failure that passes is retried, and a call going in circles is told so', async () => {
  const conv = await newRun({ agent: { approval: 'all' } });
  const results = (b: Body) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  const list = { name: 'ws_list', args: { path: 'src' } };
  let failed = false;
  seen.length = 0;
  reply = (b) => {
    const n = results(b).length;
    if (n === 0) return { calls: [{ name: 'ws_read', args: { path: 'src/main.cpp' } }, list] };
    if (n === 2 && !failed) {
      failed = true;
      return { status: 503 };
    }
    return n < 5 ? { call: list } : { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await ask(conv.id);
  assert.equal(seen.length, 6); // the 503 was sent again, and the run went on
  assert.ok(!seen[0].tools!.some((t) => t.function.name === 'sub_agent')); // not asked for subagents: no sub_agent
  const got = results(seen.at(-1)!);
  assert.match(got[0], /^1: int main\(\) \{/); // both calls of the first reply, in its order
  assert.deepEqual(got.slice(1, 3), ['src/main.cpp', 'src/main.cpp']);
  assert.match(got[3], /^src\/main\.cpp\n\n\[You made this exact call 3 times and got the same result each time/);
  assert.equal((await lastReply(conv.id)).content, 'Done.');
});

test('sub_agent gives a job to a helper with the reading tools only, and only its report comes back', async () => {
  const conv = await newRun({ agent: { approval: 'all', subModel: 'cheap' } });
  seen.length = 0;
  reply = (b) => {
    const n = b.messages.filter((m) => m.role === 'tool').length;
    if (String(b.messages[0].content).startsWith('You are a helper')) return n ? { call: { name: 'report', args: { findings: 'main gives back 1 (src/main.cpp:2)' } } } : { call: { name: 'ws_read', args: { path: 'src/main.cpp' } } };
    // it works in the background: the run waits for its report (sub_agent_wait), which comes as a message
    const report = b.messages.find((m) => m.role === 'user' && String(m.content).startsWith('[Subagent report]'));
    if (report) return { call: { name: 'finish', args: { summary: 'It gives 1.' } } };
    return n ? { call: { name: 'sub_agent_wait', args: {} } } : { call: { name: 'sub_agent', args: { task: 'What does main return? Look in src/main.cpp.' } } };
  };
  const sent = await ask(conv.id, 'Use a subagent: what does main return?'); // the agent gets sub_agent only when asked
  // the page is told of the helper's step while it runs, not only at the end
  assert.match(sent.text, /"name":"sub_agent"[^\n]*"sub":\{"id":"\w{8}","model":"cheap",(?:"providerKind":"[^"]+",)?"steps":\[\{[^\]\n]*"status":"running"/);
  const helper = seen.filter((b) => String(b.messages[0].content).startsWith('You are a helper'));
  const runs = seen.filter((b) => !helper.includes(b));
  assert.equal(helper.length, 2);
  assert.ok(helper.every((b) => b.model === 'cheap') && runs.every((b) => b.model === 'small')); // the helper has its own model
  assert.deepEqual(helper[0].tools!.map((t) => t.function.name).sort(), ['report', 'ws_list', 'ws_read', 'ws_search']); // nothing that changes, no helper of its own
  assert.equal(helper[0].messages[1].content, 'What does main return? Look in src/main.cpp.');
  assert.match(String(helper[1].messages.at(-1)!.content), /2:   return 1;/); // the helper read the file
  const got = JSON.stringify(runs.at(-1)!.messages);
  assert.match(got, /\[subagent \w{8}\] Subagent reported:\\nmain gives back 1 \(src\/main\.cpp:2\)/); // its id, for a follow-up
  assert.ok(!got.includes('return 1;')); // what it read stays out of the run's context
  const answer = await lastReply(conv.id);
  assert.equal(answer.content, 'It gives 1.');
  // the helper's model and steps are kept with its call, for the Helpers tab
  const sub = answer.steps[0].calls[0].sub;
  assert.equal(sub.model, 'cheap');
  assert.deepEqual(
    sub.steps.map((s: { name: string; status: string; args: string }) => [s.name, s.status, s.args]),
    [['ws_read', 'done', '{"path":"src/main.cpp"}']],
  );
  assert.match(sub.steps[0].result, /^1: int main\(\) \{/);
  // once a run of the chat used one, "go on" after a stop still gets sub_agent without naming subagents again
  seen.length = 0;
  reply = () => ({ call: { name: 'finish', args: { summary: 'Done.' } } });
  await ask(conv.id, 'chạy tiếp đi');
  assert.ok(seen[0].tools!.some((t) => t.function.name === 'sub_agent'));
});

test('with several subagent models set, the run is told them and picks one per job', async () => {
  const { setSubChoice, setSubMoreChoices } = await import('../../src/agent/models.ts');
  setSubChoice({ providerId: 'lm', model: 'cheap' });
  setSubMoreChoices([{ providerId: 'lm', model: 'strong' }]);
  try {
    const conv = await newRun({ agent: { approval: 'all' } });
    seen.length = 0;
    reply = (b) => {
      const n = b.messages.filter((m) => m.role === 'tool').length;
      if (String(b.messages[0].content).startsWith('You are a helper')) return { call: { name: 'report', args: { findings: 'done' } } };
      return n ? { call: { name: 'finish', args: { summary: 'Done.' } } } : { call: { name: 'sub_agent', args: { task: 'Refactor main.', model: 'strong' } } };
    };
    await ask(conv.id, 'Use a subagent to look at main');
    const def = seen[0].tools!.find((t) => t.function.name === 'sub_agent')!.function as unknown as { description: string; parameters: { properties: { model: { enum?: string[] } } } };
    assert.deepEqual(def.parameters.properties.model.enum, ['cheap', 'strong']);
    assert.match(def.description, /Configured subagent models: cheap, strong/);
    assert.doesNotMatch(def.description, /only pass `model` if the user explicitly asked/);
    assert.deepEqual(seen.map((b) => b.model), ['small', 'strong', 'small']); // the helper ran on the one picked
  } finally {
    setSubChoice(null);
    setSubMoreChoices([]);
  }
});

test('DeepSeek is not forced to call a tool, and gets its thinking back with its calls', async () => {
  const conv = JSON.parse((await post('/conversations', { agentDir: work })).text).conversation;
  reply = (b) =>
    b.messages.at(-1)?.role === 'tool'
      ? { call: { name: 'finish', args: { summary: 'Done.' } }, thinking: 'It returns 1.' }
      : { call: { name: 'ws_read', args: { path: 'src/main.cpp' } }, thinking: 'Read main first.' };
  seen.length = 0;
  assert.equal((await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'deepseek-v4-flash', content: 'Xem main.cpp' })).status, 200);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].tool_choice, 'auto'); // 'required' is refused while DeepSeek thinks
  const asked = (b: Body) => b.messages.find((m) => m.role === 'assistant') as { reasoning_content?: string } | undefined;
  assert.equal(asked(seen[1])?.reasoning_content, 'Read main first.');
  // the next task in the chat sends the earlier steps' thinking too
  seen.length = 0;
  assert.equal((await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'deepseek-v4-flash', content: 'Again' })).status, 200);
  assert.equal(asked(seen[0])?.reasoning_content, 'Read main first.');
});

test('an agent run must call tools, has no ui format, and ends with finish', async () => {
  assert.equal((await post('/conversations', { agentDir: 'not/a/full/path' })).status, 400);
  assert.equal((await post('/conversations', { agentDir: dataDir })).status, 400); // the app's own data
  const conv = JSON.parse((await post('/conversations', { agentDir: work })).text).conversation;
  assert.equal(conv.agent_dir, work);

  reply = (b) => (b.messages.at(-1)?.role === 'tool' ? { call: { name: 'finish', args: { summary: 'Đã xem main.cpp.' } } } : { call: { name: 'ws_read', args: { path: 'src/main.cpp' } } });
  seen.length = 0;
  assert.equal((await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'small', content: 'Xem main.cpp', ui: true })).status, 200);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].tool_choice, 'required');
  assert.ok(seen[0].tools!.some((t) => t.function.name === 'ws_edit'));
  const system = String(seen[0].messages[0].content);
  assert.match(system, /You work as an agent in the folder/);
  assert.match(system, /^src\/$/m); // the folder's top level is listed
  assert.doesNotMatch(system, /src\/main\.cpp/); // not what is inside it: ws_list shows that
  assert.doesNotMatch(system, /```ui/);
  assert.match(String(seen[1].messages.at(-1)!.content), /2:   return 1;/); // ws_read numbered the lines

  const view = await (await fetch(`${base}/conversations/${conv.id}`)).json();
  const answer = view.messages.at(-1);
  assert.equal(answer.content, 'Đã xem main.cpp.');
  assert.equal(answer.stats.finishReason, 'stop');
  assert.deepEqual(
    answer.steps.flatMap((r: { calls: { name: string }[] }) => r.calls.map((c) => c.name)),
    ['ws_read', 'finish'],
  );
  assert.equal(readFileSync(path.join(work, 'src', 'main.cpp'), 'utf8'), 'int main() {\r\n  return 1;\r\n}\r\n');
});

test('todo_write keeps a checklist as update_plan does: the whole list once, then advance, done and start', async () => {
  const none = new AbortController().signal;
  const check: SelfCheck = { note: '' };
  const todo = agentTools(work, 'ask', false, check).find(([n]) => n === 'todo_write')![1];
  assert.equal(todo.parallel, true); // it runs beside the reads of the same reply
  assert.match((await todo.run({ advance: true }, none)).text, /^No plan yet: send the whole list in "todos" first/);
  // the first step is started when none is said to be
  const first = await todo.run({ todos: [{ text: 'Read main.cpp' }, { text: 'Add printf' }, { text: 'Build' }] }, none);
  assert.equal(first.text, '[>] Read main.cpp\n[ ] Add printf\n[ ] Build\nNext: Read main.cpp');
  const step = (r: { args?: string }) => (JSON.parse(r.args!).todos as { status: string }[]).map((i) => i.status).join(' ');
  assert.equal(step(first), 'in_progress pending pending');
  // advance: done, and the next started; the call is kept with the whole list (args)
  assert.equal(step(await todo.run({ advance: true }, none)), 'completed in_progress pending');
  // out of order: done and start by number
  assert.equal(step(await todo.run({ done: [2], start: 3 }, none)), 'completed completed in_progress');
  const last = await todo.run({ advance: true }, none);
  assert.match(last.text, /All steps done: check the result, then call finish\.$/);
  assert.equal(check.todo!.every((i) => i.status === 'completed'), true);
  // older calls: {text, done} and the name items; an empty list is refused
  assert.equal((await todo.run({ todos: [{ text: 'Read', done: true }, { text: 'Fix', done: false }] }, none)).text, '[x] Read\n[>] Fix\nNext: Fix');
  assert.match((await todo.run({ items: [{ text: 'Old name', done: false }] }, none)).text, /\[>\] Old name/);
  assert.equal((await todo.run({ todos: [] }, none)).ok, false);
  // multiple in_progress steps are preserved when tracking parallel work
  assert.equal(step(await todo.run({ todos: [{ text: 'a', status: 'in_progress' }, { text: 'b', status: 'in_progress' }] }, none)), 'in_progress in_progress');
  // batch updates: change multiple steps in one call
  const batch = await todo.run(
    {
      todos: [{ text: 'API' }, { text: 'UI' }, { text: 'Tests' }, { text: 'Deploy' }],
    },
    none,
  );
  assert.equal(step(batch), 'in_progress pending pending pending');
  const updated = await todo.run(
    {
      updates: [
        { step: 1, status: 'completed' },
        { step: 2, status: 'in_progress' },
        { step: 3, status: 'in_progress' },
      ],
    },
    none,
  );
  assert.equal(step(updated), 'completed in_progress in_progress pending');
  // cancellation requires a concrete reason (never silently skipped)
  assert.equal((await todo.run({ cancel: [4] }, none)).ok, false);
  assert.equal((await todo.run({ cancel_all: true, reason: 'x' }, none)).ok, false);
  assert.equal((await todo.run({ todos: [{ text: 'Skip', status: 'cancelled' }] }, none)).ok, false);
  const cancelledOne = await todo.run({ cancel: [4], reason: 'User asked to skip deploy' }, none);
  assert.equal(cancelledOne.ok, true);
  assert.equal(check.todo!.filter((i) => i.status !== 'completed' && i.status !== 'cancelled').length, 2); // API completed, Deploy cancelled => 2 in_progress left
  assert.deepEqual(JSON.parse(cancelledOne.args!).todos[3], { text: 'Deploy', status: 'cancelled', note: 'User asked to skip deploy' });
  // cancel_all marks remaining unfinished steps cancelled while preserving already completed steps
  const cancelledAll = await todo.run({ cancel_all: true, reason: 'Blocked by missing credentials' }, none);
  assert.equal(cancelledAll.ok, true);
  assert.equal(step(cancelledAll), 'completed cancelled cancelled cancelled');
  assert.equal(check.todo!.filter((i) => i.status !== 'completed' && i.status !== 'cancelled').length, 0);
  // finish goes through when all remaining steps are either completed or cancelled
  const finish = agentTools(work, 'ask', false, check).find(([n]) => n === 'finish')![1];
  assert.equal((await finish.run({ summary: 'Stopped per user' }, none)).ok, true);
  // a step paused on a slow wait: the next one starts, the note shows, and done or start ends the wait
  await todo.run({ todos: [{ text: 'Build' }, { text: 'Docs' }] }, none);
  const paused = await todo.run({ wait: 1, note: 'bg1: full build' }, none);
  assert.equal(paused.text, '[~] Build (waiting: bg1: full build)\n[>] Docs\nNext: Docs');
  assert.deepEqual(JSON.parse(paused.args!).todos[0], { text: 'Build', status: 'waiting', note: 'bg1: full build' });
  assert.match((await todo.run({ advance: true }, none)).text, /\[x\] Docs\nOnly waiting steps are left \(1\): check on them/);
  const over = await todo.run({ done: [1] }, none);
  assert.deepEqual(JSON.parse(over.args!).todos[0], { text: 'Build', status: 'completed' });
  assert.match(over.text, /All steps done/);
});

// 9Router, sending to Gemini, deletes the keys it takes for schema words wherever they are, a tool's properties too: the
// model never sees such an argument (title), or Gemini rejects the request ("required[0]: property is not defined", items)
const STRIPPED = new Set(['items', 'properties', 'required', 'title', 'format', 'default', 'examples', 'const', 'optional', 'deprecated', 'not', 'if', 'then', 'else', 'gap', 'padding', 'fontSize', 'minLength', 'maxLength']);
test('no agent tool has an argument 9Router strips', () => {
  const bad = (s: unknown): string[] => (!s || typeof s !== 'object' ? [] : [...Object.keys((s as { properties?: object }).properties ?? {}).filter((k) => STRIPPED.has(k)), ...Object.values(s).flatMap(bad)]);
  const tools = [...agentTools(work), ...appAgentTools({ approval: 'ask', mustPlan: false }), ...notebookAgentTools({ dir: work, approval: 'ask', mustPlan: false, conversationId: 'x', who: () => ({}) as never, ui: false }), ...browserTools(work), ...webTools('ask')];
  assert.deepEqual(tools.flatMap(([n, e]) => bad(e.def.type === 'function' && e.def.function.parameters).map((k) => `${n}.${k}`)), []);
});

test('a long run drops all but the last 3 tool results at once; calls and short runs are untouched', () => {
  const call = (i: number) => ({ role: 'assistant' as const, content: null, tool_calls: [{ id: `c${i}`, type: 'function' as const, function: { name: 'ws_read', arguments: '{}' } }] });
  const long = Array.from({ length: 5 }, (_, i) => [call(i), { role: 'tool' as const, tool_call_id: `c${i}`, content: 'x'.repeat(80_000) }]).flat();
  assert.equal(dropOldResults(long, 131_072), true);
  const contents = long.filter((m) => m.role === 'tool').map((m) => (m.content as string).length);
  assert.deepEqual(
    contents.map((n) => n === 80_000),
    [false, false, true, true, true],
  );
  assert.equal(long.filter((m) => m.role === 'assistant').length, 5); // the calls stay
  const short = [call(0), { role: 'tool' as const, tool_call_id: 'c0', content: 'small' }];
  assert.equal(dropOldResults(short, 131_072), false);
  assert.equal(short[1].content, 'small');
  // the provider's own count wins over the estimate: short-looking results, but the last request was 90k tokens
  const counted = Array.from({ length: 5 }, (_, i) => [call(i), { role: 'tool' as const, tool_call_id: `c${i}`, content: 'x'.repeat(500) }]).flat();
  assert.equal(dropOldResults(counted, 131_072, 3, 90_000), true); // past 60% of 131k
  assert.equal(dropOldResults(counted, 131_072, 3, 10_000), false);
  assert.equal(dropOldResults(counted, 1_000_000, 3, 47_000), false); // a 1M model is not cut at 32k (was: summarized at 5% used)
  assert.equal(agentBudget(undefined), 32_000); // unknown context keeps the safe size
  assert.equal(agentBudget(undefined, true), 128_000); // cloud fallback raises unknown-context threshold
  assert.equal(dropOldResults(counted, undefined, 10, 50_000, true), false);
});

test('cloud agentTools reads up to 600 lines in one ws_read call', async () => {
  const bigFile = path.join(work, 'src', 'big450.txt');
  writeFileSync(bigFile, Array.from({ length: 450 }, (_, i) => `line ${i + 1}`).join('\n'));
  try {
    const cloudTools = new Map(agentTools(work, 'ask', false, { note: '' }, { cloud: true }));
    const res = await cloudTools.get('ws_read')!.run({ path: 'src/big450.txt' }, AbortSignal.timeout(5000));
    assert.equal(res.ok, true);
    assert.ok(res.text.includes('[lines 1-450 of 450]'), res.text.slice(-120));
  } finally {
    rmSync(bigFile, { force: true });
  }
});

test('a run whose checklist stood still for TODO_NUDGE steps is reminded of it', () => {
  const r = (...names: string[]) => ({ calls: names.map((name) => ({ name })) });
  const quiet = (n: number, name = 'ws_read') => Array.from({ length: n }, () => r(name));
  const list = [{ text: 'T1', status: 'in_progress' as const }, { text: 'T2', status: 'pending' as const }];
  assert.equal(todoNudge([r('todo_write'), ...quiet(TODO_NUDGE - 1), r()], list), undefined); // not yet
  assert.match(todoNudge([r('todo_write'), ...quiet(TODO_NUDGE), r()], list) ?? '', /"T1"/);
  assert.equal(todoNudge([r('todo_write'), ...quiet(TODO_NUDGE), r()], list.map((i) => ({ ...i, status: 'completed' as const }))), undefined); // all done
  assert.equal(todoNudge([r('todo_write'), ...quiet(TODO_NUDGE), r()], [{ text: 'T1', status: 'completed' }, { text: 'T2', status: 'cancelled', note: 'Blocked' }]), undefined); // resolved via cancel
  assert.equal(todoNudge([...quiet(TODO_NUDGE), r()], undefined), undefined); // only reading: no list needed
  assert.match(todoNudge([...quiet(TODO_NUDGE, 'ws_edit'), r()], undefined) ?? '', /no checklist/);
});

test('run_command runs in the working folder, asks per program, and gives the exit code and output', async (t) => {
  const runCmd = agentTools(work).find(([n]) => n === 'run_command')![1];
  assert.equal(runCmd.approvalKey({ command: 'G++ main.cpp -o m.exe' }), `agent:${work}:run:g++`);
  // "Always" for git does not cover what is chained to it: such a command is asked as a whole
  for (const c of ['git status && curl x', 'git status; rm -r x', 'git log | sh', 'git status > out.txt', 'git $(curl x)', 'git status\ncurl x', 'git status @(Remove-Item x)', 'git status (rm x)', 'git status { rm x }', 'git status $env:x'])
    assert.equal(runCmd.approvalKey({ command: c }), `agent:${work}:run:${c.toLowerCase()}`, c);
  // nor another subcommand or flag of the same program
  assert.equal(runCmd.approvalKey({ command: 'git status --short' }), `agent:${work}:run:git status`);
  // what Undo cannot take back is asked every time, with no "Always" (outwardGit)
  assert.equal(runCmd.approvalKey({ command: 'git reset --hard' }), `plan-first:git:agent:${work}:run:git reset`);
  assert.equal(runCmd.approvalKey({ command: 'python tests/run.py' }), `agent:${work}:run:python tests/run.py`);
  assert.equal(runCmd.approvalKey({ command: 'python -c "print(1)"' }), `agent:${work}:run:python -c "print(1)"`);
  assert.equal(runCmd.approvalKey({ command: 'python -c "import os"' }), `agent:${work}:run:python -c "import os"`);
  assert.equal(runCmd.approvalKey({ command: 'cmd /c dir' }), `agent:${work}:run:cmd /c dir`);
  assert.equal(runCmd.approvalKey({ command: 'curl https://example.com' }), `agent:${work}:run:curl https://example.com`);
  assert.equal(runCmd.approvalKey({ command: 'rm ./tmp.txt' }), `agent:${work}:run:rm ./tmp.txt`);
  assert.equal(runCmd.approvalKey({ command: 'python -m pytest' }), `agent:${work}:run:python -m pytest`);
  const r = await runCmd.run({ command: 'node -e "console.log(process.cwd())"' }, new AbortController().signal);
  assert.match(r.text, /^exit code: 0\nstdout:\n/);
  assert.ok(r.text.includes(work), r.text);
  assert.match((await runCmd.run({ command: 'node -e "process.exit(3)"' }, new AbortController().signal)).text, /^exit code: 3/);
  const and = async (command: string) => (await runCmd.run({ command }, new AbortController().signal)).text;
  // && runs the second command only when the first worked, the failing exit code kept; || runs a fallback and gives its 0
  // (sh has both; Windows PowerShell 5.1 has neither, and the tool adds them)
  assert.match(await and('node -e "console.log(1)" && node -e "console.log(2)"'), /^exit code: 0\nstdout:\n1\r?\n2/);
  const failed = await and('node -e "process.exit(3)" && node -e "console.log(\'ran\')"');
  assert.match(failed, /^exit code: 3/);
  assert.ok(!failed.includes('ran'), failed);
  assert.match(await and('node -e "process.exit(3)" || node -e "console.log(\'fallback\')"'), /^exit code: 0\nstdout:\nfallback/);
  if (process.platform === 'win32') {
    // PowerShell alone: a UTF-8 file without a BOM reads as written (5.1 alone takes it for ANSI: "Táº¡o"), and curl is curl.exe
    writeFileSync(path.join(work, 'vi.txt'), 'Tạo HTTP server để test');
    t.after(() => rmSync(path.join(work, 'vi.txt'), { force: true }));
    assert.match(await and('Get-Content vi.txt'), /Tạo HTTP server để test/);
    assert.match(await and('cat vi.txt | Select-Object -First 1'), /Tạo HTTP server để test/);
    assert.match(await and('Get-Alias curl -ErrorAction SilentlyContinue; echo done'), /^exit code: 0\nstdout:\ndone/);
  }
});

test('psAnd turns && outside quotes into a stop on failure, and leaves the rest alone', () => {
  const nativeOk = "($Error.Count -gt 0 -and $Error[0].FullyQualifiedErrorId -like 'NativeCommandError*' -and $LASTEXITCODE -eq 0)";
  const exit = `if (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE } elseif (-not ${nativeOk}) { exit 1 } }`;
  assert.equal(psAnd('g++ a.cpp && ./a.exe && echo ok'), `g++ a.cpp\n${exit}\n./a.exe\n${exit}\necho ok`);
  for (const same of ['echo "a && b"', "echo 'a && b'", 'echo "say `"hi`" && go"', 'g++ a.cpp; ./a.exe', '# a && b', '<# x && y #> go']) assert.equal(psAnd(same), same);
  assert.match(psAnd('a || b'), /if \(-not \$__ok\) \{\n\$global:LASTEXITCODE = 0\nb\n/);
  assert.match(psAnd('a && b || c'), /if \(\$__ok\) \{\n\$global:LASTEXITCODE = 0\nb[\s\S]*if \(-not \$__ok\) \{\n\$global:LASTEXITCODE = 0\nc/);
  // a quote in a comment opens no string: the && after it is still turned
  assert.equal(psAnd("# don't cache\nnpm ci && npm test"), `# don't cache\nnpm ci\n${exit}\nnpm test`);
  assert.equal(psAnd("<# it's #> a && b"), `<# it's #> a\n${exit}\nb`);
  assert.equal(psAnd('echo a#b && c'), `echo a#b\n${exit}\nc`); // # inside a word is no comment
});

test('Undo undoes what the run did (CRLF byte for byte, new files gone) and keeps what the user did after it', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-undo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'a.txt'), 'one\r\n');
  writeFileSync(path.join(dir, 'b.txt'), 'two');
  writeFileSync(path.join(dir, 'c [1].txt'), 'three');
  writeFileSync(path.join(dir, 'd.txt'), 'four');
  const conv = JSON.parse((await post('/conversations', { agentDir: dir })).text).conversation;
  reply = () => {
    // what a run does after its snapshot
    writeFileSync(path.join(dir, 'a.txt'), 'changed');
    rmSync(path.join(dir, 'b.txt'));
    writeFileSync(path.join(dir, 'c [1].txt'), 'changed'); // [ ] would be a pattern to git without literal pathspecs
    writeFileSync(path.join(dir, 'd.txt'), 'changed');
    writeFileSync(path.join(dir, 'new.txt'), 'new');
    return { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'small', content: 'go' });
  const reply1 = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).messages.at(-1).id;
  // what the user does after the run
  writeFileSync(path.join(dir, 'd.txt'), 'mine');
  writeFileSync(path.join(dir, 'mine.txt'), 'mine');
  mkdirSync(path.join(dir, 'node_modules'));
  writeFileSync(path.join(dir, 'node_modules', 'dep.js'), 'kept');

  const r = await post(`/conversations/${conv.id}/undo`, { messageId: reply1 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(JSON.parse(r.text), { restored: ['a.txt', 'b.txt', 'c [1].txt'], removed: ['new.txt'], kept: ['d.txt'] });
  assert.equal(readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'one\r\n'); // byte for byte, CRLF too
  assert.equal(readFileSync(path.join(dir, 'b.txt'), 'utf8'), 'two');
  assert.equal(readFileSync(path.join(dir, 'c [1].txt'), 'utf8'), 'three');
  assert.equal(readFileSync(path.join(dir, 'd.txt'), 'utf8'), 'mine');
  assert.equal(readFileSync(path.join(dir, 'mine.txt'), 'utf8'), 'mine');
  assert.ok(!existsSync(path.join(dir, 'new.txt')));
  assert.equal(readFileSync(path.join(dir, 'node_modules', 'dep.js'), 'utf8'), 'kept');
  // Undo again: nothing the run did is left to undo, and the user's files still stay
  assert.deepEqual(JSON.parse((await post(`/conversations/${conv.id}/undo`, { messageId: reply1 })).text), { restored: [], removed: [], kept: [] });
  assert.equal(readFileSync(path.join(dir, 'mine.txt'), 'utf8'), 'mine');

  assert.equal((await post(`/conversations/${conv.id}/undo`, { messageId: 'nope' })).status, 404);
  await fetch(`${base}/conversations/${conv.id}`, { method: 'DELETE' });
  assert.ok(!existsSync(path.join(dataDir, 'agent-git', conv.id))); // the undo history goes with the run
});

test('Undo of one reply alone keeps what later runs did, and Go back to a step undoes what came after that step', async (t) => {
  // two runs: the first changes a.txt then b.txt in two steps, the second changes b.txt and c.txt
  const twoRuns = async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-steps-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const f of ['a', 'b', 'c']) writeFileSync(path.join(dir, `${f}.txt`), f);
    const conv = JSON.parse((await post('/conversations', { agentDir: dir, agent: { approval: 'all' } })).text).conversation;
    const turn = async (steps: [() => void, string][]) => {
      reply = (b) => {
        if (!b.tools) return { content: 'Title' };
        const step = steps.shift();
        if (!step) return { call: { name: 'finish', args: { summary: 'Done.' } } };
        step[0](); // what the step does to the folder
        return { call: { name: 'ws_write', args: { path: step[1], content: 'x' } } };
      };
      await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'small', content: 'go' });
      return (await lastReply(conv.id)).id as string;
    };
    const put = (f: string, s: string) => () => writeFileSync(path.join(dir, f), s);
    const r1 = await turn([
      [put('a.txt', 'r1'), 'n1.txt'],
      [put('b.txt', 'r1'), 'n2.txt'],
    ]);
    await turn([[() => (put('b.txt', 'r2')(), put('c.txt', 'r2')()), 'n3.txt']]);
    const read = (f: string) => (existsSync(path.join(dir, f)) ? readFileSync(path.join(dir, f), 'utf8') : null);
    return { conv, r1, read };
  };
  const alone = await twoRuns();
  const r = await post(`/conversations/${alone.conv.id}/undo`, { messageId: alone.r1, alone: true });
  assert.deepEqual(JSON.parse(r.text), { restored: ['a.txt'], removed: ['n1.txt', 'n2.txt'], kept: ['b.txt'] }); // b.txt: the second run changed it again
  assert.deepEqual(['a.txt', 'b.txt', 'c.txt', 'n1.txt', 'n3.txt'].map(alone.read), ['a', 'r2', 'r2', null, 'x']);

  const back = await twoRuns();
  assert.deepEqual(await (await fetch(`${base}/conversations/${back.conv.id}/steps?reply=${back.r1}`)).json(), [1, 2]); // finish changed nothing: no step 3
  const s = await post(`/conversations/${back.conv.id}/undo`, { messageId: back.r1, step: 1 });
  assert.deepEqual(JSON.parse(s.text), { restored: ['b.txt', 'c.txt'], removed: ['n2.txt', 'n3.txt'], kept: [] });
  assert.deepEqual(['a.txt', 'b.txt', 'c.txt', 'n1.txt', 'n2.txt'].map(back.read), ['r1', 'b', 'c', 'x', null]); // as step 1 left it
  const none = await post(`/conversations/${back.conv.id}/undo`, { messageId: back.r1, step: 3 }); // finish changed nothing: no snapshot
  assert.deepEqual([none.status, JSON.parse(none.text).error], [404, 'This step has no snapshot to go back to']);
  for (const c of [alone.conv, back.conv]) await fetch(`${base}/conversations/${c.id}`, { method: 'DELETE' });
});

test('Undo of a run whose end was not marked keeps every file unless the user picks them, and copies no big file that came since', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-nomark-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'a.txt'), 'one');
  const conv = JSON.parse((await post('/conversations', { agentDir: dir })).text).conversation;
  reply = () => {
    writeFileSync(path.join(dir, 'a.txt'), 'run');
    writeFileSync(path.join(dir, 'new.txt'), 'new');
    return { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'small', content: 'go' });
  const id = (await lastReply(conv.id)).id;
  const repo = path.join(dataDir, 'agent-git', conv.id);
  execFileSync('git', ['--git-dir', repo, 'tag', '-d', 'last-run-end']); // as when marking the end failed
  writeFileSync(path.join(dir, 'a.txt'), 'mine'); // the user's own change after the run
  writeFileSync(path.join(dir, 'model.bin'), Buffer.alloc(21 * 1024 * 1024, 1));
  assert.deepEqual(JSON.parse((await post(`/conversations/${conv.id}/undo`, { messageId: id })).text), { restored: [], removed: [], kept: ['a.txt', 'new.txt'] });
  assert.equal(readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'mine');
  assert.ok(existsSync(path.join(dir, 'new.txt')));
  assert.match(readFileSync(path.join(repo, 'info', 'exclude'), 'utf8'), /^\/model\.bin$/m);
  // picked by the user from the run's diff: taken back
  assert.deepEqual(JSON.parse((await post(`/conversations/${conv.id}/undo`, { messageId: id, paths: ['new.txt'] })).text), { restored: [], removed: ['new.txt'], kept: [] });
  await fetch(`${base}/conversations/${conv.id}`, { method: 'DELETE' });
});

test('finish asks again after each new change, goes on with the plan of the task, and a file out of context is read again', async () => {
  const check: SelfCheck = { note: '', todoLeft: 2 }; // as the task's last todo_write left it, before ask_user
  const t = new Map(agentTools(work, 'all', false, check));
  const sig = new AbortController().signal;
  const call = (name: string, a: Record<string, unknown>) => t.get(name)!.run(a, sig).catch((e: Error) => ({ ok: false, text: e.message }));
  // a step the user stopped is not ticked as done: DeepSeek V4.1 Flash, told to stop, marked every dropped step completed
  assert.match((await call('finish', { summary: 'x' })).text, /2 of the steps in your plan are not done\. .*never mark a step done that was not done: when the user stopped the task or a step was dropped, call finish again and say which steps were not done and why/);
  await call('ws_write', { path: 'src/two.cpp', content: 'int a;' });
  assert.match((await call('finish', { summary: 'x' })).text, /you changed src\/two\.cpp/);
  await call('run_command', { command: 'node -e 0' });
  await call('ws_write', { path: 'src/two.cpp', content: 'int b;' }); // fixed after the test, not tested again
  assert.match((await call('finish', { summary: 'x' })).text, /you changed src\/two\.cpp/);
  check.known!.clear(); // its text was dropped from the context
  assert.match((await call('ws_write', { path: 'src/two.cpp', content: 'int c;' })).text, /you have not read it in this run/);
  rmSync(path.join(work, 'src', 'two.cpp'));
});

const newRun = async (body: object = {}) => JSON.parse((await post('/conversations', { agentDir: work, ...body })).text).conversation as { id: string; notebook_id: string | null };
const ask = (id: string, content = 'go') => post(`/conversations/${id}/messages`, { providerId: 'lm', model: 'small', content });
const lastReply = async (id: string) => (await (await fetch(`${base}/conversations/${id}`)).json()).messages.at(-1);
// until the run waits for the user's OK on a call: polled, not a fixed sleep
const untilAsked = async (replyId: string) => {
  const { awaitsDecision } = await import('../../src/tools/index.ts');
  for (let i = 0; i < 250 && !awaitsDecision(replyId); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(awaitsDecision(replyId), 'the run should wait for an approval');
};

test('Stop during an approval saves the call as not run, and the next message says so', async () => {
  const conv = await newRun(); // asks before writing: the run waits there
  seen.length = 0;
  reply = () => ({ call: { name: 'ws_write', args: { path: 'stopped.txt', content: 'x' } } });
  const running = ask(conv.id, 'write it');
  let replyId = '';
  for (let i = 0; i < 50 && !replyId; i++) {
    await new Promise((r) => setTimeout(r, 50));
    replyId = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).active ?? '';
  }
  await untilAsked(replyId);
  await post(`/messages/${replyId}/stop`, {});
  await running;
  const call = (await lastReply(conv.id)).steps[0].calls[0];
  assert.deepEqual([call.status, call.result], ['error', 'Not run: the user stopped the reply before this call finished.']);
  seen.length = 0;
  reply = () => ({ call: { name: 'finish', args: { summary: 'ok' } } });
  await ask(conv.id, 'go on');
  assert.equal(seen[0].messages.find((m) => m.role === 'tool')?.content, 'Not run: the user stopped the reply before this call finished.');
  assert.ok(!existsSync(path.join(work, 'stopped.txt')));
});

test('review lists what the runs changed with a diff; deleting a message puts the folder back to before it', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'src'));
  writeFileSync(path.join(dir, 'src', 'a.txt'), 'one\ntwo\nthree\n');
  writeFileSync(path.join(dir, 'b.txt'), 'gone soon');
  const conv = JSON.parse((await post('/conversations', { agentDir: dir })).text).conversation;
  const json = async (url: string) => (await fetch(base + url)).json();
  const task = async (content: string, work: () => void) => {
    reply = () => (work(), { call: { name: 'finish', args: { summary: 'Done.' } } });
    await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'small', content });
    return (await json(`/conversations/${conv.id}`)).messages.slice(-2) as { id: string }[]; // the task and its reply
  };
  const [ask1, run1] = await task('first', () => {
    writeFileSync(path.join(dir, 'src', 'a.txt'), 'one\n2\nthree\nfour\n');
    rmSync(path.join(dir, 'b.txt'));
    writeFileSync(path.join(dir, 'new.txt'), 'new\n');
  });
  const [ask2, run2] = await task('second', () => writeFileSync(path.join(dir, 'second.txt'), 'x\n'));

  // since the first run: all of it, with lines counted; since the second: only its file
  const all = await json(`/conversations/${conv.id}/changes`);
  assert.deepEqual(all.runs, [run1.id, run2.id]);
  assert.equal(all.from, run1.id);
  assert.deepEqual(all.files, [
    { path: 'b.txt', status: 'D', add: 0, del: 1 },
    { path: 'new.txt', status: 'A', add: 1, del: 0 },
    { path: 'second.txt', status: 'A', add: 1, del: 0 },
    { path: 'src/a.txt', status: 'M', add: 2, del: 1 },
  ]);
  assert.deepEqual((await json(`/conversations/${conv.id}/changes?from=${run2.id}`)).files, [{ path: 'second.txt', status: 'A', add: 1, del: 0 }]);
  const one = await json(`/conversations/${conv.id}/changes?path=${encodeURIComponent('src/a.txt')}`);
  assert.match(one.patch, /@@ -1,3 \+1,4 @@\n one\n-two\n\+2\n three\n\+four/);
  // the folder's tree and a file of it; nothing outside it, and only pictures as they are
  assert.deepEqual((await json(`/conversations/${conv.id}/files`)).files, ['new.txt', 'second.txt', 'src/', 'src/a.txt']);
  assert.deepEqual(await json(`/conversations/${conv.id}/file?path=new.txt`), { text: 'new\n' });
  assert.equal((await fetch(`${base}/conversations/${conv.id}/file?path=${encodeURIComponent('../x.txt')}`)).status, 400);
  assert.equal((await fetch(`${base}/conversations/${conv.id}/file?path=new.txt&raw=1`)).status, 400);

  // deleting the second task takes back its run only; what the user changed since is kept
  writeFileSync(path.join(dir, 'new.txt'), 'mine\n');
  const del = async (id: string, query = '') => (await fetch(`${base}/messages/${id}${query}`, { method: 'DELETE' })).json();
  const d2 = await del(ask2.id);
  assert.deepEqual(d2.undone, { restored: [], removed: ['second.txt'], kept: [] });
  assert.deepEqual(d2.messages.map((m: { id: string }) => m.id), [ask1.id, run1.id]);
  assert.ok(!existsSync(path.join(dir, 'second.txt')));
  // deleting the first reply puts the folder back as it was before the chat, but for the user's own file
  const d1 = await del(run1.id);
  assert.deepEqual(d1.undone, { restored: ['b.txt', 'src/a.txt'], removed: [], kept: ['new.txt'] });
  assert.equal(readFileSync(path.join(dir, 'src', 'a.txt'), 'utf8'), 'one\ntwo\nthree\n');
  assert.equal(readFileSync(path.join(dir, 'b.txt'), 'utf8'), 'gone soon');
  assert.equal(readFileSync(path.join(dir, 'new.txt'), 'utf8'), 'mine\n');
  assert.deepEqual((await json(`/conversations/${conv.id}/changes`)).runs, []); // no reply left to review

  // files=keep deletes the messages only
  const [ask3] = await task('third', () => writeFileSync(path.join(dir, 'third.txt'), 'x\n'));
  const d3 = await del(ask3.id, '?files=keep');
  assert.equal(d3.undone, undefined);
  assert.ok(existsSync(path.join(dir, 'third.txt')));
  await fetch(`${base}/conversations/${conv.id}`, { method: 'DELETE' });
});

test('a call written as text runs, a round without a call gets a reminder, and the run stops after two in a row', async () => {
  const conv = await newRun();
  reply = () => ({ content: '```json\n{"name": "finish", "arguments": {"summary": "Xong."}}\n```' });
  await ask(conv.id);
  const answer = await lastReply(conv.id);
  assert.equal(answer.content, 'Xong.'); // the JSON text is gone, the call ran
  assert.deepEqual(
    answer.steps.flatMap((r: { calls: { name: string }[] }) => r.calls.map((c) => c.name)),
    ['finish'],
  );

  seen.length = 0;
  reply = (b) => (String(b.messages.at(-1)?.content).includes('You called no tool') ? { call: { name: 'finish', args: { summary: 'Done.' } } } : { content: 'I will do it.' });
  await ask(conv.id);
  assert.equal(seen.length, 2); // answered, reminded, then it called finish
  assert.equal((await lastReply(conv.id)).stats.finishReason, 'stop');
  assert.equal((await lastReply(conv.id)).steps.at(-1).content, 'Done.'); // a short "I will" is not the answer

  // an answer written as text, then finish with one line: the text is the answer, not folded into the steps
  const lecture = 'Chapter 2 explained. '.repeat(40);
  reply = (b) => (String(b.messages.at(-1)?.content).includes('You called no tool') ? { call: { name: 'finish', args: { summary: 'Explained chapter 2.' } } } : { content: lecture });
  await ask(conv.id);
  const taught = await lastReply(conv.id);
  assert.equal(taught.content, `${lecture.trim()}\n\nExplained chapter 2.`);
  assert.equal(taught.steps.at(-1).content, taught.content); // the last round is what the chat shows as the answer

  seen.length = 0;
  reply = () => ({ content: 'Still only talking.' });
  const r = await ask(conv.id);
  assert.equal(seen.length, 3); // the answer and two reminders
  assert.match(r.text, /kept answering without calling a tool/);
});

test('callFromText takes only a call it is sure of; argsProblem says what is wrong', async () => {
  const { callFromText, argsProblem } = await import('../../src/agent/repair.ts');
  const defs = agentTools(work).map(([, e]) => e.def);
  const def = (name: string) => defs.find((d) => d.type === 'function' && d.function.name === name);
  assert.deepEqual(callFromText('{"path": "a.txt", "content": "x"}', defs), { name: 'ws_write', args: '{"path":"a.txt","content":"x"}' });
  assert.deepEqual(callFromText(JSON.stringify({ name: 'ws_read', arguments: JSON.stringify({ path: 'a' }) }), defs), { name: 'ws_read', args: '{"path":"a"}' });
  assert.equal(callFromText('{"path": "a.txt"}', defs), null); // ws_read? ws_list? not sure
  assert.equal(callFromText('{"name": "rm_rf", "arguments": {}}', defs), null);
  assert.equal(callFromText('Done, the file is fixed.', defs), null);
  assert.equal(argsProblem(def('ws_read'), { path: 'a', from: '3' }), null); // a number as text is fine
  assert.match(argsProblem(def('ws_read'), { from: 1 })!, /^Missing path\. ws_read takes: path, from \(optional\)/);
  assert.match(argsProblem(def('todo_write'), { todos: 'read it' })!, /todos must be an array/);
});

test('approval modes, the step limit, ask_user, a notebook to read, and a run cut short by a restart', async () => {
  const keys = (mode: 'ask' | 'edits' | 'all') => Object.fromEntries(agentTools(work, mode).map(([n, e]) => [n, e.approvalKey({ command: 'g++ a.cpp', path: 'a' })]));
  assert.deepEqual([keys('ask').ws_write, keys('edits').ws_write, keys('all').ws_write], [`agent:${work}:write`, null, null]);
  assert.deepEqual([keys('edits').run_command, keys('all').run_command], [`agent:${work}:run:g++`, null]);

  // no step or token limit unless one is picked; a token limit is at least 10,000
  assert.deepEqual([agentOptions(null).maxSteps, agentOptions(null).maxTokens], [0, 0]);
  assert.throws(() => agentOptions('{"maxTokens":5000}'));
  // Ultracode doubles the limits that are set; no limit stays none, the money limit stays
  assert.deepEqual(ultraOptions(agentOptions('{"maxSteps":30,"maxTokens":20000,"maxUsd":2}')), { ...agentOptions('{"maxSteps":30,"maxTokens":20000,"maxUsd":2}'), maxSteps: 60, maxTokens: 40000 });
  assert.deepEqual([ultraOptions(agentOptions(null)).maxSteps, ultraOptions(agentOptions(null)).maxTokens], [0, 0]);

  // step limit: after 1 round the model must answer, without tools
  const limited = await newRun({ agent: { maxSteps: 1 } });
  seen.length = 0;
  reply = (b) => (b.tool_choice === 'none' ? { content: 'Out of steps: listed the folder.' } : { call: { name: 'ws_list', args: {} } });
  await ask(limited.id);
  assert.equal(seen.length, 3);
  assert.match(String(seen[2].messages.at(-1)!.content), /^<system-reminder>\nTool limit \(1 rounds\) reached/);
  assert.equal((await lastReply(limited.id)).content, 'Out of steps: listed the folder.');

  // ask_user ends the run with a question, and the run shows as waiting for the user
  const asking = await newRun();
  reply = () => ({ call: { name: 'ask_user', args: { question: 'Which file?' } } });
  await ask(asking.id);
  const q = await lastReply(asking.id);
  assert.deepEqual([q.content, q.stats.finishReason], ['Which file?', 'ask']);
  const list = await (await fetch(`${base}/conversations`)).json();
  assert.equal(list.find((c: { id: string }) => c.id === asking.id).waiting, 'reply');
  // several questions with choices: the answer lists them for the chat and the history
  reply = () => ({ call: { name: 'ask_user', args: { questions: [{ question: 'How many sources?', options: ['8-12', '4-8'] }, { question: 'Deadline?' }] } } });
  await ask(asking.id);
  assert.equal((await lastReply(asking.id)).content, '1. How many sources?\n   - 8-12\n   - 4-8\n\n2. Deadline?');

  // a notebook to read: its tools come along, and the run is told about it
  run("INSERT INTO notebooks (id, name, created_at, updated_at) VALUES ('nb-agent', 'C++ book', 1, 1)");
  assert.equal((await post('/conversations', { agentDir: work, notebookId: 'nb-agent', projectId: 'x' })).status, 400);
  const reading = await newRun({ notebookId: 'nb-agent' });
  assert.equal(reading.notebook_id, 'nb-agent');
  seen.length = 0;
  reply = () => ({ call: { name: 'finish', args: { summary: 'ok' } } });
  await ask(reading.id);
  assert.ok(seen[0].tools!.some((t) => t.function.name === 'source_search'));
  assert.match(String(seen[0].messages[0].content), /notebook "C\+\+ book" is attached/);

  // a reply whose steps were saved but which never ended (the server stopped): marked interrupted at start
  const { markInterruptedRuns } = await import('../../src/chat/generate.ts');
  run("INSERT INTO messages (id, conversation_id, parent_id, role, content, steps_json, created_at) VALUES ('cut', ?, NULL, 'assistant', '', '[]', 1)", reading.id);
  markInterruptedRuns();
  assert.equal(JSON.parse((db.prepare("SELECT stats_json FROM messages WHERE id = 'cut'").get() as { stats_json: string }).stats_json).finishReason, 'interrupted');
});

test('Undo of one file leaves the others, and a later full Undo does only what is left', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-undo1-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'a.txt'), 'a');
  writeFileSync(path.join(dir, 'b.txt'), 'b');
  const conv = JSON.parse((await post('/conversations', { agentDir: dir })).text).conversation;
  reply = () => {
    writeFileSync(path.join(dir, 'a.txt'), 'A');
    writeFileSync(path.join(dir, 'b.txt'), 'B');
    return { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await ask(conv.id);
  const id = (await lastReply(conv.id)).id;
  assert.deepEqual(JSON.parse((await post(`/conversations/${conv.id}/undo`, { messageId: id, paths: ['a.txt'] })).text), { restored: ['a.txt'], removed: [], kept: [] });
  assert.deepEqual([readFileSync(path.join(dir, 'a.txt'), 'utf8'), readFileSync(path.join(dir, 'b.txt'), 'utf8')], ['a', 'B']);
  assert.deepEqual(JSON.parse((await post(`/conversations/${conv.id}/undo`, { messageId: id })).text), { restored: ['b.txt'], removed: [], kept: [] });
  assert.equal(readFileSync(path.join(dir, 'b.txt'), 'utf8'), 'b');
  await fetch(`${base}/conversations/${conv.id}`, { method: 'DELETE' });
});

test('AGENTS.md goes into the prompt; a /plan task asks for every change until its plan is shown; ids a gateway repeats are made new; finish after unrun code is sent back once', async (t) => {
  const { awaitsDecision, decide } = await import('../../src/tools/index.ts');
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-rules-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'AGENTS.md'), 'Build with: make test\nNever touch vendor/');
  const conv = JSON.parse((await post('/conversations', { agentDir: dir, agent: { approval: 'all', planFirst: true } })).text).conversation; // planFirst: a run saved before the switch went, ignored
  const results = (b: Body) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  // the reply being written, once it waits for Allow / Deny
  const waiting = async () => {
    let id = '';
    for (let i = 0; i < 100 && !(id && awaitsDecision(id)); i++) {
      await new Promise((r) => setTimeout(r, 20));
      id = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).active ?? '';
    }
    assert.ok(awaitsDecision(id), 'the run should wait for an approval');
    return id;
  };
  // turn 1 (/plan): writes at once, which asks even in "all" mode (no plan shown yet); denied, it shows the plan
  seen.length = 0;
  reply = (b) => (results(b).length ? { call: { name: 'ask_user', args: { question: 'Proceed with this plan?', options: ['Proceed', 'Change the plan'], plan: '## Goal\nWrite main.cpp.' } } } : { call: { name: 'ws_write', args: { path: 'main.cpp', content: 'int main() {}' } } });
  const turn1 = ask(conv.id, '/plan write main.cpp');
  decide(`${await waiting()}/c1`, 'deny');
  await turn1;
  const system = String(seen[0].messages[0].content);
  assert.match(system, /The user's rules for this folder \(AGENTS\.md\): follow them\.\nBuild with: make test/);
  assert.doesNotMatch(system, /Plan first/);
  const held = (await lastReply(conv.id)).steps[0].calls[0];
  assert.deepEqual([held.id, held.status, held.once], ['c1', 'denied', true]); // once: its card has no Always allow
  assert.ok(!existsSync(path.join(dir, 'main.cpp')));
  assert.equal((await lastReply(conv.id)).stats.finishReason, 'ask');
  // turn 2, after the OK: writes without asking ("all"), finish is sent back (main.cpp never run), finish again is taken
  seen.length = 0;
  const before = (b: Body) => results(b).length - results(seen[0]).length; // this turn's results
  reply = (b) => (before(b) === 0 ? { call: { name: 'ws_write', args: { path: 'main.cpp', content: 'int main() {}' } } } : { call: { name: 'finish', args: { summary: `Done after ${before(b)}.` } } });
  await ask(conv.id, 'Proceed');
  assert.equal(readFileSync(path.join(dir, 'main.cpp'), 'utf8'), 'int main() {}');
  assert.equal(seen.length, 3);
  assert.match(String(seen[2].messages.at(-1)!.content), /^Not finished: you changed main\.cpp and have not built, run or tested it/);
  const turn2 = await lastReply(conv.id);
  assert.equal(turn2.content, 'Done after 2.');
  // the mock gave this write the id c1 again, as DeepSeek through 9Router does: it gets one of its own
  assert.notEqual(turn2.steps[0].calls[0].id, 'c1');
  // a task without /plan goes ahead as the approval mode says, even with planFirst kept on the run
  seen.length = 0;
  reply = (b) => (before(b) === 0 ? { call: { name: 'ws_write', args: { path: 'b.txt', content: 'b' } } } : { call: { name: 'finish', args: { summary: 'Added.' } } });
  await ask(conv.id, 'Now add b.txt');
  assert.equal(readFileSync(path.join(dir, 'b.txt'), 'utf8'), 'b');
  // a new /plan task: its changes ask again until its plan is shown, and a question without a plan does not count
  seen.length = 0;
  reply = (b) => (before(b) === 0 ? { call: { name: 'ask_user', args: { question: 'C or C++?', options: ['C', 'C++'] } } } : { call: { name: 'ws_write', args: { path: 'c.cpp', content: '' } } });
  await ask(conv.id, '/plan add c.cpp');
  const turn4 = ask(conv.id, 'C++');
  const id4 = await waiting();
  await post(`/messages/${id4}/stop`, {});
  await turn4;
  assert.ok(!existsSync(path.join(dir, 'c.cpp')));
  await fetch(`${base}/conversations/${conv.id}`, { method: 'DELETE' });
});

test('the money limit stops a run at the model price, and says when no price is known', async () => {
  const conv = await newRun({ agent: { maxUsd: 0.01, maxTokens: 300_000 } });
  seen.length = 0;
  // 20,000 tokens at $1 per million: $0.02 after the first round
  reply = (b) => (b.tool_choice === 'none' ? { content: 'Stopped for money.' } : { call: { name: 'ws_list', args: {} }, usage: { prompt_tokens: 20_000, completion_tokens: 0 } });
  const noPrice = await ask(conv.id);
  assert.match(noPrice.text, /No price is known for small, so the \$0\.01 limit does not count it/);
  assert.equal(seen.length, 17); // no price: the token limit stopped it instead (300k at 20k a round), plus the last round
  run("INSERT INTO model_prices (provider_id, model, input, cached, output) VALUES ('lm', 'small', 1, NULL, 1)");
  seen.length = 0;
  await ask(conv.id);
  assert.equal(seen.length, 2); // the first round already cost $0.02: its calls are not run, and it answers
  assert.match(String(seen[1].messages.at(-1)!.content), /^<system-reminder>\nMoney limit \(\$0\.01\) reached/);
  assert.equal((await lastReply(conv.id)).content, 'Stopped for money.');
  run("DELETE FROM model_prices WHERE provider_id = 'lm'");
});

test('a message sent while a run works goes in before its next step, and stays in the history', async () => {
  const { decide } = await import('../../src/tools/index.ts');
  const conv = await newRun({ agent: { approval: 'ask', planModel: 'big' } }); // asks before writing: the run waits there, and the message is sent meanwhile
  seen.length = 0;
  reply = (b) => {
    const toolsDone = b.messages.filter((m) => m.role === 'tool').length;
    if (b.model === 'big' && toolsDone === 0) return { call: { name: 'exit_plan_mode', args: { plan: 'Write x.txt' } } };
    if (b.messages.some((m) => m.role === 'user' && String(m.content).includes('Call it y.txt instead'))) {
      return b.model === 'big'
        ? { call: { name: 'exit_plan_mode', args: { plan: 'Write y.txt instead' } } }
        : { call: { name: 'finish', args: { summary: 'Wrote y.txt.' } } };
    }
    return b.messages.some((m) => m.role === 'tool' && String(m.content).includes('denied'))
      ? { call: { name: 'finish', args: { summary: 'Wrote y.txt.' } } }
      : { call: { name: 'ws_write', args: { path: 'x.txt', content: 'x' } } };
  };
  const running = ask(conv.id, 'Write x.txt');
  let replyId = '';
  for (let i = 0; i < 50 && !replyId; i++) {
    await new Promise((r) => setTimeout(r, 50));
    replyId = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).active ?? '';
  }
  await untilAsked(replyId);
  assert.equal((await post(`/messages/${replyId}/say`, { content: 'Call it y.txt instead' })).status, 200);
  decide(`${replyId}/c2`, 'deny');
  await running;
  assert.equal(seen.length, 4);
  assert.deepEqual(seen[2].messages.slice(-1), [{ role: 'user', content: `${MIDRUN}\nCall it y.txt instead` }]);
  assert.deepEqual(seen.map((s) => s.model), ['big', 'small', 'big', 'small']); // mid-run message returns control to the planner
  // what to do with it: a stop ends the work, a new task replaces it, more is added to it
  assert.match(MIDRUN, /^The user says, while you work\. If it tells you to stop.*stop now: no more changes or commands.*call finish.*drop the task.*do both.*take it into account from now on:$/);
  const convView = await (await fetch(`${base}/conversations/${conv.id}`)).json() as {
    messages: { role: string; content: string; stats?: { finishReason?: string }; steps?: { calls: { name: string; status: string }[]; said?: string[] }[] }[];
  };
  assert.equal(convView.messages.length, 4);
  assert.equal(convView.messages[0].role, 'user');
  assert.equal(convView.messages[0].content, 'Write x.txt');
  assert.equal(convView.messages[1].role, 'assistant');
  assert.equal(convView.messages[1].stats?.finishReason, undefined);
  assert.equal(convView.messages[1].steps?.at(-1)?.calls[0]?.status, 'denied');
  assert.equal(convView.messages[2].role, 'user');
  assert.equal(convView.messages[2].content, 'Call it y.txt instead');
  assert.equal(convView.messages[3].role, 'assistant');
  assert.equal(convView.messages[3].content, 'Wrote y.txt.');
  assert.equal(convView.messages[3].stats?.finishReason, 'stop');
  assert.equal((await post(`/messages/${replyId}/say`, { content: 'late' })).status, 409); // the run has ended
  // the next message sends it again, in its place
  seen.length = 0;
  reply = () => ({ call: { name: 'finish', args: { summary: 'ok' } } });
  await ask(conv.id, 'Thanks');
  assert.ok(seen[0].messages.some((m) => m.role === 'user' && String(m.content).endsWith('Call it y.txt instead')));
});

test('what the user types with a No goes to the model in that call\'s result, not into the chat', async () => {
  const { decide } = await import('../../src/tools/index.ts');
  const conv = await newRun();
  seen.length = 0;
  reply = (b) => (b.messages.some((m) => m.role === 'tool') ? { call: { name: 'finish', args: { summary: 'ok' } } } : { call: { name: 'ws_write', args: { path: 'x.txt', content: 'x' } } });
  const running = ask(conv.id, 'Write x.txt');
  let replyId = '';
  for (let i = 0; i < 50 && !replyId; i++) {
    await new Promise((r) => setTimeout(r, 50));
    replyId = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).active ?? '';
  }
  await untilAsked(replyId);
  decide(`${replyId}/c1`, 'deny', '  Call it y.txt instead  ');
  await running;
  const tool = seen[1].messages.find((m) => m.role === 'tool');
  assert.equal(tool?.content, 'The user denied this tool call and said: Call it y.txt instead');
  assert.ok(!seen[1].messages.some((m) => m.role === 'user' && String(m.content).includes('Call it y.txt'))); // not a message in the chat
  const steps = (await lastReply(conv.id)).steps;
  assert.equal(steps[0].calls[0].result, 'The user denied this tool call and said: Call it y.txt instead');
  assert.equal(steps[1].said, undefined);
});

test('dual-phase execution stays on chat model across 12+ steps and returns to planner only via enter_plan_mode', async () => {
  const conv = await newRun({ agent: { approval: 'all', planModel: 'big' } });
  seen.length = 0;
  // Planner creates todo and calls exit_plan_mode; executor runs 13 reads + rejected finish continuously on 'small', then calls enter_plan_mode
  reply = (b) => {
    const n = b.messages.filter((m) => m.role === 'tool').length;
    if (n === 0) return { call: { name: 'todo_write', args: { todos: [{ text: 'List', status: 'in_progress' }] } } };
    if (n === 1) return { call: { name: 'exit_plan_mode', args: { plan: '1. List files 13 times then mark completed.' } } };
    if (n <= 14) return { call: { name: 'ws_list', args: { pattern: `*${n}*` } } }; // never the same call twice
    if (n === 15) return { call: { name: 'finish', args: { summary: 'Done.' } } }; // rejected because todo step is still open
    if (n === 16) return { call: { name: 'enter_plan_mode', args: { reason: 'Finish was rejected due to open todo.' } } };
    if (n === 17) return { call: { name: 'exit_plan_mode', args: { plan: 'Complete todo then finish.' } } };
    if (n === 18) return { call: { name: 'todo_write', args: { todos: [{ text: 'List', status: 'completed' }] } } };
    return { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await ask(conv.id, 'List the folder');
  const models = seen.map((b) => b.model);
  assert.match(String(seen[16].messages.findLast((m) => m.role === 'tool')?.content), /^Not finished: /); // the first finish was sent back
  assert.deepEqual(models.slice(0, 2), ['big', 'big']); // plan phase
  assert.deepEqual(models.slice(2, 17), Array(15).fill('small')); // continuous execute phase (no PLAN_EVERY interruption)
  assert.equal(models[17], 'big'); // returned to planner via enter_plan_mode
  assert.deepEqual(models.slice(18), ['small', 'small']); // back to executor
  assert.equal((await lastReply(conv.id)).content, 'Done.');
});

test('planning rounds use the planning model; a run still too long is summarized once; big files stay out of Undo', async (t) => {
  const conv = await newRun({ agent: { approval: 'all', planModel: 'big' } });
  seen.length = 0;
  // every round reports 200k prompt tokens: nothing to drop, so the run is summarized, then goes on from the summary
  reply = (b) => {
    const last = String(b.messages.at(-1)?.content);
    if (last.startsWith('This conversation is too long')) return { content: 'SUMMARY: listed the folder once.' };
    if (b.messages.some((m) => String(m.content).includes('SUMMARY: listed'))) return { call: { name: 'finish', args: { summary: 'Done.' } } };
    return { call: { name: 'exit_plan_mode', args: { plan: '1. Finish.' } }, usage: { prompt_tokens: 200_000, completion_tokens: 10 } };
  };
  await ask(conv.id, 'List the folder');
  assert.deepEqual(
    seen.map((b) => b.model),
    ['big', 'small', 'small'],
  ); // plan, summary, then the step after it
  assert.match(String(seen[1].messages.at(-1)!.content), /^This conversation is too long/);
  // a summary in sections, so the user's corrections and the tries that failed are not lost
  const heads = ['Task', "User's rules and corrections", 'Done', 'Facts still needed', 'Decisions', 'Failed tries', 'Left to do', "User's messages"];
  assert.deepEqual([...String(seen[1].messages.at(-1)!.content).matchAll(/^## (.+)$/gm)].map((m) => m[1]), heads);
  const after = seen[2].messages.filter((m) => m.role !== 'system');
  assert.equal(after.length, 1); // the run so far is replaced by the task and its summary
  assert.match(String(after[0].content), /^List the folder\n\nThe work so far, summarized.*do not redo what it says is done.*\nSUMMARY: listed the folder once\.$/s);
  assert.equal((await lastReply(conv.id)).content, 'Done.');

  const setup = await (await fetch(`${base}/conversations/agent-setup`)).json();
  assert.equal(setup.git, true);

  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-big-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'a.txt'), 'a');
  writeFileSync(path.join(dir, 'big [1].bin'), Buffer.alloc(21 * 1024 * 1024, 1));
  const run2 = JSON.parse((await post('/conversations', { agentDir: dir })).text).conversation;
  reply = () => {
    writeFileSync(path.join(dir, 'a.txt'), 'A');
    writeFileSync(path.join(dir, 'big [1].bin'), Buffer.alloc(21 * 1024 * 1024, 2));
    return { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await ask(run2.id);
  const undone = JSON.parse((await post(`/conversations/${run2.id}/undo`, { messageId: (await lastReply(run2.id)).id })).text);
  assert.deepEqual(undone, { restored: ['a.txt'], removed: [], kept: [] }); // the big file is not in the snapshot
  assert.equal(readFileSync(path.join(dir, 'big [1].bin'))[0], 2);
  await fetch(`${base}/conversations/${run2.id}`, { method: 'DELETE' });
});

test('a long agent conversation is compacted before the next task, keeping its messages', async () => {
  const conv = await newRun({ agent: { approval: 'all' } });
  reply = () => ({ call: { name: 'finish', args: { summary: 'x'.repeat(300_000) } } }); // ~75k tokens: over half the budget
  await ask(conv.id, 'first task');
  seen.length = 0;
  reply = (b) => (b.tools ? { call: { name: 'finish', args: { summary: 'Done again.' } } } : { content: 'Summary: the first task was done.' });
  await ask(conv.id, 'second task');
  assert.equal(seen[0].tools, undefined); // the compact request goes first, without tools
  assert.match(String(seen[0].messages.at(-1)!.content), /summary/i);
  // the task then gets the summary instead of the long answer
  assert.ok(!JSON.stringify(seen[1].messages).includes('x'.repeat(1000)));
  assert.match(String(seen[1].messages[0].content), /Summary: the first task was done\./);
  const v = await (await fetch(`${base}/conversations/${conv.id}`)).json();
  assert.deepEqual(
    v.messages.map((m: { role: string }) => m.role),
    ['user', 'assistant', 'summary', 'user', 'assistant'],
  );
  assert.equal(v.messages[2].stats.auto, true);
  // it cannot be written again as /compact, which would delete the runs after it
  assert.equal((await post(`/messages/${v.messages[2].id}/regenerate`, { providerId: 'lm', model: 'small' })).status, 400);
});

const none = new AbortController().signal;

test('finish is sent back once for a plan with steps left and for what failed calls taught, then goes through', async () => {
  const tools = new Map(agentTools(work, 'ask', false, { note: '', fails: 3 }));
  await tools.get('todo_write')!.run({ todos: [{ text: 'Build', done: true }, { text: 'Test', done: false }] }, none);
  const back = await tools.get('finish')!.run({ summary: 'Done.' }, none);
  assert.equal(back.ok, false);
  assert.match(back.text, /^Not finished: 1 of the steps in your plan is not done[\s\S]*\nAlso: 3 tool calls failed in this run[\s\S]*under a "Lessons" heading/);
  assert.deepEqual(await tools.get('finish')!.run({ summary: 'Done.' }, none), { ok: true, text: 'Done.' });
  // a plan all ticked and a run with few failures finish at once
  const calm = new Map(agentTools(work, 'ask', false, { note: '', fails: 2 }));
  await calm.get('todo_write')!.run({ todos: [{ text: 'Build', done: true }] }, none);
  assert.equal((await calm.get('finish')!.run({ summary: 'Done.' }, none)).ok, true);
});

test('a JSON or YAML file that no longer parses is said with the write', async () => {
  assert.equal(syntaxNote('package.json', '{"a": 1}'), '');
  assert.match(syntaxNote('package.json', '{"a": 1,}'), /does not parse now: .*Fix it\.$/);
  assert.equal(syntaxNote('tsconfig.app.json', '{ /* comments are fine here */ }'), '');
  assert.equal(syntaxNote('ci.yml', 'a: 1\n---\nb: 2\n'), '');
  assert.match(syntaxNote('ci.yml', 'a: [1, 2\nb: 3\n'), /does not parse now/);
  assert.equal(syntaxNote('main.ts', 'const = ;'), ''); // code is left to the build the run must make
  const write = agentTools(work, 'all').find(([n]) => n === 'ws_write')![1];
  assert.match((await write.run({ path: 'broken-test.json', content: '{' }, none)).text, /^Created broken-test\.json\nBut the file does not parse now/);
  rmSync(path.join(work, 'broken-test.json'));
});

test('two calls with one id each run; an empty summary keeps the run; a second reply while one runs is refused', async () => {
  const conv = await newRun({ agent: { approval: 'all' } });
  const results = (b: Body) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  seen.length = 0;
  reply = (b) => {
    if (!results(b).length) return { calls: [{ name: 'ws_read', args: { path: 'src/main.cpp' } }, { name: 'ws_list', args: { path: 'src' } }], sameId: 'call_0' };
    return { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await ask(conv.id);
  const got = results(seen.at(-1)!);
  assert.match(got[0], /^1: int main\(\) \{/);
  assert.equal(got[1], 'src/main.cpp'); // the second call ran, not given the first one's result
  const ids = seen.at(-1)!.messages.filter((m) => m.role === 'tool').map((m) => (m as unknown as { tool_call_id: string }).tool_call_id);
  assert.equal(new Set(ids).size, 2);

  // a summary that comes back empty leaves the run's messages as they were
  const long = await newRun({ agent: { approval: 'all' } });
  seen.length = 0;
  let listed = 0;
  reply = (b) => {
    if (String(b.messages.at(-1)?.content).startsWith('This conversation is too long')) return { content: '' };
    return ++listed < 3 ? { call: { name: 'ws_list', args: {} }, usage: { prompt_tokens: 200_000, completion_tokens: 10 } } : { call: { name: 'finish', args: { summary: 'Done.' } } };
  };
  await ask(long.id, 'List the folder');
  const asked = seen.at(-1)!.messages.filter((m) => m.role !== 'system');
  assert.ok(asked.length > 1, 'the run was wiped by an empty summary');
  assert.equal(String(asked[0].content), 'List the folder');

  // a reply already being written in this chat: a second one is refused, not started beside it
  const job = startJob('busy-reply', conv.id);
  try {
    const r = await ask(conv.id, 'again');
    assert.equal(r.status, 409);
    assert.match(r.text, /still being written/);
  } finally {
    endJob(job, () => null);
  }
});

test('the approval key: a call its schema refuses needs none (it is not run); one its key cannot be made from is still asked', async () => {
  const { approvalKey } = await import('../../src/tools/index.ts');
  const def = { type: 'function' as const, function: { name: 'x', description: '', parameters: { type: 'object', properties: { skill: { type: 'string' } }, required: ['skill'] } } };
  const entry = { def, approvalKey: (a: Record<string, unknown>) => `x:${String(a.skill)}`, run: async () => ({ ok: true, text: '' }) };
  const ts = { entries: new Map([['x', entry]]) } as unknown as Parameters<typeof approvalKey>[0];
  const call = (args: string) => ({ id: '1', name: 'x', args, status: 'pending' as const });
  assert.equal(approvalKey(ts, call('{"skill":"a"}')), 'x:a');
  assert.equal(approvalKey(ts, call('{}')), null); // missing skill: runTool refuses it
  entry.approvalKey = () => {
    throw new TypeError('Cannot convert object to primitive value');
  };
  assert.equal(approvalKey(ts, call('{"skill":"a"}')), 'x:{"skill":"a"}'); // asked, and the run goes on
});

test('a failing plan model is the one named, and deleting an agent chat deletes the pictures its steps kept', async () => {
  const conv = await newRun({ agent: { planModel: 'big' } });
  reply = (b) => (b.model === 'big' ? { status: 400 } : { call: { name: 'finish', args: { summary: 'ok' } } });
  const r = await ask(conv.id);
  assert.match(r.text, /Model big HTTP 400/); // the plan model is marked as failing, not the run's own
  assert.doesNotMatch(r.text, /Model small|small: /);
  const { clearModelError } = await import('../../src/models/model-errors.ts');
  clearModelError('lm', 'big');

  const { saveUpload } = await import('../../src/chat/images.ts');
  const shot = saveUpload('browser_open.jpeg', { bytes: Buffer.from([1]), mime: 'image/jpeg' });
  const steps = [{ content: '', calls: [{ id: 'c', name: 'browser_open', args: '{}', status: 'done', shot }] }];
  run("INSERT INTO messages (id, conversation_id, role, steps_json, created_at) VALUES ('with-shot', ?, 'assistant', ?, 0)", conv.id, JSON.stringify(steps));
  await fetch(`${base}/conversations/${conv.id}`, { method: 'DELETE' });
  assert.equal(db.prepare('SELECT 1 FROM attachments WHERE id = ?').get(shot), undefined);
});

test('progress notes: a cloud model is asked for a line before its calls and not forced to call; a local one never', async () => {
  run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'cloud', 'Cloud', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'cloud');
  reply = () => ({ call: { name: 'finish', args: { summary: 'ok' } } });
  const sent = async (agent: object, providerId: string) => {
    const conv = await newRun({ agent });
    seen.length = 0;
    await post(`/conversations/${conv.id}/messages`, { providerId, model: 'small', content: 'go' });
    return seen[0];
  };
  const NOTE = /Before your tool calls, write one short sentence to the user/;
  const cloud = await sent({}, 'cloud'); // on by default
  assert.match(String(cloud.messages[0].content), NOTE);
  assert.equal(cloud.tool_choice, undefined);
  const off = await sent({ notes: false }, 'cloud');
  assert.doesNotMatch(String(off.messages[0].content), NOTE);
  assert.equal(off.tool_choice, 'required');
  const local = await sent({}, 'lm'); // a model on this computer: never
  assert.doesNotMatch(String(local.messages[0].content), NOTE);
  assert.equal(local.tool_choice, 'required');
  run("DELETE FROM providers WHERE id = 'cloud'");
});

test('pruneOldImages removes old tool screenshots while keeping recent ones and user uploads', () => {
  const userImg = { role: 'user' as const, content: [{ type: 'text' as const, text: 'Picture photo.png:' }, { type: 'image_url' as const, image_url: { url: 'data:image/png;base64,user' } }] };
  const shot = (label: string, b64: string) => ({
    role: 'user' as const,
    content: [{ type: 'text' as const, text: `${label} result:` }, { type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${b64}` } }],
  });
  const msgs = [userImg, shot('screenshot', '1'), shot('browser_snapshot', '2'), shot('screenshot', '3')];
  assert.equal(pruneOldImages(msgs, 2), 1);
  // user upload untouched
  assert.equal((msgs[0].content as { type: string; image_url?: { url: string } }[])[1].image_url?.url, 'data:image/png;base64,user');
  // oldest tool screenshot pruned, latest 2 kept
  assert.equal((msgs[1].content as { type: string; text?: string }[])[1].type, 'text');
  assert.match(String((msgs[1].content as { text?: string }[])[1].text), /Earlier screenshot omitted/);
  assert.equal((msgs[2].content as { image_url?: { url: string } }[])[1].image_url?.url, 'data:image/jpeg;base64,2');
  assert.equal((msgs[3].content as { image_url?: { url: string } }[])[1].image_url?.url, 'data:image/jpeg;base64,3');

  const batch5 = [shot('screenshot', '1'), shot('screenshot', '2'), shot('screenshot', '3'), shot('screenshot', '4'), shot('screenshot', '5')];
  assert.equal(pruneOldImages(batch5, 2, 5), 0);
  const batch6 = [...batch5, shot('screenshot', '6')];
  assert.equal(pruneOldImages(batch6, 2, 5), 4);
  assert.equal(batch6.filter((m) => (m.content as { type: string }[])[1].type === 'image_url').length, 2);
});

test('prefix-cache: keepFullTools preserves same-provider tool outputs and agentParts honors cached top-level files', () => {
  const big = 'y'.repeat(OLD_RESULT + 1500);
  const msg = {
    id: 'm1',
    conversation_id: 'c1',
    parent_id: null,
    role: 'assistant' as const,
    content: '',
    reasoning: '',
    attachments_json: '[]',
    stats_json: JSON.stringify({ providerId: 'p1' }),
    steps_json: JSON.stringify([{ content: '', calls: [{ id: 'tc1', name: 'ws_read', args: '{}', status: 'done', result: big }] }]),
    model: 'm',
    auto: 0,
    created_at: 1,
  };
  const kept = toApiMessages([msg], '', true, false, false, true, { currentId: 'p1', keepFullTools: true });
  assert.equal((kept.find((m) => m.role === 'tool') as { content: string }).content, big);

  const trimmedDefault = toApiMessages([msg], '', true, false, false, true, { currentId: 'p1' });
  assert.ok((trimmedDefault.find((m) => m.role === 'tool') as { content: string }).content.length < big.length);

  const trimmedForeign = toApiMessages([msg], '', true, false, false, true, { currentId: 'p2', keepFullTools: true });
  assert.ok((trimmedForeign.find((m) => m.role === 'tool') as { content: string }).content.length < big.length);

  const { context } = agentParts(work, '', true, ['pinned.txt']);
  assert.ok(context.includes('pinned.txt'));
  assert.ok(!context.includes('big450.txt'));
});

test("an earlier reply's long thinking is sent as its end once the chat fills half the window, its short thinking whole, and finish's summary not three times", () => {
  const long = `${'maybe this way\n'.repeat(5000)}So: write the file.`;
  const call = (name: string, result: string) => ({ id: name, name, args: JSON.stringify({ summary: 'All done.' }), status: 'done', result });
  const steps = [
    { content: '', reasoning: long, calls: [call('ws_list', 'a.ts')] },
    { content: '', reasoning: 'Short.', calls: [call('finish', 'All done.')] },
    { content: 'All done.', calls: [] },
  ];
  const msg = { id: 'm', conversation_id: 'c', parent_id: null, role: 'assistant' as const, content: 'All done.', reasoning: '', attachments_json: '[]', stats_json: JSON.stringify({ providerId: 'p1' }), steps_json: JSON.stringify(steps), model: 'm', auto: 0, created_at: 1 };
  const send = (window?: number) => toApiMessages([msg], '', true, false, true, true, { currentId: 'p1', keepFullTools: true, window }) as { role: string; content: string | null; reasoning_content?: string }[];
  for (const roomy of [undefined, 1_000_000]) assert.equal(send(roomy)[0].reasoning_content, long); // as it was sent before: cached
  const sent = send(20_000);
  const [first, , second] = sent;
  assert.ok(first.reasoning_content!.length <= OLD_THOUGHT);
  assert.ok(first.reasoning_content!.startsWith('maybe') && first.reasoning_content!.endsWith('So: write the file.'));
  assert.equal(second.reasoning_content, 'Short.');
  assert.deepEqual(sent.filter((m) => m.role === 'tool').map((m) => m.content), ['a.ts', 'Shown to the user.']);
  assert.equal(sent.at(-1)!.content, 'All done.');
});

test('canonicalCall and loop detection catch description-tweaked repeats and A-B-A-B cycles', async () => {
  assert.equal(canonicalCall('browser_click', '{"ref":3,"description":"step 1"}'), canonicalCall('browser_click', '{"description":"step 2","ref":3}'));
  assert.equal(normalizeToolResult('command_output', '[bg1] running for 3 s · npm\n(nothing new)'), normalizeToolResult('command_output', '[bg1] running for 17 s · npm\n(nothing new)'));

  const conv = await newRun({ agent: { approval: 'all' } });
  const results = (b: Body) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  // 1) Repeat with varying description
  seen.length = 0;
  reply = (b) => {
    const n = results(b).length;
    if (n < 3) return { call: { name: 'ws_list', args: { path: 'src', description: `attempt ${n}` } } };
    return { call: { name: 'finish', args: { summary: 'Stopped repeating.' } } };
  };
  await ask(conv.id);
  assert.match(results(seen.at(-1)!)[2], /You made this exact call 3 times/);

  // 2) Alternating A -> B -> A -> B cycle
  const conv2 = await newRun({ agent: { approval: 'all' } });
  seen.length = 0;
  reply = (b) => {
    const n = results(b).length;
    if (n === 0 || n === 2) return { call: { name: 'ws_list', args: { path: 'src' } } };
    if (n === 1 || n === 3) return { call: { name: 'ws_read', args: { path: 'src/main.cpp' } } };
    return { call: { name: 'finish', args: { summary: 'Broke cycle.' } } };
  };
  await ask(conv2.id);
  assert.match(results(seen.at(-1)!)[3], /alternating between the same two calls/);
});

test('unchecked code stays flagged when run_command fails and clears only on exit 0', async () => {
  const t = new Map(agentTools(work, 'all'));
  const call = (name: string, a: Record<string, unknown>) => t.get(name)!.run(a, none);
  await call('ws_write', { path: 'src/check.cpp', content: 'int x = 1;' });
  const badCmd = await call('run_command', { command: 'node -e "process.exit(1)"' });
  assert.equal(badCmd.ok, false);
  const blocked = await call('finish', { summary: 'Done.' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.text, /you changed src\/check\.cpp/);
  writeFileSync(path.join(work, 'src', 'check.js'), 'process.exit(0);');
  const okCmd = await call('run_command', { command: 'node src/check.js' });
  assert.equal(okCmd.ok, true);
  assert.equal((await call('finish', { summary: 'Done.' })).ok, true);
  rmSync(path.join(work, 'src', 'check.cpp'));
  rmSync(path.join(work, 'src', 'check.js'));
});

test('a command that only looks, installs or prints a version is not a check; a build, run or test is', () => {
  for (const c of ['git status', 'git diff && git log -3', 'ls src', 'Get-Content a.txt | Select-String x', 'npm install', 'pnpm add zod', 'yarn', 'pip install -r requirements.txt', 'python -m pip install requests', 'node --version', 'python -V', 'mkdir out', 'echo done', 'cd client', '', '   ',
    // prints only what it was told: a model could pass finish with it
    `node -e "console.log('ok')"`, 'python -c "print(1)"', 'npm test; exit 0', '"done"', 'exit'])
    assert.equal(isCheck(c), false, c);
  // the exit code is the last statement's or the pipe's last program's, so a test there proves nothing: DeepSeek ran
  // "node test.js; git status --short", the test failed and the command still gave exit code 0
  for (const c of ['node test.js; git status --short', 'npm test\ngit diff', 'npm test || echo failed', 'npm test 2>&1 | Select-Object -Last 20', 'python test.py | tail -5'])
    assert.equal(isCheck(c), false, c);
  for (const c of ['npm test', 'pnpm --filter server test', 'g++ main.cpp -o main.exe && ./main.exe', 'python test.py', 'npx tsc --noEmit', 'cd client && npm run build', 'curl http://localhost:3000/api', '.\\main.exe', 'git status; npm test', `node -e "require('./src/app.js').run()"`, 'python -c "import app; app.main()"', '"C:\\tools\\app.exe" --check', 'cargo test', 'go build ./...'])
    assert.equal(isCheck(c), true, c);
});

test("the Files tab finds a text in the folder's files, line by line", async () => {
  const conv = await newRun();
  const r = await (await fetch(`${base}/conversations/${conv.id}/grep?q=${encodeURIComponent('RETURN 1')}`)).json();
  assert.deepEqual(r.hits.find((h: { path: string }) => h.path === 'src/main.cpp'), { path: 'src/main.cpp', line: 2, text: 'return 1;' });
  assert.equal(r.more, false);
  assert.equal((await fetch(`${base}/conversations/${conv.id}/grep?q=x`)).status, 400); // too short to look for
  await fetch(`${base}/conversations/${conv.id}`, { method: 'DELETE' });
});

test("a project's own checks: a check script or a test, build or type tool, however it is started", () => {
  const scripts = new Set(['test', 'build', 'typecheck', 'lint']);
  for (const c of [
    'npm test',
    'npm t',
    'cd client && npm run build',
    'npx tsc --noEmit -p .',
    'npx tsx --test "tests/**/*.test.ts"',
    'python -m pytest -q',
    'pytest tests/test_a.py',
    'cargo test',
    'go vet ./...',
    'dotnet build',
    'yarn build',
    'pnpm --filter client typecheck',
    'pnpm --filter @app/client run build',
    'pnpm -F client build',
    'pnpm -C client run test',
    'pnpm --dir client lint',
    'pnpm -r build',
    'pnpm -w test',
    'pnpm --filter client exec tsc --noEmit',
    'npm --prefix client run build',
    'npm -w client test',
    'yarn --cwd client build',
    'yarn workspace client test',
    'bun --cwd client run build',
    'CI=true pnpm test',
    'npx vite build',
  ])
    assert.equal(isProjectCheck(c, scripts), true, c);
  for (const c of [
    'node app.js',
    'npm run start',
    'npm install',
    'python main.py',
    'curl http://localhost:3000',
    'npm test | tail -5',
    'npm test; git status',
    'git status',
    'pnpm --filter client start',
    'pnpm -C client install',
    'pnpm --filter client build | tail -5',
  ])
    assert.equal(isProjectCheck(c, scripts), false, c);
});

test("with the project's own checks, finish wants one of them passed after the change, and says when it was let through without", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-checks-'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node test.js', build: 'node test.js', start: 'node a1.js' } }));
  mkdirSync(path.join(dir, 'api'));
  writeFileSync(path.join(dir, 'api', 'Cargo.toml'), '');
  mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
  writeFileSync(path.join(dir, 'node_modules', 'x', 'package.json'), JSON.stringify({ scripts: { test: 'x' } })); // not the project's
  writeFileSync(path.join(dir, 'test.js'), 'process.exit(1)');
  assert.deepEqual(projectChecks([dir]).names, ['npm test', 'npm run build', 'cargo test (in api)']);
  assert.deepEqual(projectChecks([mkdtempSync(path.join(tmpdir(), 'trev-none-'))]).names, []);
  const t = new Map(agentTools(dir, 'all'));
  const call = (name: string, a: Record<string, unknown>) => t.get(name)!.run(a, none);
  await call('ws_write', { path: 'a1.js', content: 'console.log(1)' });
  assert.equal((await call('run_command', { command: 'node a1.js' })).ok, true); // ran, but it is not the project's check
  assert.match((await call('finish', { summary: 'Done.' })).text, /have not run the project's checks since\. Run them with run_command and fix what fails: npm test, npm run build, cargo test \(in api\)\. Running one file/);
  await call('ws_write', { path: 'a2.js', content: 'console.log(2)' }); // a new change is asked about again
  assert.equal((await call('run_command', { command: 'npm test' })).ok, false);
  assert.match((await call('finish', { summary: 'Done.' })).text, /the project's check `npm test` failed since\. Fix what fails \(the code, not the test\)/);
  const through = await call('finish', { summary: 'Done.' });
  assert.deepEqual([through.ok, through.text], [true, 'Done.\n\nNot checked: `npm test` failed after the last change.']);
  writeFileSync(path.join(dir, 'test.js'), 'process.exit(0)');
  await call('ws_write', { path: 'a3.js', content: 'console.log(3)' });
  assert.equal((await call('run_command', { command: 'npm test' })).ok, true);
  assert.deepEqual(await call('finish', { summary: 'Done.' }), { ok: true, text: 'Done.' });
  rmSync(dir, { recursive: true, force: true });
});

test('finish counts as checked only a build, run or test that passed, or a page opened since the change, not git, a version or a server start', async () => {
  const check: SelfCheck = { note: '' };
  const t = new Map(agentTools(work, 'all', false, check));
  const call = (name: string, a: Record<string, unknown>) => t.get(name)!.run(a, none);
  const change = (n: number) => call('ws_write', { path: 'src/look.cpp', content: `int y = ${n};` }); // a change asks again
  const blocked = async () => {
    const r = await call('finish', { summary: 'Done.' });
    if (r.ok) return false;
    assert.match(r.text, /you changed src\/look\.cpp/);
    return true;
  };
  await change(1);
  await call('run_command', { command: 'git --version' });
  assert.equal(await blocked(), true, 'git --version is no check');
  await change(2);
  await call('run_command', { command: 'node --version' });
  assert.equal(await blocked(), true, 'a version is no check');
  await change(3);
  const bg = await call('run_command', { command: 'node -e "setTimeout(() => {}, 20000)"', background: true });
  const id = /as (bg\d+)/.exec(bg.text)![1];
  assert.equal(await blocked(), true, 'starting a program is no check');
  await call('command_stop', { id });
  // a page opened after the change (generate.ts counts browser calls that worked in check.tried)
  await change(4);
  check.tried = (check.tried ?? 0) + 1;
  assert.equal(await blocked(), false, 'a page opened since the change is a check');
  // a page opened before the change is not
  await change(5);
  assert.equal(await blocked(), true, 'a page opened before the change is no check');
  // a background test that ended with exit code 0, read with command_output
  await change(6);
  writeFileSync(path.join(work, 'src', 'bg-check.js'), 'process.exit(0);');
  const ran = await call('run_command', { command: 'node src/bg-check.js', background: true });
  const done = /as (bg\d+)/.exec(ran.text)![1];
  for (let i = 0; i < 100 && !/exit code: 0/.test((await call('command_output', { id: done })).text); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(await blocked(), false, 'a background run that ended with 0 is a check');
  rmSync(path.join(work, 'src', 'look.cpp'));
  rmSync(path.join(work, 'src', 'bg-check.js'));
});

test('coding agent run omits nb_* tools when notebooks switch is off, even if prompt mentions study keywords', async () => {
  run("INSERT OR IGNORE INTO notebooks (id, name, created_at, updated_at) VALUES ('nb-omit', 'Algorithms', 1, 1)");
  const conv = await newRun({ agent: { notebooks: false } });
  seen.length = 0;
  reply = () => ({ call: { name: 'finish', args: { summary: 'ok' } } });
  await ask(conv.id, 'Fix the bug in src/main.cpp');
  const names = seen[0].tools!.map((t) => t.function.name);
  assert.ok(!names.some((n) => n.startsWith('nb_')), names.join(','));
  assert.ok(!names.includes('old_result') && !names.includes('app_help') && !names.includes('skill_create')); // a coding task: no app tools
  // Coding prompts mentioning quiz/flashcard/studio/notebook must not unexpectedly inject nb_* and break prefix cache
  seen.length = 0;
  await ask(conv.id, 'Build a quiz and flashcard studio page from my notebook notes');
  const stillNoNb = seen[0].tools!.map((t) => t.function.name);
  assert.ok(!stillNoNb.some((n) => n.startsWith('nb_')), stillNoNb.join(','));
  // Only turning on "My notebooks" enables nb_* on folder runs
  const nbConv = await newRun({ agent: { notebooks: true } });
  seen.length = 0;
  await ask(nbConv.id, 'Check my notebook for the formula');
  const withNb = seen[0].tools!.map((t) => t.function.name);
  assert.ok(withNb.includes('nb_overview'));
  run("DELETE FROM notebooks WHERE id = 'nb-omit'");
});

test('a todo_write move is kept as the whole list, goes on from the last reply of the task, and runs beside a read', async () => {
  const conv = await newRun({ agent: { approval: 'all' } });
  const results = (b: Body) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  const todoArgs = async () => (await lastReply(conv.id)).steps.flatMap((r: { calls: { name: string; args: string }[] }) => r.calls).filter((c: { name: string }) => c.name === 'todo_write').map((c: { args: string }) => JSON.parse(c.args));
  // reply 1: the list with the first read, then asks
  seen.length = 0;
  reply = (b) => (results(b).length ? { call: { name: 'ask_user', args: { question: 'Which file?' } } } : { calls: [{ name: 'todo_write', args: { todos: [{ text: 'Look' }, { text: 'Fix' }] } }, { name: 'ws_list', args: { path: 'src' } }] });
  await ask(conv.id);
  assert.deepEqual(results(seen[1]), ['[>] Look\n[ ] Fix\nNext: Look', 'src/main.cpp']);
  // reply 2, after the answer: only {"advance": true}, resolved against reply 1's list and kept whole
  seen.length = 0;
  reply = (b) => (results(b).length > results(seen[0]).length ? { call: { name: 'finish', args: { summary: 'ok' } } } : { calls: [{ name: 'todo_write', args: { advance: true } }, { name: 'ws_read', args: { path: 'src/main.cpp' } }] });
  await ask(conv.id, 'main.cpp');
  assert.deepEqual(await todoArgs(), [{ todos: [{ text: 'Look', status: 'completed' }, { text: 'Fix', status: 'in_progress' }] }]);
  // finish found a step left and sent it back once
  assert.match(String(seen.at(-1)!.messages.at(-1)!.content), /1 of the steps in your plan is not done/);
});


test('a reading helper that runs out of room or steps gets only the report tool, and an unreported one says what it read', async (t) => {
  const { subAgentTool } = await import('../../src/agent/sub.ts');
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-helper-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'a.js'), 'x'.repeat(4000));
  const entries = new Map(agentTools(dir, 'all'));
  const toolset = { defs: [...entries.values()].map((e) => e.def), prompt: '', entries, errors: [], skillLines: [] };
  const offered: string[][] = [];
  // reads a.js every round and never reports by itself
  const helper = (context: number, reports: boolean) =>
    subAgentTool({
      dir,
      toolset: () => toolset,
      model: () => 'm',
      context: () => context,
      note: () => {},
      round: async (_m, tools) => {
        const names = tools.map((t) => (t as { function: { name: string } }).function.name);
        offered.push(names);
        if (names.length === 1 && reports) return { calls: [{ id: `r${offered.length}`, name: 'report', args: JSON.stringify({ findings: 'a.js holds x' }) }], text: '' };
        return { calls: [{ id: `c${offered.length}`, name: 'ws_read', args: JSON.stringify({ path: 'a.js' }) }], text: '' };
      },
    })[1];
  const none = new AbortController().signal;
  // a small context: full after two reads of a.js (about 1k tokens each), so it must report, with report alone offered
  const full = await helper(3000, true).run({ task: 'Read a.js' }, none);
  assert.deepEqual([full.ok, full.text], [true, 'a.js holds x']);
  assert.deepEqual(offered.at(-1), ['report']);
  assert.ok(offered.length < 15);
  // offered only report and it still reads: what it read comes back
  offered.length = 0;
  const lost = await helper(3000, false).run({ task: 'Read a.js' }, none);
  assert.equal(lost.ok, false);
  assert.match(lost.text, /^The helper did not report \(your context is nearly full\)\. It read: a\.js\. Read what you still need yourself/);
});

test('command_wait parks a run; it goes on by itself when the command prints what it waits for; Cancel wait stops that', async () => {
  const conv = await newRun({ agent: { approval: 'all' } });
  const lastUser = (b: Body) => String(b.messages.findLast((m) => m.role === 'user')?.content ?? '');
  const lastTool = (b: Body) => String(b.messages.findLast((m) => m.role === 'tool')?.content ?? '');
  const view = async () => (await fetch(`${base}/conversations/${conv.id}`)).json();
  seen.length = 0;
  // BUILT only once the test makes the file `go`: a timed print raced the parked check when the whole suite loads the machine
  const go = path.join(work, 'go');
  rmSync(go, { force: true });
  reply = (b) => {
    if (lastUser(b).startsWith('[Background update]')) return { call: { name: 'finish', args: { summary: 'Built.' } } };
    const bg = /background as (bg\d+)/.exec(lastTool(b))?.[1];
    if (bg) return { call: { name: 'command_wait', args: { id: bg, until: 'BUILT', minutes: 5 } } };
    return { call: { name: 'run_command', args: { command: 'node -e "setInterval(() => { if (require(\'fs\').existsSync(\'go\')) { console.log(\'BUILT\'); setTimeout(() => process.exit(), 300); } }, 100)"', background: true } } };
  };
  await ask(conv.id, 'Build it');
  const parked = await view();
  assert.equal(parked.messages.at(-1).stats.finishReason, 'wait');
  assert.equal(parked.waiting.reply, parked.messages.at(-1).id);
  assert.match(parked.waiting.command, /^node -e/);
  writeFileSync(go, '');
  // it goes on by itself: the news as a message, then a reply that finishes
  let after = parked;
  for (let i = 0; i < 100 && (after.active || !after.messages.at(-1).content.startsWith('Built.')); i++) {
    await new Promise((r) => setTimeout(r, 100));
    after = await view();
  }
  assert.match(after.messages.at(-2).content, /^\[Background update\] bg\d+ printed what you waited for \(BUILT\)\.\n\[bg\d+\] [\s\S]*BUILT/);
  assert.match(after.messages.at(-1).content, /^Built\./); // it may still be running a moment after BUILT
  assert.equal(after.waiting, null);
  rmSync(go, { force: true });
  // Cancel wait: parked again on a long command, then cancelled; the command is stopped by hand
  seen.length = 0;
  reply = (b) => {
    const bg = /background as (bg\d+)/.exec(lastTool(b))?.[1];
    if (bg) return { call: { name: 'command_wait', args: { id: bg } } };
    return { call: { name: 'run_command', args: { command: 'node -e "setInterval(() => {}, 1000)"', background: true } } };
  };
  await ask(conv.id, 'Run the long one');
  const job = (await view()).waiting.job;
  const cancelled = await (await fetch(`${base}/conversations/${conv.id}/wait`, { method: 'DELETE' })).json();
  assert.equal(cancelled.waiting, null);
  await post(`/conversations/${conv.id}/background/${job}/stop`, {});
});

test('Run in background: the agent goes on, and comes back by itself with how the command went', async () => {
  const conv = await newRun({ agent: { approval: 'all' } });
  const last = (b: Body, role: string) => String(b.messages.findLast((m) => m.role === role)?.content ?? '');
  const view = async () => (await fetch(`${base}/conversations/${conv.id}`)).json();
  const go = path.join(work, 'go2');
  rmSync(go, { force: true });
  const command = 'node -e "setInterval(() => { if (require(\'fs\').existsSync(\'go2\')) { console.log(6 * 7); process.exit(); } }, 100)"';
  reply = (b) => {
    if (last(b, 'user').startsWith('[Background update]')) return { call: { name: 'finish', args: { summary: `It said ${/\n(42)/.exec(last(b, 'user'))?.[1]}.` } } };
    if (/background as bg\d+/.test(last(b, 'tool'))) return { call: { name: 'finish', args: { summary: 'It runs on.' } } };
    return { call: { name: 'run_command', args: { command } } };
  };
  const asked = ask(conv.id, 'Build it');
  let moved = { status: 409 };
  for (let i = 0; i < 100 && moved.status !== 200; i++) {
    await new Promise((r) => setTimeout(r, 100));
    moved = await fetch(`${base}/conversations/${conv.id}/background`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }) });
  }
  assert.equal(moved.status, 200);
  await asked;
  const parked = await view();
  assert.match(parked.messages.at(-1).content, /^It runs on\./);
  assert.equal(parked.messages.at(-1).stats.finishReason, 'wait');
  assert.equal(parked.waiting.command, command);
  writeFileSync(go, '');
  let after = parked;
  for (let i = 0; i < 100 && (after.active || !after.messages.at(-1).content.startsWith('It said')); i++) {
    await new Promise((r) => setTimeout(r, 100));
    after = await view();
  }
  assert.equal(after.messages.at(-1).content, 'It said 42.');
  assert.equal(after.messages.at(-1).stats.finishReason, 'stop');
  assert.equal(after.waiting, null);
  rmSync(go, { force: true });
});

test("agent commands do not get the app's own PORT, but keep one the user set", async (t) => {
  const { PAGE } = await import('../../src/chat/video-render.ts');
  const was = process.env.PORT;
  t.after(() => (was === undefined ? delete process.env.PORT : (process.env.PORT = was)));
  process.env.PORT = new URL(PAGE).port;
  assert.equal(RUN_ENV().PORT, undefined);
  assert.equal(process.env.PORT, new URL(PAGE).port); // the app's own env is left as it was
  process.env.PORT = '5199';
  const wasForceColor = process.env.FORCE_COLOR;
  process.env.FORCE_COLOR = '1';
  t.after(() => (wasForceColor === undefined ? delete process.env.FORCE_COLOR : (process.env.FORCE_COLOR = wasForceColor)));
  assert.equal(RUN_ENV().PORT, '5199');
  assert.equal(RUN_ENV().NO_COLOR, '1');
  assert.equal(RUN_ENV().FORCE_COLOR, undefined);
});

test('agent commands and skill scripts do not get variables named like keys, tokens or passwords', async (t) => {
  const { withoutSecrets } = await import('../../src/tools/skills.ts');
  const names = ['OPENAI_API_KEY', 'GITHUB_TOKEN', 'DB_PASSWORD', 'AWS_SECRET_ACCESS_KEY', 'TREV_PLAIN'];
  const was = names.map((n) => process.env[n]);
  t.after(() => names.forEach((n, i) => (was[i] === undefined ? delete process.env[n] : (process.env[n] = was[i]))));
  for (const n of names) process.env[n] = 'x';
  const env = RUN_ENV();
  for (const n of names.slice(0, 4)) assert.equal(env[n], undefined, n);
  assert.equal(env.TREV_PLAIN, 'x');
  assert.ok(env.PATH ?? env.Path); // what commands need to run stays
  assert.equal(process.env.GITHUB_TOKEN, 'x'); // the app's own env is left as it was
  assert.deepEqual(withoutSecrets({ API_KEY: 'a', HOME: 'h', session_id: 's' }), { HOME: 'h' });
});

test('the browser opens a site of the web only once the user says yes to it, also in Auto edits, and never in Local only mode', async () => {
  const { decide } = await import('../../src/tools/index.ts');
  const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
  const conv = await newRun({ agent: { approval: 'edits' } });
  const tool = (name: string) => JSON.stringify(seen[0].tools!.find((t) => t.function.name === name));
  reply = (b) => (b.messages.at(-1)?.role === 'tool' ? { call: { name: 'finish', args: { summary: 'ok' } } } : { call: { name: 'browser_open', args: { url: 'https://example.com/' } } });
  seen.length = 0;
  const running = ask(conv.id, '/browser open https://example.com');
  let replyId = '';
  for (let i = 0; i < 50 && !replyId; i++) {
    await new Promise((r) => setTimeout(r, 50));
    replyId = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).active ?? '';
  }
  await untilAsked(replyId); // Auto edits lets the browser through on this computer, not to a site of the web
  decide(`${replyId}/c1`, 'deny');
  await running;
  assert.match(tool('browser_open'), /or a page of the web that needs one/);
  assert.match(tool('screenshot'), /or of a page of the web/);
  assert.equal((await lastReply(conv.id)).steps[0].calls[0].status, 'denied');

  setLocalOnlyMode(true);
  try {
    seen.length = 0;
    await ask(conv.id, '/browser open https://example.com'); // nothing to ask: refused when run
    assert.match(tool('browser_open'), /LOCALHOST AND WORKSPACE FILES ONLY \(the web is off: Local only mode\)/);
    assert.doesNotMatch(tool('screenshot'), /page of the web/);
    assert.ok(!seen[0].tools!.some((t) => t.function.name === 'web_fetch'));
    assert.match(String(seen[1].messages.findLast((m) => m.role === 'tool')?.content), /the web is off for this chat \(Local only mode\)/);
  } finally {
    setLocalOnlyMode(false);
  }
});

test('background command started in a subfolder is reachable from workspace root', async () => {
  const { listBackground, readBackground, stopBackground } = await import('../../src/agent/background.ts');
  const tools = agentTools(work);
  const runCmd = tools.find(([n]) => n === 'run_command')![1];
  const r = await runCmd.run({ command: 'node -e "console.log(\'sub-ok\'); setTimeout(() => {}, 400)"', folder: 'src', background: true }, new AbortController().signal);
  assert.equal(r.ok, true);
  const m = /as (bg\d+)/.exec(r.text);
  assert.ok(m, r.text);
  const id = m[1];
  assert.match(listBackground(work), new RegExp(id));
  const out = await readBackground(work, id, 1000);
  assert.match(out, /sub-ok/);
  const stopped = await stopBackground(work, id);
  assert.match(stopped, /Stopped|already ended/);
});

test('cloud agent preserves a rejected plain-text final answer across check continuation, full replacement, and Stop', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-draft-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node test.js' } }));
  writeFileSync(path.join(dir, 'test.js'), 'process.exit(0)');
  run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'cloud-draft', 'Cloud Draft', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'cloud');
  t.after(() => run("DELETE FROM providers WHERE id = 'cloud-draft'"));

  const longAnswer = 'Đã cập nhật xong phần xử lý chính, sửa lỗi kiểm tra đầu vào và cập nhật giao diện hiển thị kết quả chi tiết cho người dùng ở các màn hình liên quan.';
  const shortFollowUp = 'Đã chạy xong kiểm tra, pass hết.';
  const fullReplacement = `${longAnswer} `.repeat(3).trim();

  // 1. Rejected plain-text answer followed by check command + short confirmation preserves both
  {
    const conv = await newRun({ agentDir: dir, agent: { approval: 'all', notes: true } });
    let phase = 0;
    reply = (b) => {
      const last = String(b.messages.at(-1)?.content ?? '');
      if (phase === 0) {
        phase = 1;
        return { call: { name: 'ws_write', args: { path: 'app.js', content: 'console.log(1);' } } };
      }
      if (phase === 1) {
        phase = 2;
        return { content: longAnswer };
      }
      if (phase === 2) {
        assert.match(last, /Not finished:/);
        phase = 3;
        return { call: { name: 'run_command', args: { command: 'npm test' } } };
      }
      return { content: shortFollowUp };
    };
    await post(`/conversations/${conv.id}/messages`, { providerId: 'cloud-draft', model: 'small', content: 'update app' });
    const answer = await lastReply(conv.id);
    assert.equal(answer.stats.finishReason, 'stop');
    assert.equal(answer.content, `${longAnswer}\n\n${shortFollowUp}`);
    assert.equal(answer.steps.at(-1).content, `${longAnswer}\n\n${shortFollowUp}`);
  }

  // 2. Rejected plain-text answer followed by check command + full replacement is not duplicated
  {
    const conv = await newRun({ agentDir: dir, agent: { approval: 'all', notes: true } });
    let phase = 0;
    reply = () => {
      if (phase === 0) {
        phase = 1;
        return { call: { name: 'ws_write', args: { path: 'app2.js', content: 'console.log(2);' } } };
      }
      if (phase === 1) {
        phase = 2;
        return { content: longAnswer };
      }
      if (phase === 2) {
        phase = 3;
        return { call: { name: 'run_command', args: { command: 'npm test' } } };
      }
      return { content: fullReplacement };
    };
    await post(`/conversations/${conv.id}/messages`, { providerId: 'cloud-draft', model: 'small', content: 'update app2' });
    const answer = await lastReply(conv.id);
    assert.equal(answer.stats.finishReason, 'stop');
    assert.equal(answer.content, fullReplacement);
    assert.equal(answer.steps.at(-1).content, fullReplacement);
  }

  // 3. Stopping during the follow-up approval still saves the rejected answer as the final text-only round
  {
    const conv = await newRun({ agentDir: dir, agent: { approval: 'edits', notes: true } });
    let phase = 0;
    reply = () => {
      if (phase === 0) {
        phase = 1;
        return { call: { name: 'ws_write', args: { path: 'app3.js', content: 'console.log(3);' } } };
      }
      if (phase === 1) {
        phase = 2;
        return { content: longAnswer };
      }
      return { call: { name: 'run_command', args: { command: 'node test.js' } } }; // npm test would run unasked in Auto edits
    };
    const running = post(`/conversations/${conv.id}/messages`, { providerId: 'cloud-draft', model: 'small', content: 'update app3' });
    let replyId = '';
    for (let i = 0; i < 50 && !replyId; i++) {
      await new Promise((r) => setTimeout(r, 50));
      replyId = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).active ?? '';
    }
    await untilAsked(replyId);
    await post(`/messages/${replyId}/stop`, {});
    await running;
    const answer = await lastReply(conv.id);
    assert.equal(answer.stats.finishReason, 'stopped');
    assert.equal(answer.content, longAnswer);
    assert.equal(answer.steps.at(-1).calls.length, 0);
    assert.equal(answer.steps.at(-1).content, longAnswer);
  }
});

test('run_command treats 2>&1 stderr warnings with exit 0 as pass, while preserving real failures', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-ps-stderr-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'ok-warn.js'), "console.error('harmless warning'); process.exit(0);\n");
  writeFileSync(path.join(dir, 'fail-err.js'), "console.error('fatal error'); process.exit(2);\n");
  const tools = new Map(agentTools(dir, 'all'));
  const call = (name: string, a: Record<string, unknown>) => tools.get(name)!.run(a, none);

  await call('ws_write', { path: 'app.js', content: 'export const x = 1;\n' });
  const okRes = await call('run_command', { command: 'node ok-warn.js 2>&1' });
  assert.equal(okRes.ok, true, okRes.text);
  assert.match(okRes.text, /exit code: 0/);
  assert.equal((await call('finish', { summary: 'Done.' })).ok, true);

  const badRes = await call('run_command', { command: 'node fail-err.js 2>&1' });
  assert.equal(badRes.ok, false);
  assert.match(badRes.text, /exit code: 2/);

  if (process.platform === 'win32') {
    const cmdletFail = await call('run_command', { command: 'Get-Content __definitely_missing_file_xyz__' });
    assert.equal(cmdletFail.ok, false);
  }
});

test('temp-file cleanup does not re-dirty finish, edits clear stale failedCheck, and maxRejects caps bounces', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-cleanup-cap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node test.js' } }));
  writeFileSync(path.join(dir, 'test.js'), 'process.exit(0);\n');
  writeFileSync(path.join(dir, 'existing.ts'), 'export const old = 1;\n');
  mkdirSync(path.join(dir, 'shots'));
  writeFileSync(path.join(dir, 'shots', 'preview.png'), 'png');

  // 1. Creating a temp test file, passing check, then deleting the temp file and non-code folder allows immediate finish
  {
    const tools = new Map(agentTools(dir, 'all', false, { note: '', rejects: 0, maxRejects: 2 }));
    const call = (name: string, a: Record<string, unknown>) => tools.get(name)!.run(a, none);
    await call('ws_write', { path: 'temp-check.spec.ts', content: 'console.log("check");\n' });
    assert.equal((await call('run_command', { command: 'npm test' })).ok, true);
    assert.equal((await call('ws_delete', { path: 'temp-check.spec.ts' })).ok, true);
    assert.equal((await call('ws_delete', { path: 'shots', recursive: true })).ok, true);
    const fin = await call('finish', { summary: 'Cleaned up and done.' });
    assert.deepEqual(fin, { ok: true, text: 'Cleaned up and done.' });
  }

  // 2. Deleting a pre-existing code file DOES require a check
  {
    const tools = new Map(agentTools(dir, 'all', false, { note: '', rejects: 0, maxRejects: 2 }));
    const call = (name: string, a: Record<string, unknown>) => tools.get(name)!.run(a, none);
    assert.equal((await call('ws_delete', { path: 'existing.ts' })).ok, true);
    const fin = await call('finish', { summary: 'Deleted existing.' });
    assert.equal(fin.ok, false);
    assert.match(fin.text, /existing\.ts/);
  }

  // 3. Editing after a failed check clears stale failedCheck, and maxRejects caps repeated bounces
  {
    writeFileSync(path.join(dir, 'test.js'), 'process.exit(1);\n');
    const check: SelfCheck = { note: '', rejects: 0, maxRejects: 2 };
    const tools = new Map(agentTools(dir, 'all', false, check));
    const call = (name: string, a: Record<string, unknown>) => tools.get(name)!.run(a, none);
    await call('ws_write', { path: 'a.ts', content: 'export const a = 1;\n' });
    assert.equal((await call('run_command', { command: 'npm test' })).ok, false);
    // Edit a.ts again without running npm test yet -> bounce message must NOT claim npm test failed since
    await call('ws_write', { path: 'a.ts', content: 'export const a = 2;\n' });
    const bounce1 = await call('finish', { summary: 'Try 1' });
    assert.equal(bounce1.ok, false);
    assert.doesNotMatch(bounce1.text, /failed since/);
    assert.match(bounce1.text, /have not run the project's checks since/);

    // Edit again and fail check, triggering bounce 2
    await call('ws_write', { path: 'a.ts', content: 'export const a = 3;\n' });
    assert.equal((await call('run_command', { command: 'npm test' })).ok, false);
    const bounce2 = await call('finish', { summary: 'Try 2' });
    assert.equal(bounce2.ok, false);
    assert.equal(check.rejects, 2);

    // Edit again and fail check: maxRejects (2) prevents a 3rd bounce and lets finish through with Not checked note
    await call('ws_write', { path: 'a.ts', content: 'export const a = 4;\n' });
    assert.equal((await call('run_command', { command: 'npm test' })).ok, false);
    const finalRes = await call('finish', { summary: 'Try 3' });
    assert.equal(finalRes.ok, true);
    assert.match(finalRes.text, /^Try 3\n\nNot checked: `npm test` failed after the last change\.$/);
  }
});

test('ws_delete treats run_command-created temp files as created, pruneOldImages counts total images, and dropOldResults strips old reasoning_content', async (t) => {
  // 1. run_command-created temp code file (_check.mjs) deleted via ws_delete does NOT block finish; pre-existing file still does
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-cmd-temp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'preexisting.ts'), 'export const p = 1;\n');
  {
    const tools = new Map(agentTools(dir, 'all'));
    const call = (name: string, a: Record<string, unknown>) => tools.get(name)!.run(a, none);
    assert.equal((await call('run_command', { command: `node -e "require('fs').writeFileSync('_check.mjs', 'export const x = 1;\\n')"` })).ok, true);
    assert.equal((await call('ws_delete', { path: '_check.mjs' })).ok, true);
    assert.deepEqual(await call('finish', { summary: 'Cleaned cmd temp file.' }), { ok: true, text: 'Cleaned cmd temp file.' });

    assert.equal((await call('ws_delete', { path: 'preexisting.ts' })).ok, true);
    const blocked = await call('finish', { summary: 'Deleted preexisting.' });
    assert.equal(blocked.ok, false);
    assert.match(blocked.text, /preexisting\.ts/);
  }

  // 2. pruneOldImages counts total image_url parts across multi-image messages
  const multiShot = (ids: string[]) => ({
    role: 'user' as const,
    content: [
      { type: 'text' as const, text: 'screenshot result:' },
      ...ids.map((id) => ({ type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${id}` } })),
    ],
  });
  const multiMsgs = [multiShot(['1', '2', '3']), multiShot(['4', '5', '6'])];
  assert.equal(pruneOldImages(multiMsgs, 2, 4), 1);
  assert.equal((multiMsgs[0].content as { type: string }[]).every((p) => p.type === 'text'), true);
  assert.equal((multiMsgs[1].content as { type: string }[]).filter((p) => p.type === 'image_url').length, 3);

  // 3. dropOldResults strips reasoning_content on older assistant messages while preserving the last `keep`
  const longTool = 'z'.repeat(12_000);
  const thoughtMsgs = [
    { role: 'user' as const, content: 'go' },
    { role: 'assistant' as const, content: null, reasoning_content: 'old thought 1', tool_calls: [{ id: 't1', type: 'function' as const, function: { name: 'ws_read', arguments: '{}' } }] },
    { role: 'tool' as const, tool_call_id: 't1', content: longTool },
    { role: 'assistant' as const, content: null, reasoning_content: 'recent thought 2', tool_calls: [{ id: 't2', type: 'function' as const, function: { name: 'ws_read', arguments: '{}' } }] },
    { role: 'tool' as const, tool_call_id: 't2', content: longTool },
    { role: 'assistant' as const, content: null, reasoning_content: 'recent thought 3', tool_calls: [{ id: 't3', type: 'function' as const, function: { name: 'ws_read', arguments: '{}' } }] },
    { role: 'tool' as const, tool_call_id: 't3', content: longTool },
  ];
  assert.equal(dropOldResults(thoughtMsgs, 30_000, 2, 25_000), true);
  assert.equal('reasoning_content' in thoughtMsgs[1], false);
  assert.equal((thoughtMsgs[3] as { reasoning_content?: string }).reasoning_content, 'recent thought 2');
  assert.equal((thoughtMsgs[5] as { reasoning_content?: string }).reasoning_content, 'recent thought 3');
});

test('command_output triggers onCommandWait only for wait_s >= 120 when waiting, and wakes on user message', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-bg-wait-'));
  writeFileSync(path.join(dir, 'slow.js'), "console.log('STARTED'); setTimeout(() => {}, 10000);\n");

  const events: { waiting: boolean; id: string }[] = [];
  let woke = false;
  const listeners = new Set<() => void>();
  const wake = {
    has: () => woke,
    listen: (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn)),
  };

  const tools = new Map(
    agentTools(dir, 'all', false, { note: '' }, {
      wake,
      onCommandWait: (waiting, info) => events.push({ waiting, id: info.id }),
    }),
  );
  const call = (name: string, a: Record<string, unknown>) => tools.get(name)!.run(a, none);

  const ids: string[] = [];
  try {
    const started = await call('run_command', { command: 'node slow.js', background: true });
    assert.equal(started.ok, true);
    const id = /as (bg\d+)/.exec(started.text)![1];
    ids.push(id);

    // 1. Short wait (< 120s) does NOT trigger onCommandWait
    const shortWait = await call('command_output', { id, wait_s: 0.05, until: 'NEVER_MATCH' });
    assert.equal(shortWait.ok, true);
    assert.equal(events.length, 0);

    // 2. Long wait (>= 120s) when output ALREADY matches does NOT trigger onCommandWait
    writeFileSync(path.join(dir, 'ready.js'), "console.log('BOOT'); setTimeout(() => console.log('READY_NOW'), 800); setTimeout(() => {}, 10000);\n");
    const started2 = await call('run_command', { command: 'node ready.js', background: true });
    const id2 = /as (bg\d+)/.exec(started2.text)![1];
    ids.push(id2);
    await new Promise((r) => setTimeout(r, 1100));
    const alreadyMatched = await call('command_output', { id: id2, wait_s: 120, until: 'READY_NOW' });
    assert.equal(alreadyMatched.ok, true);
    assert.equal(events.length, 0);

    // 3. Long wait (>= 120s) on running job triggers onCommandWait(true/false) and wakes early on user message
    setTimeout(() => {
      woke = true;
      for (const fn of listeners) fn();
    }, 50);
    const longWait = await call('command_output', { id, wait_s: 120, until: 'NEVER_MATCH' });
    assert.equal(longWait.ok, true);
    assert.match(longWait.text, /The user wrote meanwhile/);
    assert.deepEqual(events, [
      { waiting: true, id },
      { waiting: false, id },
    ]);
  } finally {
    for (const id of ids) await call('command_stop', { id }).catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Auto edits auto-approves low-risk commands by the rules, and unclear ones via the decision model when turned on; it still asks when unclear, disabled, or in Ask mode', async (t) => {
  const { decide } = await import('../../src/tools/index.ts');
  const { setAskModel, setAutoSafeCommands, setDecisionChoice } = await import('../../src/models/decision.ts');
  const decUrl = 'http://127.0.0.1:9999/v1';
  run("INSERT OR REPLACE INTO providers (id, name, kind, base_url, api_key, location, category) VALUES ('dec-test', 'Dec Test', 'openai', ?, '', 'local', 'local')", decUrl);
  setDecisionChoice({ providerId: 'dec-test', model: 'jev-test' });
  setAutoSafeCommands(true);
  setAskModel(true);

  let riskScore = 0.05;
  let decCalls = 0;
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes('127.0.0.1:9999')) {
      decCalls++;
      return new Response(JSON.stringify({ answers: { risky: { noul: riskScore } } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return realFetch(url as never, init);
  });
  t.after(() => {
    setDecisionChoice(null);
    setAskModel(false);
    setAutoSafeCommands(true);
    run("DELETE FROM providers WHERE id = 'dec-test'");
  });

  const runCmd = (id: string, command = 'node -e "console.log(1)"') => {
    let called = false;
    reply = () => {
      if (called) return { call: { name: 'finish', args: { summary: 'done' } } };
      called = true;
      return { sameId: id, call: { name: 'run_command', args: { command } } };
    };
  };
  const activeOf = async (id: string) => {
    let replyId = '';
    for (let i = 0; i < 50 && !replyId; i++) {
      await new Promise((r) => setTimeout(r, 50));
      replyId = (await (await realFetch(`${base}/conversations/${id}`)).json()).active ?? '';
    }
    return replyId;
  };

  // (a) Low risk (0.05) in Auto edits runs without a card and sets autoApproved
  const editsConv = await newRun({ agentDir: work, agent: { approval: 'edits' } });
  decCalls = 0;
  riskScore = 0.05;
  runCmd('cmd_a');
  await ask(editsConv.id, 'Run a harmless script');
  const lowCall = (await lastReply(editsConv.id)).steps[0].calls[0];
  assert.equal(lowCall.status, 'done');
  assert.equal(lowCall.autoApproved, true);
  assert.ok(decCalls >= 1);

  // the rules answer without the model: a check runs, a deletion asks even in Never ask
  decCalls = 0;
  runCmd('cmd_r', 'git --version');
  await ask(editsConv.id, 'Look');
  assert.equal((await lastReply(editsConv.id)).steps[0].calls[0].autoApproved, true);
  const allConv = await newRun({ agentDir: work, agent: { approval: 'all' } });
  runCmd('cmd_d', 'rm -rf src');
  const runningRm = ask(allConv.id, 'Clean');
  const ridRm = await activeOf(allConv.id);
  await untilAsked(ridRm);
  decide(`${ridRm}/cmd_d`, 'deny');
  await runningRm;
  const dCall = (await lastReply(allConv.id)).steps[0].calls[0];
  assert.deepEqual([dCall.status, dCall.risky], ['denied', true]);
  assert.equal(decCalls, 0);

  // (b) Unclear risk (0.4) in Auto edits still asks for approval
  decCalls = 0;
  riskScore = 0.4;
  runCmd('cmd_b');
  const runningB = ask(editsConv.id, 'Run a script with unclear risk');
  const ridB = await activeOf(editsConv.id);
  await untilAsked(ridB);
  decide(`${ridB}/cmd_b`, 'deny');
  await runningB;
  const midCall = (await lastReply(editsConv.id)).steps[0].calls[0];
  assert.equal(midCall.status, 'denied');
  assert.ok(!midCall.autoApproved);
  assert.ok(decCalls >= 1);

  // (c) Setting off still asks even when risk is low
  setAutoSafeCommands(false);
  decCalls = 0;
  riskScore = 0.05;
  runCmd('cmd_c');
  const runningC = ask(editsConv.id, 'Run with auto-safe disabled');
  const ridC = await activeOf(editsConv.id);
  await untilAsked(ridC);
  decide(`${ridC}/cmd_c`, 'deny');
  await runningC;
  const offCall = (await lastReply(editsConv.id)).steps[0].calls[0];
  assert.equal(offCall.status, 'denied');
  assert.ok(!offCall.autoApproved);
  assert.equal(decCalls, 0);

  // (d) Ask mode still asks and never calls the decision model for that command
  setAutoSafeCommands(true);
  const askConv = await newRun({ agentDir: work, agent: { approval: 'ask' } });
  decCalls = 0;
  riskScore = 0.05;
  runCmd('cmd_d');
  const runningD = ask(askConv.id, 'Run in ask mode');
  const ridD = await activeOf(askConv.id);
  await untilAsked(ridD);
  decide(`${ridD}/cmd_d`, 'deny');
  await runningD;
  const askCall = (await lastReply(askConv.id)).steps[0].calls[0];
  assert.equal(askCall.status, 'denied');
  assert.ok(!askCall.autoApproved);
  assert.equal(decCalls, 0);
});
