import assert from 'node:assert/strict';
import { once } from 'node:events';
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
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { checkCites, flagSuspectCites, keepNoteVersion, notebookContext, notebookTools, passageBudget, splitReadParts } = await import('../../src/chat/notebooks.ts');
const { stopStudio, studioTool } = await import('../../src/chat/studio.ts');
type ProviderRow = import('../../src/core/db.ts').ProviderRow;
type StudioOutputRow = import('../../src/core/db.ts').StudioOutputRow;

// OpenAI-compatible mock: answers "ok" and keeps every request.
let answer = 'ok'; // what the mock model writes
const seen: { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[]; tool_choice?: string }[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    seen.push(JSON.parse(raw));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: answer } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.write(chunk({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 1 } }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');

const app = express().use(express.json()).use('/notebooks', notebooks).use('/projects', projects).use('/conversations', conversations).use('/', chat);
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
  r = (await call('PATCH', `/notebooks/${id}/sources`, { selected: false })).data as View;
  assert.deepEqual(r.sources.map((s) => s.selected), [false, false, false]);
  r = (await call('PATCH', `/notebooks/${id}/sources`, { selected: true })).data as View;
  assert.deepEqual(r.sources.map((s) => s.selected), [true, true, true]);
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

test("a notebook chat reads only the selected sources: the passages matching the question, and searches the rest", async () => {
  const id = ((await call('POST', '/notebooks', { name: 'Study' })).data as View).notebook.id;
  file('a', 'integrals.md', 'Tích phân là phép toán ngược của đạo hàm.');
  file('b', 'secret.md', 'This one is left out.');
  file('c', 'long.md', `Chương 2 Đạo hàm\n${'Đạo hàm đo tốc độ thay đổi. '.repeat(400)}`);
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  await call('PATCH', `/notebooks/${id}/sources/b`, { selected: false });

  const plan = (await notebookContext(id, 100_000, ['tích phân là gì?'])).text;
  assert.match(plan, /notebook "Study"[\s\S]*Sources \(2\):\n- integrals\.md[\s\S]*\[1\] integrals\.md\nTích phân/);
  assert.doesNotMatch(plan, /--- Source:/); // never whole
  assert.doesNotMatch(plan, /secret|left out/);

  const tools = new Map(notebookTools(id));
  const found = await tools.get('source_search')!.run({ query: 'dao ham toc do' }, new AbortController().signal);
  assert.match(found.text, /^\[1\] long\.md · Chương 2 Đạo hàm \(source_read offset \d+\)/);
  assert.equal((await tools.get('source_search')!.run({ query: 'left out' }, new AbortController().signal)).text, 'No matches.'); // not selected
  assert.match((await tools.get('source_read')!.run({ name: 'integrals.md' }, new AbortController().signal)).text, /^\[\d+\] integrals\.md \(cite it as \[\d+\]\)\nTích phân/);
  assert.equal((await tools.get('source_read')!.run({ name: 'secret.md' }, new AbortController().signal)).ok, false);

  // "Save this as notes": a note in the notebook, unticked, its [n] named at the end; never a file to download
  const cites = [{ name: 'integrals.md', page: 3 }] as never[];
  const [, note] = notebookTools(id, cites).find(([n]) => n === 'notebook_create_note')!;
  assert.match((await note.run({ name: 'integrals.md', content: 'Tích phân [1], không [9].' }, new AbortController().signal)).text, /Saved the note "integrals\.md \(2\)"/);
  const saved = (await call('GET', `/notebooks/${id}`)).data.sources.find((s: { name: string }) => s.name === 'integrals.md (2)');
  assert.deepEqual([saved.note, saved.selected], [true, false]);
  assert.equal(get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', saved.id)!.text, 'Tích phân [1], không [9].\n\n## Sources\n\n- [1] integrals.md, p. 3\n');
  await call('DELETE', `/notebooks/${id}/sources/${saved.id}`);

  // Through a real reply: the system prompt carries the notebook, the tools are the source tools, nothing of projects.
  const conv = (await call('POST', '/conversations', { notebookId: id })).data.conversation;
  assert.equal(conv.notebook_id, id);
  seen.length = 0;
  const res = await fetch(`${base}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content: 'Tích phân là gì?' }) });
  await res.text();
  assert.equal(res.status, 200);
  // the notebook and its rules in the system prompt; the passages found go with the message, after the chat so far
  assert.match(String(seen[0].messages[0].content), /notebook "Study"[\s\S]*Sources \(2\):/);
  assert.doesNotMatch(String(seen[0].messages[0].content), /\[1\] integrals\.md/);
  assert.match(String(seen[0].messages.at(-1)!.content), /^\[Found in the notebook's sources[\s\S]*\[1\] integrals\.md\nTích phân[\s\S]*\[The user's message\]\nTích phân là gì\?$/);
  assert.doesNotMatch(String(seen[0].messages[0].content), /left out/);
  assert.match(String(seen[0].messages[0].content), /```ui code block/);
  assert.match(String(seen[0].messages[0].content), /In this notebook, draw a ```ui block only by the rules above/);
  // teaching and solving stay prose: models put whole lectures in text blocks and tabs
  assert.match(String(seen[0].messages[0].content), /Explaining stays prose[\s\S]*never just wraps your text/);
  assert.match(String(seen[0].messages[0].content), /call it with a real tool call/); // tools are offered: the rule that keeps small models from writing the call as text
  assert.deepEqual(seen[0].tools?.map((t) => t.function.name).sort(), ['notebook_create_note', 'notebook_find_sources', 'source_clip', 'source_read', 'source_search', 'source_view_page', 'studio_create', 'tool_schema', 'ui_format']);
  assert.equal(seen[0].tool_choice, undefined);

  // Search first: no passages with the message, and the first round must call a tool
  seen.length = 0;
  const first = await fetch(`${base}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content: 'Tích phân là gì?', searchFirst: true }) });
  await first.text();
  const asked = seen.find((b) => b.tools)!;
  assert.equal(asked.tool_choice, 'required');
  assert.doesNotMatch(JSON.stringify(asked.messages), /\[1\] integrals\.md/);
  assert.match(String(asked.messages.at(-1)!.content), /no passages come with the message: you search the sources yourself[\s\S]*Tích phân là gì\?$/);

  // "Make me flashcards on chapter 2" in the chat: the AI starts them in Studio, counted in this chat
  const signal = new AbortController().signal;
  const provider = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', 'lm')!;
  const [, studio] = studioTool(id, conv.id, () => ({ provider, model: 'main' }), false);
  assert.match((await studio.run({ kind: 'movie' }, signal)).text, /Unknown kind "movie"/);
  assert.match((await studio.run({ kind: 'quiz', style: 'talk' }, signal)).text, /style and speakers are for a podcast only/);
  assert.match((await studio.run({ kind: 'quiz', voices: ['Kore'] }, signal)).text, /voices are for a podcast or a video only/);
  assert.match((await studio.run({ kind: 'interactive' }, signal)).text, /Unknown kind/); // gone: reports hold ```ui blocks
  assert.match((await studio.run({ kind: 'flashcards', topic: 'chương 2', difficulty: 'hard', count: '', thinking: 'medium' }, signal)).text, /^Started Flashcards in Studio \(item \S+, notebook \S+\)/); // the chat shows the item from these ids
  const made = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE notebook_id = ?', id)!;
  stopStudio(made.id); // the mock answers "ok", not cards
  assert.deepEqual([made.kind, made.conversation_id, made.model, JSON.parse(made.options)], ['flashcards', conv.id, 'main', { topic: 'chương 2', difficulty: 'hard', thinking: 'medium' }]);
  run('DELETE FROM studio_outputs WHERE id = ?', made.id);

  // every choice of the dialog: an Extend mode quiz (thinking medium, as the dialog sets it) from a source not ticked
  assert.match((await studio.run({ kind: 'quiz', extend: true, sources: ['Secret.md'], count: 'fewer' }, signal)).text, /^Started Quiz/);
  const extended = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE notebook_id = ?', id)!;
  stopStudio(extended.id);
  const secret = (await call('GET', `/notebooks/${id}`)).data.sources.find((s: { name: string }) => s.name === 'secret.md').id;
  assert.deepEqual(JSON.parse(extended.options), { count: 'fewer', thinking: 'medium', extend: true, questionTypes: ['single', 'multi'], sources: [secret] }); // the dialog's default types
  run('DELETE FROM studio_outputs WHERE id = ?', extended.id);
  // fill in the blanks, as asked: the kinds given are kept
  assert.match((await studio.run({ kind: 'quiz', questionTypes: ['cloze', 'match'] }, signal)).text, /^Started Quiz/);
  const cloze = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE notebook_id = ?', id)!;
  stopStudio(cloze.id);
  assert.deepEqual(JSON.parse(cloze.options).questionTypes, ['cloze', 'match']);
  run('DELETE FROM studio_outputs WHERE id = ?', cloze.id);

  // a finished deck or infographic takes another style in the app (drawn anew there); a video's frames are already filmed
  const put = (oid: string, kind: string) => run("INSERT INTO studio_outputs (id, notebook_id, kind, title, status, content, provider_id, model, created_at, updated_at) VALUES (?, ?, ?, 'T', 'done', ?, 'lm', 'main', 1, 1)", oid, id, kind, JSON.stringify({ title: 'T', style: 'classic', slides: [] }));
  put('d1', 'slides');
  put('i1', 'infographic');
  put('v1', 'video');
  const restyle = (oid: string, style: string) => call('PATCH', `/notebooks/${id}/studio/${oid}`, { style });
  assert.equal(((await restyle('d1', 'pastel')).data as { id: string; content: { style: string; slides: unknown[] } }[]).find((x) => x.id === 'd1')?.content.style, 'pastel');
  assert.deepEqual(JSON.parse(get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', 'd1')!.content!), { title: 'T', style: 'pastel', slides: [] });
  assert.equal(JSON.parse(get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', (await restyle('i1', 'chalk'), 'i1'))!.content!).style, 'chalk');
  assert.equal((await restyle('d1', 'dashboard')).status, 400); // an old poster style, not a deck's look
  assert.equal((await restyle('i1', 'glass')).status, 400);
  assert.match((await restyle('v1', 'glass')).data.error, /Only a slide deck or an infographic/);

  // Revise: one slide written again by the deck's model, its picture kept, the rest untouched; Undo puts it back
  const slide = (title: string, extra = {}) => ({ title, bullets: ['a point'], notes: 'say it', ...extra });
  run('UPDATE studio_outputs SET content = ? WHERE id = ?', JSON.stringify({ title: 'T', slides: [slide('One', { image: 'a heart', picture: 'png' }), slide('Two')] }), 'd1');
  const revise = (oid: string, b: object) => call('POST', `/notebooks/${id}/studio/${oid}/revise`, b);
  seen.length = 0;
  answer = JSON.stringify({ markdown: '## Shorter one\n- short\nNote: the new words' });
  const deckOf = () => JSON.parse(get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', 'd1')!.content!) as { slides: { title: string; picture?: string; image?: string; notes: string }[]; undo?: { index: number } };
  assert.equal((await revise('d1', { slide: 0, instruction: 'make it shorter' })).status, 200);
  assert.deepEqual(deckOf().slides.map((s) => [s.title, s.notes, s.picture, s.image]), [['Shorter one', 'the new words', 'png', 'a heart'], ['Two', 'say it', undefined, undefined]]);
  assert.equal(deckOf().undo?.index, 0);
  assert.match(String(seen[0].messages[1].content), /--- Source[\s\S]*slide 2 of the slide deck "T"[\s\S]*"title":"One"[\s\S]*as the user asks: make it shorter/);
  assert.doesNotMatch(String(seen[0].messages[1].content), /a heart/); // the picture is not the model's to change
  assert.equal(seen[0].model, 'main');
  assert.equal((await revise('d1', { undo: true })).status, 200);
  assert.deepEqual([deckOf().slides[0].title, deckOf().undo], ['One', undefined]);
  assert.equal((await revise('d1', { undo: true })).status, 400); // once only
  // two slides back, twice: refused, the deck as it was
  answer = JSON.stringify({ markdown: '## A\n- x\nNote: y\n\n## B\n- x\nNote: y' });
  const bad = await revise('d1', { slide: 1, instruction: 'split it' });
  assert.equal(bad.status, 502);
  assert.match(bad.data.error, /write exactly one/);
  assert.equal(deckOf().slides[1].title, 'Two');
  answer = 'ok';
  assert.equal((await revise('d1', { slide: 5, instruction: 'x' })).status, 404);
  assert.equal((await revise('i1', { slide: 0, instruction: 'x' })).status, 400);
  assert.equal((await revise('d1', { slide: 0, instruction: ' ' })).status, 400);
  run("DELETE FROM studio_outputs WHERE id IN ('d1', 'i1', 'v1')");
  assert.match((await studio.run({ kind: 'flashcards', extend: true }, signal)).text, /extend is for a quiz only/);
  assert.match((await studio.run({ kind: 'slides', count: 'brief' }, signal)).text, /count brief is for a video only/);
  assert.match((await studio.run({ kind: 'video', deckFormat: 'detailed' }, signal)).text, /deckFormat is for slides only/);
  assert.match((await studio.run({ kind: 'quiz', extras: ['faq'] }, signal)).text, /extras is for a studyguide only/);
  assert.match((await studio.run({ kind: 'quiz', sources: ['nope.md'] }, signal)).text, /No source "nope\.md"\. Sources: .*integrals\.md/);

  const list = (await call('GET', '/conversations')).data as { id: string; notebook_id: string | null }[];
  assert.equal(list.find((c) => c.id === conv.id)?.notebook_id, id);
  file('att', 'x.md', 'x');
  const sent = await fetch(`${base}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content: 'hi', attachmentIds: ['att'] }) });
  assert.match((await sent.json()).error, /add the file as a source/);
  const p = (await call('POST', '/projects', { name: 'Q' })).data.project.id;
  assert.match((await call('PATCH', `/conversations/${conv.id}`, { projectId: p })).data.error, /stays in that notebook/);
  assert.equal((await call('POST', '/conversations', { notebookId: id, projectId: p })).status, 400);
  assert.equal((await call('POST', '/conversations', { notebookId: 'nope' })).status, 404);
  assert.match((await notebookContext(((await call('POST', '/notebooks', { name: 'Empty' })).data as View).notebook.id, 1000)).text, /No source is selected yet/);
});

test('the passages matching the question, within the budget, each once', async () => {
  const topics = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'theta', 'kappa', 'lambda', 'sigma', 'omega', 'bộ nhớ đệm'];
  const text = topics.map((t, i) => `Mục ${i + 1}. Chủ đề ${t}\n${`Phần này nói về ${t} và cách dùng ${t}. `.repeat(35)}`).join('\n\n');
  file('big', 'book.md', text);
  const id = ((await call('POST', '/notebooks', { name: 'Big' })).data as View).notebook.id;
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'big' }] });
  assert.deepEqual([1000, 4096, 16_000, 100_000].map(passageBudget), [1000, 1500, 4000, 8000]);

  const plan = await notebookContext(id, 4096, ['bo nho dem dung the nao']);
  assert.ok(plan.sources!.tokens <= 1500 && plan.sources!.passages! >= 1, JSON.stringify(plan.sources));
  assert.doesNotMatch(plan.text, /--- Source:/);
  assert.match(plan.text, /^\[1\] book\.md · Mục 12\. Chủ đề bộ nhớ đệm$/m);
  const bodies = plan.text.split(/^\[\d+\] .*$/m).slice(1);
  assert.equal(new Set(bodies).size, bodies.length);
  // a follow-up with nothing to match still gets the passages of the question before it, and each passage once
  const follow = await notebookContext(id, 16_000, ['còn cái kia?', 'omega']);
  assert.match(follow.text, /Chủ đề omega/);
  assert.ok(follow.sources!.tokens <= 1000); // the earlier question only tops up a quarter of 4000
  const heads = follow.text.match(/^\[\d+\] .*$/gm)!;
  assert.equal(heads.length, follow.sources!.passages);
  assert.match((await notebookContext(id, 4096, ['xyzzy'])).text, /No passage of the sources matched/);
  assert.match(follow.text, /sources do not cover the question[^]*begin your answer with one short line/); // a question they do not cover is flagged up front

  // a real reply records what it sent from the sources
  const conv = (await call('POST', '/conversations', { notebookId: id })).data.conversation.id;
  seen.length = 0;
  await (await fetch(`${base}/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content: 'Kể về sigma' }) })).text();
  assert.match(String(seen[0].messages.at(-1)!.content), /Chủ đề sigma/);
  const stats = JSON.parse(get<{ stats_json: string }>("SELECT stats_json FROM messages WHERE conversation_id = ? AND role = 'assistant'", conv)!.stats_json);
  assert.ok(stats.sources.passages >= 1);
});

