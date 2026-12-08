import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { addNote, notebookSources } = await import('../../src/chat/notebooks.ts');
const { notebookAgentTools, notebookOf } = await import('../../src/agent/notebooks.ts');

const work = mkdtempSync(path.join(tmpdir(), 'webgenai-nbagent-'));
writeFileSync(path.join(work, 'chapter1.md'), '# Pointers\nA pointer holds an address.\n');

// OpenAI-compatible mock: answers each request with `reply`'s tool call; every request is kept in `seen`.
type Body = { messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] };
// (or, with `text`, a plain answer, as nb_ask's own call gets)
let reply: (b: Body) => { name: string; args: unknown } | { text: string } = () => ({ name: 'finish', args: { summary: 'ok' } });
const seen: Body[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'small', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const b = JSON.parse(raw) as Body;
    seen.push(b);
    const c = reply(b);
    const chunk = (x: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', ...x })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if ('text' in c) {
      res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: c.text } }] }));
      res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
      return void res.end('data: [DONE]\n\n');
    }
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: `c${seen.length}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }] } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }));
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

// A notebook the user studies: a note of theirs and a chat with two questions.
run("INSERT INTO notebooks (id, name, created_at, updated_at) VALUES ('nb1aaaaa-0000', 'Learning Cpp', 1, 1)");
addNote('nb1aaaaa-0000', 'Study plan', 'Week 1: pointers\nWeek 2: classes\n', true);
run("INSERT INTO conversations (id, title, notebook_id, leaf_id, created_at, updated_at) VALUES ('chat1234-0000', 'Pointers', 'nb1aaaaa-0000', 'm3', 1, 2)");
for (const [id, parent, role, content] of [
  ['m1', null, 'user', 'What is a pointer?'],
  ['m2', 'm1', 'assistant', 'A variable holding an address.'],
  ['m3', 'm2', 'user', 'And a reference?'],
])
  run('INSERT INTO messages (id, conversation_id, parent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, 1)', id, 'chat1234-0000', parent, role, content);

const tools = (o: Partial<Parameters<typeof notebookAgentTools>[0]> = {}) => new Map(notebookAgentTools({ dir: work, approval: 'ask', mustPlan: false, conversationId: 'c', who: () => ({ provider: {} as never, model: 'm' }), ui: false, ...o }));
const call = (name: string, args: object, o?: Parameters<typeof tools>[0]) =>
  tools(o)
    .get(name)!
    .run(args as never, new AbortController().signal);

test('a run with no folder works on the notebooks: its tools, its prompt, and no snapshot', async () => {
  // no folder and the switch off: still a run, in the app, that reads the notebooks but cannot change them
  const reading = JSON.parse((await post('/conversations', { agent: { notebooks: false } })).text).conversation;
  assert.equal(reading.agent_dir, '');
  seen.length = 0;
  reply = () => ({ name: 'finish', args: { summary: 'x' } });
  await post(`/conversations/${reading.id}/messages`, { providerId: 'lm', model: 'small', content: 'Bài 3.9 trong sách?' });
  const reads = seen[0].tools!.map((t) => t.function.name);
  assert.ok(['nb_overview', 'nb_read', 'nb_search', 'nb_ask'].every((n) => reads.includes(n)), reads.join());
  assert.ok(!['nb_note', 'nb_note_edit', 'nb_tick', 'nb_create', 'nb_studio'].some((n) => reads.includes(n)), reads.join());
  assert.match(String(seen[0].messages[0].content), /You can only read the notebooks/);
  const conv = JSON.parse((await post('/conversations', { agent: { notebooks: true, approval: 'all' } })).text).conversation;
  assert.equal(conv.agent_dir, '');
  seen.length = 0;
  reply = (b) => (b.messages.some((m) => m.role === 'tool') ? { name: 'finish', args: { summary: 'Bạn đang học con trỏ.' } } : { name: 'nb_overview', args: {} });
  await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'small', content: 'Tôi đang học tới đâu?' });
  const names = seen[0].tools!.map((t) => t.function.name);
  assert.ok(names.includes('nb_overview') && names.includes('finish') && names.includes('app_help'));
  assert.ok(!names.includes('ws_read')); // no folder: no file tools
  assert.ok(names.includes('nb_add_source') && names.includes('nb_find_sources')); // web pages need no folder
  assert.match(String(seen[0].messages[0].content), /in this app \(there is no folder/);
  const overview = String(seen[1].messages.find((m) => m.role === 'tool')!.content);
  assert.match(overview, /## Learning Cpp \(id nb1aaaaa\)/);
  assert.match(overview, /chat chat1234 "Pointers" .* 2 questions, latest: "What is a pointer\?" \/ "And a reference\?"/);
  assert.ok(!existsSync(path.join(dataDir, 'agent-git', conv.id)));
  const list = await (await fetch(`${base}/conversations`)).json();
  assert.equal(list.find((c: { id: string }) => c.id === conv.id).agent_dir, '');
});

test('notebook tools: read, write notes (the old text kept), tick, add a source, and what asks first', async () => {
  assert.match((await call('nb_read', { chat: 'chat1234' })).text, /\[1\] User: What is a pointer\?\n\n\[2\] AI: A variable/);
  assert.match((await call('nb_read', { notebook: 'learning cpp', source: 'Study plan' })).text, /Week 2: classes/);
  assert.throws(() => notebookOf('Physics'), /No notebook "Physics"\. Notebooks: Learning Cpp/);
  assert.equal(notebookOf('Learning Cpp 🥶').name, 'Learning Cpp'); // an emoji the model added

  assert.match((await call('nb_note', { notebook: 'Learning Cpp', name: 'Roadmap', content: 'Next: templates' })).text, /Added the note "Roadmap" .* unticked/);
  // a note of that name: never written over unless replace says so (a model "adding more" wiped a note)
  const kept = await call('nb_note', { notebook: 'Learning Cpp', name: 'Study plan', content: 'Only the new part' });
  assert.equal(kept.ok, false);
  assert.match(kept.text, /already has a note "Study plan". To add to its end: nb_note with append: true/);
  assert.match((await call('nb_read', { notebook: 'Learning Cpp', source: 'Study plan' })).text, /Week 2: classes/);
  assert.match((await call('nb_note', { notebook: 'Learning Cpp', name: 'Study plan', content: 'All new', replace: true })).text, /Replaced the text/);
  assert.match((await call('nb_note_edit', { notebook: 'Learning Cpp', note: 'Roadmap', old_str: 'templates', new_str: 'STL' })).text, /Edited the note "Roadmap"/);
  // append: more at the end of a note (the Mistakes note grows quiz by quiz), or a new note
  assert.match((await call('nb_note', { notebook: 'Learning Cpp', name: 'Mistakes', content: '- Q1', append: true })).text, /Added the note "Mistakes"/);
  assert.match((await call('nb_note', { notebook: 'Learning Cpp', title: 'Mistakes', content: '- Q2', append: true })).text, /Added to the end of the note "Mistakes"/);
  assert.match((await call('nb_read', { notebook: 'Learning Cpp', source: 'Mistakes' })).text, /- Q1\n\n- Q2/);
  const notes = notebookSources('nb1aaaaa-0000');
  assert.deepEqual(
    notes.map((s) => [s.name, s.text, s.selected]),
    [
      ['Mistakes', '- Q1\n\n- Q2\n', 0],
      ['Roadmap', 'Next: STL', 0],
      ['Study plan', 'All new', 1],
    ],
  );
  const plan = notes.find((s) => s.name === 'Study plan')!;
  assert.equal(readdirSync(path.join(dataDir, 'note-history', plan.id)).length, 1); // its old text is kept, for its History

  assert.match((await call('nb_tick', { notebook: 'Learning Cpp', sources: ['Roadmap'], ticked: true })).text, /Ticked in Learning Cpp: Roadmap/);
  assert.match((await call('nb_add_source', { notebook: 'Learning Cpp', path: 'chapter1.md' })).text, /Added chapter1\.md to Learning Cpp/);
  assert.equal(notebookSources('nb1aaaaa-0000').find((s) => s.name === 'chapter1.md')?.text, '# Pointers\nA pointer holds an address.\n');
  await assert.rejects(call('nb_add_source', { notebook: 'Learning Cpp', path: '../x.md' }), /outside the working folder/);
  // a web page by its url (read as the Sources panel's import does: routes web-research.test.ts); a bad one is refused
  assert.match((await call('nb_add_source', { notebook: 'Learning Cpp', url: 'file:///etc/passwd' })).text, /Not a web address/);
  assert.match((await call('nb_add_source', { notebook: 'Learning Cpp', url: 'http://127.0.0.1:1/x' })).text, /Nothing added\.\nhttp:\/\/127\.0\.0\.1:1\/x: /); // a private address is not read
  assert.match((await call('nb_add_source', { notebook: 'Learning Cpp', urls: ['https://a.example/1', 'ftp://b'] })).text, /Not a web address: ftp:\/\/b/);
  assert.match((await call('nb_add_source', { notebook: 'Learning Cpp' })).text, /Give urls .* or path/);
  assert.match((await call('nb_create', { name: 'learning cpp' })).text, /already exists/);

  // ask mode asks before every change, edits mode only before a Studio item, all mode never; plan first asks for every change
  const key = (approval: 'ask' | 'edits' | 'all', name: string) => tools({ approval }).get(name)!.approvalKey({});
  assert.deepEqual([key('ask', 'nb_note'), key('edits', 'nb_note'), key('all', 'nb_note')], ['agent:notebooks:write', null, null]);
  assert.deepEqual([key('edits', 'nb_studio'), key('all', 'nb_studio'), key('ask', 'nb_overview')], ['agent:notebooks:studio', null, null]);
  // nb_studio offers every choice of the Studio dialog (all of StudioOptions but ui, which follows the chat)
  const { StudioOptions } = await import('../../src/chat/studio.ts');
  const offered = Object.keys((tools().get('nb_studio')!.def as unknown as { function: { parameters: { properties: object } } }).function.parameters.properties);
  for (const k of Object.keys(StudioOptions.shape).filter((k) => k !== 'ui')) assert.ok(offered.includes(k), k);
  assert.deepEqual([tools({ approval: 'all', mustPlan: true }).get('nb_note')!.approvalKey({}), tools({ approval: 'all', mustPlan: true }).get('nb_studio')!.approvalKey({})], ['plan-first:agent:notebooks:write', 'plan-first:agent:notebooks:studio']);
});

test('a long source: its map from the summaries, reading by page, and searching only in it', async () => {
  // what the test above leaves (a note and a second source), made here when it did not run
  const has = (name: string) => notebookSources('nb1aaaaa-0000').some((s) => s.name === name);
  if (!has('Roadmap')) addNote('nb1aaaaa-0000', 'Roadmap', 'Next: STL', false);
  if (!has('chapter1.md')) await call('nb_add_source', { notebook: 'Learning Cpp', path: 'chapter1.md' });
  const pages = ['Pointers hold addresses. ', 'Classes bundle data and methods. ', 'Virtual functions dispatch at run time. '].map((p) => p.repeat(40));
  writeFileSync(path.join(work, 'book.md'), pages.join(''));
  await call('nb_add_source', { notebook: 'Learning Cpp', path: 'book.md' });
  const book = notebookSources('nb1aaaaa-0000').find((s) => s.name === 'book.md')!;
  const starts = [0, pages[0].length, pages[0].length + pages[1].length];
  run('INSERT INTO attachment_pages (attachment_id, starts) VALUES (?, ?)', book.id, JSON.stringify(starts));

  // no summaries yet: no map, and what to do instead
  assert.match((await call('nb_read', { notebook: 'Learning Cpp', source: 'book.md', outline: true })).text, /3 pages\. It has no summaries yet, so no map: find what you need with nb_search/);
  run("INSERT INTO summary_jobs (attachment_id, status, provider_id, model, text_len, created_at, updated_at) VALUES (?, 'done', 'lm', 'small', ?, 1, 1)", book.id, book.text!.length);
  pages.forEach((p, i) => run('INSERT INTO source_summaries VALUES (?, 0, ?, ?, ?, ?, ?, ?)', book.id, i, starts[i], starts[i] + p.length, i + 1, i + 1, `Part ${i + 1}: ${p.slice(0, 20)}`));
  run('INSERT INTO source_summaries VALUES (?, 1, 0, 0, ?, 1, 3, ?)', book.id, book.text!.length, 'A short C++ book.');
  const map = (await call('nb_read', { notebook: 'Learning Cpp', source: 'book.md', outline: true })).text;
  assert.match(map, /About: A short C\+\+ book\.\nParts \(3\):\n- page 1 \(offset 0\): Part 1: Pointers hold/);
  assert.ok(map.includes(`- page 3 (offset ${starts[2]}): Part 3: Virtual`));
  assert.match((await call('nb_overview', { notebook: 'Learning Cpp' })).text, /book\.md \(~[\d.]+k tokens, summarized\)/);

  // by page: from where that page starts
  const p3 = (await call('nb_read', { notebook: 'Learning Cpp', source: 'book.md', page: 3 })).text;
  assert.ok(p3.startsWith(`book.md, characters ${starts[2]}-${book.text!.length} of ${book.text!.length}, page 3; cite each part with its [n]:\n[1] page 3\nVirtual functions`), p3.slice(0, 120));
  assert.match((await call('nb_read', { notebook: 'Learning Cpp', source: 'book.md', page: 9 })).text, /has 3 pages/);
  assert.match((await call('nb_read', { notebook: 'Learning Cpp', source: 'Roadmap', page: 2 })).text, /has no pages/);

  // only in one source ("Pointers" is in chapter1.md too)
  assert.match((await call('nb_search', { notebook: 'Learning Cpp', query: 'Pointers' })).text, /chapter1\.md/);
  const hits = (await call('nb_search', { notebook: 'Learning Cpp', query: 'Pointers', source: 'book.md' })).text;
  assert.match(hits, /book\.md/);
  assert.doesNotMatch(hits, /chapter1\.md|Study plan/);

  // one run's citations: a [n] per page read, numbers going on through a search, each with its notebook
  const cites: import('../../src/chat/notebooks.ts').Cite[] = [];
  const run1 = tools({ cites });
  const use = async (name: string, args: object) => (await run1.get(name)!.run(args as never, new AbortController().signal)).text;
  assert.match(await use('nb_read', { notebook: 'Learning Cpp', source: 'book.md' }), /\[1\] page 1\nPointers hold[\s\S]*\n\[2\] page 2\nClasses[\s\S]*\n\[3\] page 3\nVirtual/);
  assert.deepEqual(cites.map((c) => [c.page, c.start, c.notebook]), starts.map((at, i) => [i + 1, at, 'nb1aaaaa-0000']));
  assert.match(await use('nb_search', { notebook: 'Learning Cpp', query: 'Classes', source: 'book.md' }), /^\[4\] book\.md, page 2/);
  assert.equal(cites[3].page, 2);
});

test('a note the agent wrote is checked against the sources before finish, once; not the study plan or an append', async () => {
  const { agentTools } = await import('../../src/agent/tools.ts');
  writeFileSync(path.join(work, 'ptr.md'), 'A pointer holds the address of another variable.');
  await call('nb_add_source', { notebook: 'Learning Cpp', path: 'ptr.md' });
  const check = { note: '' };
  const all = new Map([...agentTools(null, 'all', false, check), ...notebookAgentTools({ dir: work, approval: 'all', mustPlan: false, conversationId: 'c', who: () => ({ provider: {} as never, model: 'm' }), ui: false, check })]);
  const use = (name: string, args: object) => all.get(name)!.run(args as never, new AbortController().signal);

  await use('nb_note', { notebook: 'Learning Cpp', name: 'Study plan', content: '- [ ] pointers' });
  await use('nb_note', { notebook: 'Learning Cpp', name: 'Quiz mistakes', content: '- Q1', append: true });
  assert.equal(check.note, ''); // a plan and a log: nothing to check
  await use('nb_note', { notebook: 'Learning Cpp', name: 'Pointers', content: 'A pointer holds a value.' });
  await use('nb_read', { notebook: 'Learning Cpp', source: 'Pointers' }); // reading the note itself checks nothing
  const sent = await use('finish', { summary: 'Done.' });
  assert.deepEqual([sent.ok, /wrote the note "Pointers"/.test(sent.text)], [false, true]);
  await use('nb_read', { notebook: 'Learning Cpp', source: 'ptr.md' });
  assert.equal(check.note, '');
  await use('nb_note_edit', { notebook: 'Learning Cpp', note: 'Pointers', old_str: 'a value', new_str: 'an address' });
  assert.equal((await use('finish', { summary: 'Done.' })).ok, true); // sent back once only
});

test('nb_ask: the notebook answers from its ticked sources alone, its citations checked and listed; a Studio item with nb_read', async () => {
  addNote('nb1aaaaa-0000', 'Pointer basics', 'A pointer holds the address of another variable. Dereferencing it with * reads that variable.', true);
  const lm = get<import('../../src/core/db.ts').ProviderRow>("SELECT * FROM providers WHERE id = 'lm'")!;
  const who = () => ({ provider: lm, model: 'small' });
  reply = () => ({ text: 'A pointer holds the address of another variable [1]. Smart pointers are not covered [9].' });
  const r = await call('nb_ask', { notebook: 'Learning Cpp', question: 'What does a pointer hold?' }, { who });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /"Learning Cpp" answers[\s\S]*address of another variable \[1\][\s\S]*Sources:\n\[1\] \S+/); // passage 1 named, with its page
  assert.match(r.text, /unchecked: \[9\]/); // a number that was not one of its passages
  // its own call: the passages with the question, and no general knowledge to fall back on
  const asked = seen.at(-1)!;
  assert.equal(asked.tools, undefined);
  assert.match(String(asked.messages[0].content), /You have no tools in it[\s\S]*do not answer that part from general knowledge/);
  assert.match(String(asked.messages[1].content), /Found in the notebook's sources[\s\S]*\[1\] \S+[^\n]*\n[^\n]*[Pp]ointer[\s\S]*\[The question\]\nWhat does a pointer hold\?/);
  // nothing ticked: nothing to answer from, and no call made
  run("INSERT INTO notebooks (id, name, created_at, updated_at) VALUES ('nb2bbbbb-0000', 'Empty one', 1, 1)");
  const before = seen.length;
  assert.match((await call('nb_ask', { notebook: 'Empty one', question: 'x?' }, { who })).text, /No source of "Empty one" is ticked/);
  assert.equal(seen.length, before);
  // a Studio item read whole, its quotes left out; one still being made says so
  const quiz = { title: 'Pointers quiz', questions: [{ question: 'What does * do?', options: ['reads', 'adds'], answer: 0, source: 'Pointer basics', quote: 'Dereferencing it with * reads that variable', verified: true }] };
  run("INSERT INTO studio_outputs (id, notebook_id, kind, title, status, content, provider_id, model, created_at, updated_at) VALUES ('q1', 'nb1aaaaa-0000', 'quiz', 'Pointers quiz', 'done', ?, 'lm', 'small', 1, 1)", JSON.stringify(quiz));
  run("INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, created_at, updated_at) VALUES ('q2', 'nb1aaaaa-0000', 'summary', 'Summary', 'running', 'lm', 'small', 2, 2)");
  const read = await call('nb_read', { notebook: 'Learning Cpp', item: 'pointers quiz' });
  assert.match(read.text, /Quiz "Pointers quiz"[\s\S]*"question":"What does \* do\?"[\s\S]*"answer":0/);
  assert.doesNotMatch(read.text, /"quote"/);
  assert.match((await call('nb_read', { notebook: 'Learning Cpp', item: 'Summary' })).text, /has no content: it is running/);
  // both only read, so a run without the My notebooks switch has them
  assert.ok(tools({ write: false }).has('nb_ask') && tools({ write: false }).has('nb_read'));
  assert.equal((await call('nb_read', { notebook: 'Learning Cpp' })).ok, false); // nothing named to read
});

test("an agent's answer keeps what it cited from the notebooks, so its [n] open the passage", async () => {
  const conv = JSON.parse((await post('/conversations', { agent: { notebooks: false } })).text).conversation;
  reply = (b) => (b.messages.some((m) => m.role === 'tool') ? { name: 'finish', args: { summary: 'Week 1 is pointers [1].' } } : { name: 'nb_read', args: { notebook: 'Learning Cpp', source: 'Study plan' } });
  await post(`/conversations/${conv.id}/messages`, { providerId: 'lm', model: 'small', content: 'What is week 1?' });
  const msgs = (await (await fetch(`${base}/conversations/${conv.id}`)).json()).messages;
  const cites = msgs.at(-1).stats.sources.cites;
  assert.deepEqual([cites[1].name, cites[1].notebook], ['Study plan', 'nb1aaaaa-0000']);
});
