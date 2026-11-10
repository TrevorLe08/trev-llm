import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { agentTools, dropOldResults, editText, inDir, psAnd } = await import('../../src/agent/tools.ts');

const work = mkdtempSync(path.join(tmpdir(), 'webgenai-agent-'));
mkdirSync(path.join(work, 'src'));
writeFileSync(path.join(work, 'src', 'main.cpp'), 'int main() {\r\n  return 1;\r\n}\r\n');

// OpenAI-compatible mock answering with a tool call or text, chosen from the request; every request is kept in `seen`.
type Body = { messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[]; tool_choice?: string };
let reply: (b: Body) => { content?: string; call?: { name: string; args: unknown } } = () => ({ content: 'ok' });
const seen: Body[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'small', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const b = JSON.parse(raw) as Body;
    seen.push(b);
    const r = reply(b);
    const delta = r.call ? { role: 'assistant', tool_calls: [{ index: 0, id: `c${seen.length}`, type: 'function', function: { name: r.call.name, arguments: JSON.stringify(r.call.args) } }] } : { role: 'assistant', content: r.content };
    const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', ...c })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: r.call ? 'tool_calls' : 'stop' }] }));
    res.end('data: [DONE]\n\n');
  });
});
mock.listen(0);
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');

const app = express().use(express.json()).use('/conversations', conversations).use('/', chat);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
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
  assert.match(system, /src\/main\.cpp/); // the folder's files are listed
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

test('todo_write echoes the plan as a checklist and says what comes next', async () => {
  const todo = agentTools(work).find(([n]) => n === 'todo_write')![1];
  const r = await todo.run(
    {
      items: [
        { text: 'Read main.cpp', done: true },
        { text: 'Add printf', done: false },
      ],
    },
    new AbortController().signal,
  );
  assert.equal(r.text, '[x] Read main.cpp\n[ ] Add printf\n1 left: do the next one.');
  assert.equal((await todo.run({ items: [] }, new AbortController().signal)).ok, false);
});

test('a long run drops all but the last 3 tool results at once; calls and short runs are untouched', () => {
  const call = (i: number) => ({ role: 'assistant' as const, content: null, tool_calls: [{ id: `c${i}`, type: 'function' as const, function: { name: 'ws_read', arguments: '{}' } }] });
  const long = Array.from({ length: 5 }, (_, i) => [call(i), { role: 'tool' as const, tool_call_id: `c${i}`, content: 'x'.repeat(40_000) }]).flat();
  assert.equal(dropOldResults(long, 131_072), true);
  const contents = long.filter((m) => m.role === 'tool').map((m) => (m.content as string).length);
  assert.deepEqual(
    contents.map((n) => n === 40_000),
    [false, false, true, true, true],
  );
  assert.equal(long.filter((m) => m.role === 'assistant').length, 5); // the calls stay
  const short = [call(0), { role: 'tool' as const, tool_call_id: 'c0', content: 'small' }];
  assert.equal(dropOldResults(short, 131_072), false);
  assert.equal(short[1].content, 'small');
});

test('run_command runs in the working folder, asks per program, and gives the exit code and output', async () => {
  const runCmd = agentTools(work).find(([n]) => n === 'run_command')![1];
  assert.equal(runCmd.approvalKey({ command: 'G++ main.cpp -o m.exe' }), `agent:${work}:run:g++`);
  const r = await runCmd.run({ command: 'node -e "console.log(process.cwd())"' }, new AbortController().signal);
  assert.match(r.text, /^exit code: 0\nstdout:\n/);
  assert.ok(r.text.includes(work), r.text);
  assert.match((await runCmd.run({ command: 'node -e "process.exit(3)"' }, new AbortController().signal)).text, /^exit code: 3/);
  if (process.platform !== 'win32') return; // sh has && of its own
  // Windows PowerShell 5.1 has no &&: the second command runs only when the first worked, with the failing exit code kept
  const and = async (command: string) => (await runCmd.run({ command }, new AbortController().signal)).text;
  assert.match(await and('node -e "console.log(1)" && node -e "console.log(2)"'), /^exit code: 0\nstdout:\n1\r?\n2/);
  const failed = await and('node -e "process.exit(3)" && node -e "console.log(\'ran\')"');
  assert.match(failed, /^exit code: 3/);
  assert.ok(!failed.includes('ran'), failed);
});

test('psAnd turns && outside quotes into a stop on failure, and leaves the rest alone', () => {
  const exit = 'if (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE } else { exit 1 } }';
  assert.equal(psAnd('g++ a.cpp && ./a.exe && echo ok'), `g++ a.cpp\n${exit}\n./a.exe\n${exit}\necho ok`);
  for (const same of ['echo "a && b"', "echo 'a && b'", 'echo "say `"hi`" && go"', 'a && b || c', 'g++ a.cpp; ./a.exe']) assert.equal(psAnd(same), same);
});

test('Undo undoes what the run did (CRLF byte for byte, new files gone) and keeps what the user did after it', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-undo-'));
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
  rmSync(dir, { recursive: true, force: true });
});