test('citations: [n] checked against the passages the reply was given, tools numbered on, bad ones reported', async () => {
  const c = (name: string) => ({ attachment_id: 'x', name, page: 3, heading: '', start: 0, length: 10 });
  const cites = [c('a'), c('b'), c('c')];
  assert.deepEqual(checkCites('Có hai loại [1][3], và [2, 3]. Thêm [7] nữa.', cites), { cites: { 1: cites[0], 2: cites[1], 3: cites[2] }, bad: [7] });
  assert.deepEqual(checkCites('Không trích dẫn gì.', cites), { cites: {}, bad: [] });
  // inside a ```ui block only its strings cite: its data arrays and code are no citations
  const ui = '```ui\n{"type":"chart","labels":["a [2]"],"series":[{"name":"x","values":[3, 5]}],"note":"`a[0]` theo [1]"}\n```';
  assert.deepEqual(checkCites(ui, cites), { cites: { 1: cites[0], 2: cites[1] }, bad: [] });
  assert.deepEqual(checkCites('`a[0]` and\n```\nb[9]\n```\n[link](http://x) [2](http://y)', cites), { cites: {}, bad: [] }); // code and links are no citations
  assert.deepEqual(checkCites('[1]', []), { cites: {}, bad: [1] });

  file('cite', 'cite.md', `Mục 1. Bộ nhớ\n${'Bộ nhớ RAM lưu dữ liệu tạm. '.repeat(80)}\n\nMục 2. Ổ cứng\n${'Ổ cứng lưu dữ liệu lâu dài. '.repeat(80)}`);
  const id = ((await call('POST', '/notebooks', { name: 'Cites' })).data as View).notebook.id;
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'cite' }] });
  const reg: Parameters<typeof checkCites>[1] = [];
  const plan = await notebookContext(id, 100_000, ['bộ nhớ RAM'], reg);
  assert.equal(reg.length, plan.sources!.passages);
  assert.match(plan.text, /with its number in square brackets/);
  const tools = new Map(notebookTools(id, reg));
  const found = await tools.get('source_search')!.run({ query: 'ổ cứng' }, new AbortController().signal);
  assert.ok(found.text.startsWith(`[${plan.sources!.passages + 1}] cite.md`), found.text.slice(0, 40)); // numbered on
  const beforeRead = reg.length;
  const read = await tools.get('source_read')!.run({ name: 'cite.md', offset: 7 }, new AbortController().signal);
  assert.ok(reg.length > beforeRead + 1, `expected split source_read parts, got ${reg.length - beforeRead}`);
  assert.match(read.text, new RegExp(`^cite\\.md, characters 7-.*cite each part with its \\[n\\]:\\n\\[${beforeRead + 1}\\]`));
  assert.deepEqual([reg[beforeRead].start, reg[beforeRead].name], [7, 'cite.md']);
  assert.ok(reg.slice(beforeRead).some((c) => c.heading.includes('Ổ cứng')));

  // through a real reply: what the answer cited goes with the message, a made-up number is reported
  const conv = (await call('POST', '/conversations', { notebookId: id })).data.conversation.id;
  answer = 'RAM lưu dữ liệu tạm [1], còn [42] thì không có.';
  await (await fetch(`${base}/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'main', content: 'Bộ nhớ RAM là gì?' }) })).text();
  answer = 'ok';
  const stats = JSON.parse(get<{ stats_json: string }>("SELECT stats_json FROM messages WHERE conversation_id = ? AND role = 'assistant'", conv)!.stats_json);
  assert.deepEqual(Object.keys(stats.sources.cites), ['1']);
  assert.equal(stats.sources.cites[1].name, 'cite.md');
  assert.deepEqual(stats.sources.bad, [42]);

  // the PDF route serves only PDF sources of this notebook
  assert.equal((await fetch(`${base}/notebooks/${id}/sources/cite/file`)).status, 404);
});

test('splitReadParts splits PDFs by page and non-PDF docs by ~2k sections, and flagSuspectCites catches mismatched numbers', () => {
  const pdf = 'Page 1 ENIAC vacuum tubes.\nPage 2 Transistor IBM 7094.\nPage 3 Cache memory bus.';
  const starts = [0, pdf.indexOf('Page 2'), pdf.indexOf('Page 3')];
  const pdfParts = splitReadParts(pdf, 0, pdf.length, starts);
  assert.deepEqual(
    pdfParts.map((p) => p.page),
    [1, 2, 3],
  );

  const longDoc = `Phần I. Thuốc kháng sinh\n${'Amoxicillin nhóm beta-lactam điều trị nhiễm khuẩn hô hấp. '.repeat(35)}\n\nPhần II. Thuốc giảm đau\n${'Paracetamol hạ sốt giảm đau thận trọng liều cao gây hại gan. '.repeat(35)}`;
  const docParts = splitReadParts(longDoc, 0, longDoc.length, null);
  assert.ok(docParts.length >= 2);
  assert.equal(docParts[0].page, null);
  assert.equal(docParts[0].heading, 'Phần I. Thuốc kháng sinh');
  assert.ok(docParts.some((p) => p.heading.includes('Thuốc giảm đau')));

  const texts: Record<string, string> = {
    ch1: 'Máy tính ENIAC dùng 18.000 đèn điện tử chân không, thiết kế bởi Mauchly và Eckert. Máy von Neumann là cơ sở kiến trúc hiện đại.',
    ch3: 'Bộ nhớ chính gồm các ngăn nhớ đánh địa chỉ theo byte. Cache memory nằm giữa CPU và RAM.',
    en: 'Pointers store memory addresses of variables. Dereferencing a null pointer causes undefined behavior.',
  };
  const allCites = [
    { attachment_id: 'ch1', name: 'KTMT_Chapter1.pdf', page: 4, heading: 'Thế hệ 1', start: 0, length: texts.ch1.length },
    { attachment_id: 'ch3', name: 'KTMT_Chuong_3.pdf', page: 7, heading: 'Bộ nhớ', start: 0, length: texts.ch3.length },
    { attachment_id: 'en', name: 'cpp_notes.pdf', page: 12, heading: 'Pointers', start: 0, length: texts.en.length },
  ];
  const readText = (id: string) => texts[id] ?? null;

  // Mismatched citation: cites [2] (ch3 memory) for ch1 ENIAC/von Neumann content -> flagged, suggests [1]
  const mismatch = flagSuspectCites(
    'Máy tính ENIAC dùng 18.000 đèn điện tử chân không của Mauchly và Eckert, kiến trúc von Neumann hiện đại [2].',
    { 2: allCites[1] },
    allCites,
    readText,
  );
  assert.equal(mismatch?.[2]?.better, 1);
  assert.match(mismatch?.[2]?.label ?? '', /KTMT_Chapter1\.pdf, p\.4/);

  // Matching citation: not flagged
  assert.equal(
    flagSuspectCites(
      'Máy tính ENIAC dùng 18.000 đèn điện tử chân không, kiến trúc von Neumann hiện đại [1].',
      { 1: allCites[0] },
      allCites,
      readText,
    ),
    undefined,
  );

  // Cross-language Vietnamese claim citing English passage: no strong match elsewhere, must NOT false-positive
  assert.equal(
    flagSuspectCites(
      'Con trỏ giữ địa chỉ biến trong bộ nhớ máy tính, giải tham chiếu con trỏ rỗng sẽ gây lỗi nghiêm trọng [3].',
      { 3: allCites[2] },
      allCites,
      readText,
    ),
    undefined,
  );
});

test('notes: written in the app, ticked, read by the chats, re-indexed when edited, named uniquely, deleted like sources', async () => {
  const id = ((await call('POST', '/notebooks', { name: 'Notes' })).data as View).notebook.id;
  const other = ((await call('POST', '/notebooks', { name: 'Other' })).data as View).notebook.id;
  const made = (await call('POST', `/notebooks/${id}/notes`, { title: 'Ghi chú', text: 'Bộ nhớ đệm giảm thời gian chờ.' })).data as { sources: { id: string; name: string; note: boolean; selected: boolean }[]; noteId: string };
  assert.deepEqual(made.sources.map((s) => [s.name, s.note, s.selected]), [['Ghi chú', true, true]]);
  const second = (await call('POST', `/notebooks/${id}/notes`, {})).data as typeof made;
  assert.deepEqual(second.sources.map((s) => s.name).sort(), ['Ghi chú', 'New note']);
  const third = (await call('POST', `/notebooks/${id}/notes`, { title: 'Ghi chú' })).data as typeof made;
  assert.ok(third.sources.some((s) => s.name === 'Ghi chú (2)'));
  assert.equal((await call('GET', `/notebooks/${id}/sources/${made.noteId}/text`)).data.text, 'Bộ nhớ đệm giảm thời gian chờ.');

  // the chats read it (and the index is cut on the first search)
  const found = async (q: string) => (await new Map(notebookTools(id)).get('source_search')!.run({ query: q }, new AbortController().signal)).text;
  assert.match(await found('bộ nhớ đệm'), /Ghi chú/);

  // edited: the old words are gone from the index, the new ones are found; the title changes, and stays unique
  const edited = (await call('PATCH', `/notebooks/${id}/notes/${made.noteId}`, { text: 'Ổ cứng SSD nhanh hơn HDD.', title: 'New note' })).data as typeof made;
  assert.ok(edited.sources.some((s) => s.name === 'New note (2)'));
  assert.equal(await found('bộ nhớ đệm'), 'No matches.');
  assert.match(await found('ổ cứng SSD'), /New note \(2\)/);
  assert.equal(get<{ size: number }>('SELECT size FROM attachments WHERE id = ?', made.noteId)!.size, Buffer.byteLength('Ổ cứng SSD nhanh hơn HDD.'));

  // only a note of this notebook can be edited as a note
  assert.equal((await call('PATCH', `/notebooks/${other}/notes/${made.noteId}`, { text: 'x' })).status, 404);
  file('plain', 'plain.md', 'not a note');
  await call('POST', `/notebooks/${id}/sources`, { files: [{ id: 'plain' }] });
  assert.equal((await call('PATCH', `/notebooks/${id}/notes/plain`, { text: 'x' })).status, 404);
  assert.equal((await call('POST', `/notebooks/${id}/notes`, { title: ' ' })).status, 400);

  // History: the text kept before the agent changed it comes back, and the text it replaces is kept in its turn
  const hist = `/notebooks/${id}/notes/${made.noteId}/history`;
  assert.deepEqual((await call('GET', hist)).data, []);
  keepNoteVersion(made.noteId, 'Bộ nhớ đệm giảm thời gian chờ.');
  const [v] = (await call('GET', hist)).data as { id: string; text: string }[];
  assert.equal(v.text, 'Bộ nhớ đệm giảm thời gian chờ.');
  assert.equal((await call('POST', `${hist}/${v.id}/restore`)).data.text, 'Bộ nhớ đệm giảm thời gian chờ.');
  assert.equal((await call('GET', `/notebooks/${id}/sources/${made.noteId}/text`)).data.text, 'Bộ nhớ đệm giảm thời gian chờ.');
  assert.match(await found('bộ nhớ đệm'), /New note \(2\)/); // re-indexed
  assert.deepEqual(((await call('GET', hist)).data as { text: string }[]).map((x) => x.text).sort(), ['Bộ nhớ đệm giảm thời gian chờ.', 'Ổ cứng SSD nhanh hơn HDD.'].sort());
  assert.equal((await call('POST', `${hist}/123-zzzzzzzz/restore`)).status, 404);
  assert.equal((await call('GET', `/notebooks/${other}/notes/${made.noteId}/history`)).status, 404);

  // removing it deletes the note for good
  await call('DELETE', `/notebooks/${id}/sources/${made.noteId}`);
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', made.noteId), undefined);
  assert.equal(existsSync(path.join(UPLOAD_DIR, made.noteId)), false);
});

test('an emoji icon can be set on a notebook and on a project, listed with them, and cleared', async () => {
  const id = ((await call('POST', '/notebooks', { name: 'Icons' })).data as View).notebook.id;
  assert.equal(((await call('GET', `/notebooks/${id}`)).data as View & { notebook: { icon: string } }).notebook.icon, '');
  const set = (await call('PATCH', `/notebooks/${id}`, { icon: '🧠' })).data;
  assert.deepEqual([set.notebook.icon, set.notebook.name], ['🧠', 'Icons']); // the name stays
  assert.equal((await call('GET', '/notebooks')).data.find((n: { id: string }) => n.id === id).icon, '🧠');
  assert.equal((await call('PATCH', `/notebooks/${id}`, { name: 'Renamed' })).data.notebook.icon, '🧠'); // a rename keeps it
  assert.equal((await call('PATCH', `/notebooks/${id}`, { icon: 'x'.repeat(17) })).status, 400);
  assert.equal((await call('PATCH', `/notebooks/${id}`, { icon: '' })).data.notebook.icon, '');

  const p = (await call('POST', '/projects', { name: 'P' })).data.project.id;
  assert.equal((await call('PATCH', `/projects/${p}`, { icon: '🚀' })).data.project.icon, '🚀');
  assert.equal((await call('GET', '/projects')).data.find((x: { id: string }) => x.id === p).icon, '🚀');
  assert.equal((await call('PATCH', `/projects/${p}`, { description: 'd' })).data.project.icon, '🚀');
});

test('check citations: each sentence that cites a passage is judged by the model, and the result is kept with the answer', async () => {
  const { citedSentences } = await import('../../src/chat/cite-check.ts');
  const nb = ((await call('POST', '/notebooks', { name: 'Cites' })).data as View).notebook.id;
  file('cc1', 'history.md', 'The bridge opened in 2019 and is 2 km long.');
  await call('POST', `/notebooks/${nb}/sources`, { files: [{ id: 'cc1' }] });
  const now = Date.now();
  run('INSERT INTO conversations (id, title, created_at, updated_at, notebook_id) VALUES (?, ?, ?, ?, ?)', 'cc-conv', 'Chat', now, now, nb);
  const cite = { attachment_id: 'cc1', name: 'history.md', page: null, heading: '', start: 0, length: 44 };
  const content = 'The bridge opened in 2019 [1]. It is 5 km long [1]. Nobody cites this. Code `a[1]` is not a citation.\n\n- **It is busy** [1, 9].';
  run(
    'INSERT INTO messages (id, conversation_id, role, content, attachments_json, created_at, stats_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'cc-msg', 'cc-conv', 'assistant', content, '[]', now, JSON.stringify({ sources: { tokens: 10, passages: 1, cites: { 1: cite }, bad: [9] } }),
  );
  const sentences = citedSentences(content, { 1: cite } as never);
  assert.deepEqual(sentences.map((s) => [s.text, s.cites]), [
    ['The bridge opened in 2019 [1].', [1]],
    ['It is 5 km long [1].', [1]],
    ['It is busy [1, 9].', [1]], // [9] was not a passage it was given
  ]);

  answer = '{"results": [{"s": 1, "supported": true}, {"s": 2, "supported": false, "why": "the passage says 2 km"}]}';
  seen.length = 0;
  const r = await call('POST', `/notebooks/${nb}/messages/cc-msg/check-cites`, { providerId: 'lm', model: 'main' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.sentences.map((s: { ok: boolean; why?: string }) => [s.ok, s.why]), [[true, undefined], [false, 'the passage says 2 km'], [true, undefined]]); // no result: not labelled
  const sent = String(seen[0].messages.at(-1)!.content);
  assert.match(sent, /\[1\] history\.md\nThe bridge opened in 2019 and is 2 km long\./);
  assert.match(sent, /S2 \(cites \[1\]\): It is 5 km long \[1\]\./);
  const kept = JSON.parse(get<{ stats_json: string }>('SELECT stats_json FROM messages WHERE id = ?', 'cc-msg')!.stats_json);
  assert.equal(kept.sources.checked.sentences[1].ok, false);
  assert.deepEqual(kept.sources.bad, [9]); // the rest of what was kept stays

  assert.equal((await call('POST', `/notebooks/${nb}/messages/nope/check-cites`, { providerId: 'lm', model: 'main' })).status, 404);
  const other = ((await call('POST', '/notebooks', { name: 'Other' })).data as View).notebook.id;
  assert.equal((await call('POST', `/notebooks/${other}/messages/cc-msg/check-cites`, { providerId: 'lm', model: 'main' })).status, 404); // another notebook's answer
  answer = 'ok';
});
