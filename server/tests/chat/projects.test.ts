import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, all, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { draftOf, MAX_VERSIONS, projectContext, projectFiles, projectTools, replaceSection, withProjectImages } = await import('../../src/chat/projects.ts');

const app = express().use(express.json()).use('/projects', projects).use('/conversations', conversations).use('/', chat);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const file = (id: string, name: string, mime: string, text: string | null, size = text?.length ?? 3) => {
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, name, mime, size, text, Date.now());
  writeFileSync(path.join(UPLOAD_DIR, id), text ?? 'img');
};
const paths = (v: { files: { path: string }[] }) => v.files.map((f) => f.path);
const tool = (id: string, name: string, args: Record<string, unknown>, vision = true) =>
  new Map(projectTools(id, () => vision)).get(name)!.run(args, new AbortController().signal);

test('folders keep their paths; images are project files; a file at the same path is replaced', async () => {
  const id = (await call('POST', '/projects', { name: 'App' })).data.project.id;
  file('a', 'a.ts', 'text/plain', 'export const a = 1;');
  file('b', 'b.md', 'text/plain', 'Notes');
  file('img', 'logo.png', 'image/png', null);
  const added = await call('POST', `/projects/${id}/files`, { files: [{ id: 'a', path: 'src\\a.ts' }, { id: 'b' }, { id: 'img', path: '/assets/logo.png' }] });
  assert.deepEqual(paths(added.data), ['assets/logo.png', 'b.md', 'src/a.ts']);
  assert.equal((await call('POST', `/projects/${id}/files`, { files: [{ id: 'a', path: '../x.ts' }] })).status, 400);

  file('a2', 'a.ts', 'text/plain', 'export const a = 2;');
  const v = (await call('POST', `/projects/${id}/files`, { files: [{ id: 'a2', path: 'src/a.ts' }] })).data;
  assert.deepEqual(paths(v), ['assets/logo.png', 'b.md', 'src/a.ts']);
  assert.equal(v.files.find((f: { path: string }) => f.path === 'src/a.ts').id, 'a2');
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', 'a'), undefined); // the old one is gone

  file('huge', 'huge.bin.txt', 'text/plain', 'x', 201 * 1024 * 1024);
  assert.match((await call('POST', `/projects/${id}/files`, { files: [{ id: 'huge' }] })).data.error, /up to 200 MB/);

  const left = (await call('POST', `/projects/${id}/files/remove-folder`, { folder: 'src' })).data;
  assert.deepEqual(paths(left), ['assets/logo.png', 'b.md']);
});

test('files that fit the budget are sent whole, the others are listed for the tools', async () => {
  const id = (await call('POST', '/projects', { name: 'Thesis', description: 'Finish my thesis.' })).data.project.id;
  await call('PATCH', `/projects/${id}`, { instructions: 'Answer in Vietnamese.' });
  file('n1', 'ch1.md', 'text/plain', 'Chapter 1 is about X.');
  file('n2', 'ch2.md', 'text/plain', `Chapter 2.\n${'y'.repeat(4000)}\nThe key result is 42.`);
  file('p1', 'fig.png', 'image/png', null);
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'n1' }, { id: 'n2' }, { id: 'p1' }] });

  const all = projectContext(id, 10_000, true);
  assert.match(all.text, /^This conversation is part of the user's project "Thesis"\. What the project is for: Finish my thesis\.\nProject instructions:\nAnswer in Vietnamese\./);
  assert.match(all.text, /The full text of every document is below\./);
  assert.match(all.text, /--- File: ch2\.md ---/);
  assert.deepEqual(all.images.map((f) => f.path), ['fig.png']);

  const some = projectContext(id, 100, false);
  assert.match(some.text, /--- File: ch1\.md ---/);
  assert.doesNotMatch(some.text, /--- File: ch2\.md ---/);
  assert.match(some.text, /- ch2\.md \(~\d+ tokens\)/);
  assert.match(some.text, /The full text of 1 of the 2 documents is below\. For the others, call project_search/);
  assert.match(some.text, /You cannot see images/);
  assert.deepEqual(some.images, []);
  assert.deepEqual(projectContext(null, 100, true), { text: '', images: [] });

  const found = (await tool(id, 'project_search', { query: 'KEY RESULT' })).text;
  assert.match(found, /^Best matching passages:\n\[1\] ch2\.md \(project_read offset \d+\)\n[\s\S]*The key result is 42\./);
  assert.match(found, /Exact matches:\nch2\.md:3: The key result is 42\.$/);
  assert.equal((await tool(id, 'project_search', { query: 'zebra' })).text, 'No matches.');
  assert.match((await tool(id, 'project_read', { path: 'ch1.md' })).text, /^Chapter 1 is about X\.$/);
  assert.match((await tool(id, 'project_read', { path: 'nope.md' }).catch((e: Error) => ({ text: e.message }))).text, /No file "nope\.md"/);
  assert.equal((await tool(id, 'project_view_image', { path: 'fig.png' }, false)).ok, false);
  assert.ok((await tool(id, 'project_view_image', { path: 'fig.png' })).image);

  const msgs = withProjectImages([{ role: 'user', content: 'hi' }, { role: 'user', content: 'again' }], all.images);
  assert.deepEqual((msgs[0].content as { type: string }[]).map((p) => p.type), ['text', 'text', 'image_url']);
  assert.equal(msgs[1].content, 'again');
});

test('the AI creates new files only: a taken path gets a new name, nothing is overwritten', async () => {
  const id = (await call('POST', '/projects', { name: 'Gen' })).data.project.id;
  file('src1', 'main.py', 'text/plain', 'print("mine")');
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'src1', path: 'app/main.py' }] });

  assert.equal((await tool(id, 'project_create_file', { path: 'notes/plan.md', content: '# Plan' })).text, 'Created notes/plan.md');
  assert.match((await tool(id, 'project_create_file', { path: 'app/MAIN.py', content: 'print("ai")' })).text, /saved as app\/MAIN \(2\)\.py/);
  await assert.rejects(tool(id, 'project_create_file', { path: 'x.exe', content: '' }), /Only text and code files/);
  await assert.rejects(tool(id, 'project_create_file', { path: '../x.md', content: '' }), /Invalid path/);

  const v = (await call('GET', `/projects/${id}`)).data;
  const byPath = Object.fromEntries(v.files.map((f: { path: string; ai: boolean; id: string }) => [f.path, f]));
  assert.equal(byPath['app/main.py'].ai, false);
  assert.equal(byPath['notes/plan.md'].ai, true);
  assert.equal((await call('GET', `/projects/${id}/files/${byPath['app/main.py'].id}/text`)).data.text, 'print("mine")'); // untouched

  const plan = projectContext(id, 10_000, true).text;
  assert.match(plan, /- notes\/plan\.md \(~\d+ tokens, created by you earlier\)/);
  assert.doesNotMatch(plan, /--- File: notes\/plan\.md ---/); // its own output is listed, not sent whole
  assert.match(plan, /--- File: app\/main\.py ---/);
  assert.match(plan, /project_create_file/);

  const dl = await fetch(`${base}/projects/${id}/files/${byPath['notes/plan.md'].id}/download`);
  assert.match(dl.headers.get('content-disposition') ?? '', /^attachment; filename="?plan\.md"?$/);
  assert.equal(dl.headers.get('content-type'), 'application/octet-stream');
  assert.equal(await dl.text(), '# Plan');

  const after = (await call('POST', `/projects/${id}/files/${byPath['notes/plan.md'].id}/to-source`)).data;
  assert.equal(after.files.find((f: { path: string }) => f.path === 'notes/plan.md').ai, false);
  assert.match(projectContext(id, 10_000, true).text, /--- File: notes\/plan\.md ---/);
});

test('the AI creates Word, Excel, PowerPoint and PDF files from Markdown; they preview and download', async () => {
  const id = (await call('POST', '/projects', { name: 'Office' })).data.project.id;
  const md = {
    'report.docx': '# Báo cáo\n\nXin chào **thế giới**.\n\n- một\n- hai',
    'data.xlsx': '## Sheet1\n\n| Name | Qty | Total |\n|---|---|---|\n| a | 2 | =B2*3 |',
    'deck.pptx': '# Deck\n\n## First\n\n- one\n- two\n\nNote: say hi\n\n## Second\n\n- three',
    'doc.pdf': '# Title\n\nSome text.',
  };
  const magic = { docx: 'PK', xlsx: 'PK', pptx: 'PK', pdf: '%PDF' };
  const mime = { docx: /wordprocessingml/, xlsx: /spreadsheetml/, pptx: /presentationml/, pdf: /^application\/pdf$/ };
  const made: Record<string, string> = {};
  for (const [p, content] of Object.entries(md)) {
    const ext = p.split('.')[1] as keyof typeof magic;
    assert.equal((await tool(id, 'project_create_file', { path: p, content })).text, `Created ${p}`);
    const f = (await call('GET', `/projects/${id}`)).data.files.find((x: { path: string }) => x.path === p);
    made[p] = f.id;
    const bytes = readFileSync(path.join(UPLOAD_DIR, f.id));
    assert.equal(bytes.subarray(0, magic[ext].length).toString('latin1'), magic[ext]);
    assert.equal(f.size, bytes.length);
    assert.match(f.mime, mime[ext]);
    assert.equal((await call('GET', `/projects/${id}/files/${f.id}/text`)).data.text, content); // the Markdown, for the preview and project_read
    const dl = await fetch(`${base}/projects/${id}/files/${f.id}/download`);
    assert.equal(dl.headers.get('content-type'), 'application/octet-stream');
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), bytes);
  }
  assert.equal((await tool(id, 'project_create_file', { path: 'report.docx', content: '# Again' })).text, 'Saved report.docx as version 2');

  // a bad input reaches the model as the renderer's message and leaves no row and no file behind
  const files = readdirSync(UPLOAD_DIR).length;
  await assert.rejects(tool(id, 'project_create_file', { path: 'bad.xlsx', content: '## Sheet\n\nno table here' }), /xlsx/);
  assert.equal((await call('GET', `/projects/${id}`)).data.files.some((f: { path: string }) => f.path === 'bad.xlsx'), false);
  assert.equal(readdirSync(UPLOAD_DIR).length, files);

  // slide images: only for a deck the AI wrote (title slide + 2 slides)
  const slide = async (fid: string, n: number) => fetch(`${base}/projects/${id}/files/${fid}/slides/${n}.png`);
  const png = await slide(made['deck.pptx'], 3);
  assert.equal(png.status, 200);
  assert.match(png.headers.get('cache-control') ?? '', /immutable/);
  assert.equal(Buffer.from(await png.arrayBuffer()).subarray(1, 4).toString(), 'PNG');
  assert.equal((await slide(made['deck.pptx'], 4)).status, 404);
  assert.equal((await slide(made['report.docx'], 1)).status, 404);
  const deck = (await call('GET', `/projects/${id}/files/${made['deck.pptx']}/text`)).data.deck;
  assert.deepEqual([deck.title, deck.slides.map((s: { title: string }) => s.title), deck.slides[0].notes], ['Deck', ['First', 'Second'], 'say hi']);
  assert.equal((await call('GET', `/projects/${id}/files/${made['report.docx']}/text`)).data.deck, undefined);

  // an uploaded .pptx holds extracted text, not our Markdown: no preview
  file('up', 'up.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'Slide 1 text');
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'up' }] });
  assert.equal((await slide('up', 1)).status, 404);
  assert.equal(existsSync(path.join(UPLOAD_DIR, 'up')), true);
});

test('the user renames and moves files, makes and renames folders; names never collide', async () => {
  const id = (await call('POST', '/projects', { name: 'Tidy' })).data.project.id;
  file('r1', 'untitled.md', 'text/plain', 'Report');
  file('r2', 'other.md', 'text/plain', 'Other');
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'r1' }, { id: 'r2' }] });

  assert.equal((await call('POST', `/projects/${id}/folders`, { path: 'docs/' })).status, 200);
  assert.match((await call('POST', `/projects/${id}/folders`, { path: 'DOCS' })).data.error, /already exists/);
  assert.match(projectContext(id, 10_000, true).text, /Empty folders: docs/);

  let v = (await call('PATCH', `/projects/${id}/files/r1`, { path: 'docs/report.md' })).data;
  assert.deepEqual(paths(v), ['docs/report.md', 'other.md']);
  assert.match((await call('PATCH', `/projects/${id}/files/r2`, { path: 'Docs/Report.md' })).data.error, /already exists/);
  assert.equal((await call('PATCH', `/projects/${id}/files/r2`, { path: 'a//b.md' })).status, 400);
  const dl = await fetch(`${base}/projects/${id}/files/r1/download`);
  assert.match(dl.headers.get('content-disposition') ?? '', /report\.md/); // the new name

  await call('POST', `/projects/${id}/folders`, { path: 'docs/old' });
  assert.match((await call('POST', `/projects/${id}/folders/rename`, { from: 'docs', to: 'docs/inner' })).data.error, /inside itself/);
  v = (await call('POST', `/projects/${id}/folders/rename`, { from: 'docs', to: 'notes' })).data;
  assert.deepEqual(paths(v), ['notes/report.md', 'other.md']);
  assert.deepEqual(v.folders, ['notes', 'notes/old']);

  v = (await call('POST', `/projects/${id}/files/remove-folder`, { folder: 'notes' })).data;
  assert.deepEqual(paths(v), ['other.md']);
  assert.deepEqual(v.folders, []);
  assert.match(projectContext(id, 10_000, true).text, /To change a file you created, write it again at its path/);

  // bidirectional file/folder conflicts and case-insensitive folder rename/remove
  assert.match((await call('POST', `/projects/${id}/folders`, { path: 'other.md/sub' })).data.error, /already exists/);
  await call('POST', `/projects/${id}/folders`, { path: 'MixedCase' });
  file('mc1', 'item.md', 'text/plain', 'mc');
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'mc1', path: 'MixedCase/item.md' }] });
  assert.match((await call('PATCH', `/projects/${id}/files/mc1`, { path: 'other.md/child' })).data.error, /already exists/);
  v = (await call('POST', `/projects/${id}/folders/rename`, { from: 'mixedcase', to: 'RenamedCase' })).data;
  assert.ok(paths(v).includes('RenamedCase/item.md'));
  v = (await call('POST', `/projects/${id}/files/remove-folder`, { folder: 'renamedcase' })).data;
  assert.deepEqual(paths(v), ['other.md']);
});

test('chats in a project take no attachments', async () => {
  const id = (await call('POST', '/projects', { name: 'P' })).data.project.id;
  const conv = (await call('POST', '/conversations', { projectId: id })).data.conversation.id;
  file('att', 'x.md', 'text/plain', 'x');
  const r = await call('POST', `/conversations/${conv}/messages`, { providerId: 'llamacpp', model: 'm', content: 'hi', attachmentIds: ['att'] });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /add the file to the Trev/);
});

test('a plain chat can join a project, a project chat never leaves it; chats go with their project', async () => {
  const id = (await call('POST', '/projects', { name: 'Work' })).data.project.id;
  const other = (await call('POST', '/projects', { name: 'Other' })).data.project.id;
  const inside = (await call('POST', '/conversations', { projectId: id })).data.conversation.id;
  const joined = (await call('POST', '/conversations')).data.conversation.id;
  const plain = (await call('POST', '/conversations')).data.conversation.id;
  assert.equal((await call('POST', '/conversations', { projectId: 'nope' })).status, 404);

  await call('PATCH', `/conversations/${joined}`, { projectId: id });
  const list = (await call('GET', '/conversations')).data as { id: string; project_id: string | null }[];
  assert.deepEqual(list.filter((c) => c.project_id === id).map((c) => c.id).sort(), [inside, joined].sort());
  assert.equal((await call('PATCH', `/conversations/${joined}`, { projectId: null })).status, 400); // no taking it out
  assert.match((await call('PATCH', `/conversations/${inside}`, { projectId: other })).data.error, /stays in that Trev/);
  assert.equal((await call('PATCH', `/conversations/${inside}`, { title: 'Renamed' })).status, 200); // renaming is fine
  assert.equal((await call('GET', '/projects')).data.find((p: { id: string }) => p.id === id).chats, 2);

  await call('DELETE', `/projects/${id}`);
  assert.equal((await call('GET', `/conversations/${inside}`)).status, 404); // its chats went with it
  assert.equal((await call('GET', `/conversations/${joined}`)).status, 404);
  assert.equal((await call('GET', `/conversations/${plain}`)).status, 200);
  assert.equal((await call('GET', `/projects/${id}`)).status, 404);
});

test('a section of a Markdown file is replaced, renamed or removed; "## " inside code is not a section', () => {
  const md = '# Deck\n\n## One\n\n- a\n\n```md\n## not a slide\n```\n\n## Two\n\n- b\n';
  assert.equal(replaceSection(md, 'two', '- c'), '# Deck\n\n## One\n\n- a\n\n```md\n## not a slide\n```\n\n## Two\n\n- c\n');
  assert.equal(replaceSection(md, '1', '## Uno\n\n- z'), '# Deck\n\n## Uno\n\n- z\n\n## Two\n\n- b\n');
  assert.equal(replaceSection(md, '## One', ''), '# Deck\n\n## Two\n\n- b\n');
  assert.throws(() => replaceSection(md, 'not a slide', 'x'), /The sections are: 1\. One; 2\. Two/);
  assert.throws(() => replaceSection('just text', '1', 'x'), /no "## " headings/);
});

test('one reply that saves a file twice makes one version: Undo goes back to before the reply', async () => {
  const id = (await call('POST', '/projects', { name: 'Drafts' })).data.project.id;
  const live = async () => (await call('GET', `/projects/${id}`)).data.files[0];
  const versions = async () => (await call('GET', `/projects/${id}/files/${(await live()).id}/versions`)).data.versions;
  const inReply = (m: string, args: Record<string, unknown>) => new Map(projectTools(id, () => true, m)).get('project_edit_file')!.run(args, new AbortController().signal);
  await tool(id, 'project_create_file', { path: 'deck.pptx', content: '# Deck\n\n## A\n\n- one' });
  const before = (await live()).id;
  assert.equal((await inReply('r1', { path: 'deck.pptx', section: 'A', content: '- a long draft line' })).text, 'Saved deck.pptx as version 2');
  const draft = (await live()).id;
  assert.equal((await inReply('r1', { path: 'deck.pptx', section: 'A', content: '- short' })).text, 'Saved deck.pptx as version 2');
  assert.deepEqual((await versions()).map((v: { n: number; message_id: string | null }) => [v.n, v.message_id]), [[1, null], [2, 'r1']]);
  assert.equal((await versions())[0].attachment_id, before);
  assert.equal((await call('GET', `/projects/${id}/files/${draft}/text`)).status, 404); // the draft's upload went
  assert.match((await call('GET', `/projects/${id}/files/${(await live()).id}/text`)).data.text, /- short/);
  assert.equal((await inReply('r2', { path: 'deck.pptx', section: 'A', content: '- next' })).text, 'Saved deck.pptx as version 3'); // another reply: its own
});

test('project_replace changes one piece of an HTML page and saves a version; a piece found twice, or already changed, is refused', async () => {
  const id = (await call('POST', '/projects', { name: 'Pages' })).data.project.id;
  await tool(id, 'project_create_file', { path: 'pages/chart.html', content: '<script>\nnew Chartt(el, {});\nnew Chartt(other, {});\n</script>' });
  const replace = (args: Record<string, unknown>) => new Map(projectTools(id, () => true)).get('project_replace')!.run(args, new AbortController().signal);
  await assert.rejects(replace({ path: 'pages/chart.html', old_str: 'Chartt', new_str: 'Chart' }), /appears 2 times/);
  const done = await replace({ path: 'pages/chart.html', old_str: 'new Chartt(el', new_str: 'new Chart(el' });
  assert.match(done.text, /^Saved pages\/chart\.html as version 2: line 2/);
  const live = (await call('GET', `/projects/${id}`)).data.files[0];
  assert.equal((await call('GET', `/projects/${id}/files/${live.id}/text`)).data.text, '<script>\nnew Chart(el, {});\nnew Chartt(other, {});\n</script>');
  await assert.rejects(replace({ path: 'pages/chart.html', old_str: 'new Chartt(el', new_str: 'new Chart(el' }), /project_read the file/); // done already
});

test('a "### " part under a "## " subtitle is replaced alone; a "## " section keeps its "### " parts together', () => {
  // as GPT-6 Luna wrote a plan: a "## " subtitle, then every part at "### "
  const doc = '# Plan\n## For class 6\n\n### 1. Goals\n- learn\n\n### 4. Safety\n- stay together\n- no flash\n\n### 5. After\n- write\n';
  assert.equal(replaceSection(doc, '4. Safety', '- stay together\n- photos without flash if allowed'), '# Plan\n## For class 6\n\n### 1. Goals\n- learn\n\n### 4. Safety\n\n- stay together\n- photos without flash if allowed\n\n### 5. After\n- write\n');
  assert.equal(replaceSection(doc, '### 5. After', '### 5. Afterwards\n- share'), '# Plan\n## For class 6\n\n### 1. Goals\n- learn\n\n### 4. Safety\n- stay together\n- no flash\n\n### 5. Afterwards\n- share\n');
  assert.equal(replaceSection(doc, 'For class 6', '- all of it'), '# Plan\n## For class 6\n\n- all of it\n');
  assert.throws(() => replaceSection(doc, 'Budget', 'x'), /1\. For class 6; under them: ### 1\. Goals; ### 4\. Safety; ### 5\. After/);
  const same = '## One\n### Notes\n- a\n## Two\n### Notes\n- b\n';
  assert.equal(replaceSection(same, 'Notes', '- c'), '## One\n### Notes\n\n- c\n\n## Two\n### Notes\n- b\n'); // the first one
});

test('a file the AI wrote gets versions: written again, edited by section or by the user, restored; capped and cleaned up', async () => {
  const id = (await call('POST', '/projects', { name: 'Versions' })).data.project.id;
  const live = async (p: string) => (await call('GET', `/projects/${id}`)).data.files.find((f: { path: string }) => f.path === p);
  const versions = async (fid: string) => (await call('GET', `/projects/${id}/files/${fid}/versions`)).data;
  const text = async (fid: string) => (await call('GET', `/projects/${id}/files/${fid}/text`)).data;

  await tool(id, 'project_create_file', { path: 'deck.pptx', content: '# Deck\n\n## First\n\n- one\n\n## Second\n\n- two' });
  const v1 = (await live('deck.pptx')).id;
  assert.deepEqual((await versions(v1)).versions.map((v: { n: number }) => v.n), [1]); // never changed: itself only

  assert.equal((await tool(id, 'project_edit_file', { path: 'deck.pptx', section: 'Second', content: '- three\n- four' })).text, 'Saved deck.pptx as version 2');
  const v2 = (await live('deck.pptx')).id;
  assert.notEqual(v2, v1);
  assert.deepEqual((await text(v2)).deck.slides.map((s: { title: string }) => s.title), ['First', 'Second']);
  assert.match((await text(v2)).text, /- three\n- four/);
  assert.equal((await text(v1)).text, '# Deck\n\n## First\n\n- one\n\n## Second\n\n- two'); // the old version still opens
  assert.equal((await fetch(`${base}/projects/${id}/files/${v1}/slides/1.png`)).status, 200);
  assert.equal((await call('GET', `/projects/${id}`)).data.files.length, 1); // one file, not a copy
  await assert.rejects(tool(id, 'project_edit_file', { path: 'deck.pptx', section: 'Third', content: 'x' }), /The sections are: 1\. First; 2\. Second/);

  const vs = await versions(v1); // an old id finds the same history
  assert.equal(vs.current, v2);
  assert.deepEqual(vs.versions.map((v: { n: number; attachment_id: string }) => [v.n, v.attachment_id]), [[1, v1], [2, v2]]);
  assert.ok(vs.versions[1].message_id === null); // made by a tool outside a reply here

  // export: a deck as its Markdown; not as Word
  const md = await fetch(`${base}/projects/${id}/files/${v2}/export/md`);
  assert.match(md.headers.get('content-disposition') ?? '', /filename="?deck\.md"?/);
  assert.match(await md.text(), /## Second\n\n- three/);
  assert.equal((await fetch(`${base}/projects/${id}/files/${v2}/export/docx`)).status, 400);

  // restore: version 1's content becomes version 3; versions 1 and 2 stay
  assert.equal((await call('POST', `/projects/${id}/files/${v2}/versions/2/restore`)).status, 400); // already current
  const restored = (await call('POST', `/projects/${id}/files/${v2}/versions/1/restore`)).data;
  assert.equal(restored.files[0].id, v1);
  assert.deepEqual((await versions(v1)).versions.map((v: { n: number }) => v.n), [1, 2, 3]);

  // the user's edit
  assert.equal((await call('PUT', `/projects/${id}/files/${v1}/content`, { text: '# Deck\n\n## Only\n\n- mine' })).status, 200);
  const v4 = (await live('deck.pptx')).id;
  assert.equal((await text(v4)).text, '# Deck\n\n## Only\n\n- mine');
  assert.equal((await versions(v4)).versions.at(-1).n, 4);
  assert.match((await call('PUT', `/projects/${id}/files/${v4}/content`, { text: 'no slides' })).data.error, /pptx/);

  // a document exports as Word and PDF too; a file the user added does not export
  await tool(id, 'project_create_file', { path: 'notes/report.md', content: '# Report\n\nText.' });
  const rep = (await live('notes/report.md')).id;
  const docx = await fetch(`${base}/projects/${id}/files/${rep}/export/docx`);
  assert.match(docx.headers.get('content-disposition') ?? '', /filename="?report\.docx"?/);
  assert.equal(Buffer.from(await docx.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  assert.equal(Buffer.from(await (await fetch(`${base}/projects/${id}/files/${rep}/export/pdf`)).arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  assert.equal((await fetch(`${base}/projects/${id}/files/${rep}/export/exe`)).status, 400);

  // a file the user added is never changed: edits are refused, writing at its path makes a copy
  file('mine', 'mine.md', 'text/plain', '## A\n\nx');
  await call('POST', `/projects/${id}/files`, { files: [{ id: 'mine' }] });
  await assert.rejects(tool(id, 'project_edit_file', { path: 'mine.md', section: 'A', content: 'y' }), /added by the user/);
  assert.equal((await fetch(`${base}/projects/${id}/files/mine/export/docx`)).status, 400);
  assert.match((await tool(id, 'project_create_file', { path: 'mine.md', content: 'y' })).text, /saved as mine \(2\)\.md/);
  assert.equal((await call('PUT', `/projects/${id}/files/mine/content`, { text: 'y' })).status, 400);

  // versions follow a rename and a folder move
  await call('PATCH', `/projects/${id}/files/${v4}`, { path: 'slides/deck.pptx' });
  assert.equal((await versions(v1)).versions.length, 4);
  await call('POST', `/projects/${id}/folders/rename`, { from: 'slides', to: 'talks' });
  assert.equal((await versions(v1)).versions.length, 4);
  assert.equal((await text(v2)).path, 'talks/deck.pptx');

  // capped: the oldest go, with their uploads
  await tool(id, 'project_create_file', { path: 'log.md', content: 'v1' });
  const first = (await live('log.md')).id;
  for (let i = 2; i <= MAX_VERSIONS + 2; i++) await tool(id, 'project_create_file', { path: 'log.md', content: `v${i}` });
  const log = await versions((await live('log.md')).id);
  assert.equal(log.versions.length, MAX_VERSIONS);
  assert.equal(log.versions[0].n, 3);
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', first), undefined);
  assert.equal(existsSync(path.join(UPLOAD_DIR, first)), false);

  // deleting the file deletes every version
  const ids = (await versions(v1)).versions.map((v: { attachment_id: string }) => v.attachment_id);
  await call('DELETE', `/projects/${id}/files/${v4}`);
  assert.equal(get('SELECT 1 FROM file_versions WHERE project_id = ? AND path = ?', id, 'talks/deck.pptx'), undefined);
  for (const a of ids) assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', a), undefined);
  assert.equal((await call('GET', `/projects/${id}/files/${v2}/text`)).status, 404);

  // and deleting the project, the rest
  const logIds = log.versions.map((v: { attachment_id: string }) => v.attachment_id);
  await call('DELETE', `/projects/${id}`);
  for (const a of logIds) assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', a), undefined);
});

test('draftOf reads any artifact being written or edited from arguments cut anywhere', () => {
  const content = '# Kế hoạch\n- "a" \\ b\tcé \\\\';
  const full = JSON.stringify({ path: 'docs/plan.docx', content });
  assert.deepEqual(draftOf('project_create_file', full), { path: 'docs/plan.docx', text: content, op: 'create' });
  assert.equal(draftOf('project_create_file', String.raw`{"path":"a.md","content":"x\u00`)?.text, 'x'); // a \u cut short
  // cut at every place: never throws, and what it gives is empty before content or the start of content
  for (let i = 0; i < full.length; i++) {
    const d = draftOf('project_create_file', full.slice(0, i));
    if (d) {
      assert.equal(d.op, 'create');
      assert.ok(content.startsWith(d.text), `cut at ${i}: ${JSON.stringify(d.text)}`);
    }
  }
  assert.deepEqual(draftOf('project_create_file', '{"path":"pages/a.html","content":"<p>'), { path: 'pages/a.html', text: '<p>', op: 'create' });
  assert.deepEqual(draftOf('project_create_file', '{"path":"slides/talk.deck.html","content":"<section class=\\"slide\\">'), {
    path: 'slides/talk.deck.html',
    text: '<section class="slide">',
    op: 'create',
  });
  assert.deepEqual(draftOf('project_edit_file', '{"path":"a.md","section":"Overview","content":"x'), {
    path: 'a.md',
    text: 'x',
    op: 'edit',
    section: 'Overview',
  });
  assert.deepEqual(draftOf('project_edit_file', '{"path":"a.md","content":"x'), { path: 'a.md', text: 'x', op: 'edit' });
  assert.deepEqual(draftOf('project_replace', '{"path":"pages/a.html","old_str":"<h1>Old'), { path: 'pages/a.html', text: '', op: 'replace' });
  assert.deepEqual(draftOf('project_replace', '{"path":"pages/a.html","old_str":"a","new_str":"<b>New'), {
    path: 'pages/a.html',
    text: '<b>New',
    op: 'replace',
  });
  assert.equal(draftOf('project_create_file', '{"content":"# T'), null); // the path not written yet
  assert.equal(draftOf('project_read', '{"path":"a.md"}'), null);
});

test('a picture of the app in a document is drawn in Word and PDF (inside a line too), at its size or smaller; others stay their alt text', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { renderFile } = await import('../../src/chat/office.ts');
  const { unzipSync } = await import('fflate');
  const c = createCanvas(1200, 300); // wider than the page: drawn smaller
  c.getContext('2d').fillRect(0, 0, 50, 50);
  writeFileSync(path.join(UPLOAD_DIR, 'pic-png'), c.toBuffer('image/png'));
  writeFileSync(path.join(UPLOAD_DIR, 'pic-jpg'), c.toBuffer('image/jpeg'));
  const jpg = c.toBuffer('image/jpeg');
  const sofAt = jpg.indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(sofAt > 2);
  const paddedJpg = Buffer.concat([jpg.subarray(0, sofAt), Buffer.from([0xff, 0xff]), jpg.subarray(sofAt)]);
  writeFileSync(path.join(UPLOAD_DIR, 'pic-jpg-pad'), paddedJpg);
  const md = '# Report\n\n![Chart](/api/uploads/pic-png)\n\nText with ![inline](/api/uploads/pic-jpg) inside.\n\n![Web](https://example.com/a.png)\n';
  const docx = unzipSync(await renderFile('docx', md));
  assert.equal(Object.keys(docx).filter((n) => /^word\/media\/.+\.(png|jpg)$/.test(n)).length, 2); // the PNG and the JPEG
  const xml = new TextDecoder().decode(docx['word/document.xml']);
  assert.match(xml, /cx="5715000" cy="1428750"/); // 600 × 150 px in EMU (9525 a pixel): the page's width
  assert.match(xml, /Web/);
  const pdf = (await renderFile('pdf', md)).toString('latin1');
  assert.match(pdf, /\/Subtype \/Image/); // the PNG
  assert.match(pdf, /\/DCTDecode/); // the JPEG inside a line too, on a line of its own
  const paddedDocx = unzipSync(await renderFile('docx', '![Pad](/api/uploads/pic-jpg-pad)\n'));
  assert.equal(Object.keys(paddedDocx).filter((n) => /^word\/media\/.+\.jpg$/.test(n)).length, 1);
  assert.match(new TextDecoder().decode(paddedDocx['word/document.xml']), /cx="5715000" cy="1428750"/);
});

test('deck-preview reads a deck being edited: its slides, and the first slide of each part (a long list takes more)', async () => {
  const long = Array.from({ length: 9 }, (_, i) => `- Point ${i + 1}`).join('\n');
  const r = await call('POST', '/projects/deck-preview', { head: '# Deck\n\n', parts: [`## One\n\n- a\n\n`, `## Two\n\n${long}\n\n`, '## Three\n'] });
  assert.equal(r.status, 200);
  const body = r.data as { deck: { slides: { title: string }[] }; first: number[] };
  assert.deepEqual(body.deck.slides.map((s) => s.title), ['One', 'Two (1/2)', 'Two (2/2)', 'Three']);
  assert.deepEqual(body.first, [0, 1, 3]);
  assert.equal((await call('POST', '/projects/deck-preview', { head: '# Deck\n', parts: [] })).status, 400);
});

test('a Trev starts a file from a template: each builds and opens in its editor; a second one never replaces the first', async () => {
  const { project } = (await call('POST', '/projects', { name: 'Templates' })).data as { project: { id: string } };
  for (const kind of ['doc', 'slides', 'richSlides', 'sheet', 'dashboard']) assert.equal((await call('POST', `/projects/${project.id}/files/new`, { kind })).status, 200, kind);
  const again = (await call('POST', `/projects/${project.id}/files/new`, { kind: 'doc' })).data as { files: { path: string; ai: boolean; exports: string[] }[]; made: { path: string } };
  assert.equal(again.made.path, 'Untitled document (2).docx');
  assert.deepEqual(again.files.map((f) => f.path).sort(), ['Dashboard.html', 'Untitled deck.deck.html', 'Untitled document (2).docx', 'Untitled document.docx', 'Untitled sheet.xlsx', 'Untitled slides.pptx']);
  assert.deepEqual(again.files.find((f) => f.path === 'Untitled deck.deck.html')?.exports, ['pdf', 'pptx']);
  assert.ok(again.files.every((f) => f.ai));
  assert.equal((await call('POST', `/projects/${project.id}/files/new`, { kind: 'poster' })).status, 400);
  assert.doesNotMatch(projectContext(project.id, 10_000, true, false).text, /create a \.deck\.html file/);
  assert.match(projectContext(project.id, 10_000, true, true).text, /create a \.deck\.html file/);
});

test('window.trev.tool: a page calls a tool of an MCP server the user set up; off, missing or (local only) over the network: refused', async () => {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js');
  const { createServer } = await import('node:http');
  const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
  let hits = 0;
  const mcp = createServer(async (req, res) => {
    const server = new McpServer({ name: 'shop', version: '1.0.0' });
    server.registerTool('sales', { description: 'sales by day' }, async () => {
      hits++;
      return { content: [{ type: 'text', text: '{"Mon":3,"Tue":5}' }] };
    });
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(t);
    await t.handleRequest(req, res);
  }).listen(0, '127.0.0.1');
  await once(mcp, 'listening');
  run("INSERT INTO mcp_servers (id, name, transport, url) VALUES ('shop1', 'Shop', 'http', ?)", `http://127.0.0.1:${(mcp.address() as AddressInfo).port}/mcp`);
  const { project } = (await call('POST', '/projects', { name: 'Dash' })).data as { project: { id: string } };
  const made = (await call('POST', `/projects/${project.id}/files/new`, { kind: 'dashboard' })).data as { made: { id: string } };
  const doc = (await call('POST', `/projects/${project.id}/files/new`, { kind: 'doc' })).data as { made: { id: string } };
  const url = `/projects/${project.id}/files/${made.made.id}/tool`;
  try {
    const ok = await call('POST', url, { server: 'shop', tool: 'sales', args: {} });
    assert.equal(ok.status, 200);
    assert.equal((ok.data as { text: string }).text, '{"Mon":3,"Tue":5}');
    assert.equal(hits, 1);

    assert.match((await call('POST', url, { server: 'Shop', tool: 'nope' })).data.error, /no tool "nope".*sales/);
    assert.equal((await call('POST', url, { server: 'Other', tool: 'sales' })).status, 400);

    run('UPDATE mcp_servers SET disabled_tools_json = ? WHERE id = ?', '["sales"]', 'shop1');
    assert.equal((await call('POST', url, { server: 'Shop', tool: 'sales' })).status, 400);
    run('UPDATE mcp_servers SET disabled_tools_json = ? WHERE id = ?', '[]', 'shop1');

    run('UPDATE mcp_servers SET enabled = 0 WHERE id = ?', 'shop1');
    assert.equal((await call('POST', url, { server: 'Shop', tool: 'sales' })).status, 400);
    run('UPDATE mcp_servers SET enabled = 1 WHERE id = ?', 'shop1');

    run('UPDATE projects SET local_only = 1 WHERE id = ?', project.id);
    const projLocal = await call('POST', url, { server: 'Shop', tool: 'sales' });
    assert.equal(projLocal.status, 400);
    assert.match(projLocal.data.error, /Local only/);
    run('UPDATE projects SET local_only = 0 WHERE id = ?', project.id);

    setLocalOnlyMode(true);
    const appLocal = await call('POST', url, { server: 'Shop', tool: 'sales' });
    assert.equal(appLocal.status, 400);
    assert.match(appLocal.data.error, /Local only/);
    run("INSERT INTO mcp_servers (id, name, transport, command) VALUES ('stdio1', 'LocalCmd', 'stdio', 'node')");
    const stdioLocal = await call('POST', url, { server: 'LocalCmd', tool: 'any' });
    assert.equal(stdioLocal.status, 400);
    assert.match(stdioLocal.data.error, /Local only/);
    run("DELETE FROM mcp_servers WHERE id = 'stdio1'");
    setLocalOnlyMode(false);

    assert.equal((await call('POST', url, { server: 'Shop', tool: 'sales', args: { big: 'x'.repeat(20_005) } })).status, 400);
    assert.equal((await call('POST', `/projects/${project.id}/files/${doc.made.id}/tool`, { server: 'Shop', tool: 'sales' })).status, 400);
    assert.equal(hits, 1);

    const dash2 = (await call('POST', `/projects/${project.id}/files/new`, { kind: 'dashboard' })).data as { made: { id: string } };
    const url2 = `/projects/${project.id}/files/${dash2.made.id}/tool`;
    for (let i = 0; i < 30; i++) assert.equal((await call('POST', url2, { server: 'Shop', tool: 'sales', args: {} })).status, 200);
    assert.equal(hits, 31);
    assert.equal((await call('POST', url2, { server: 'Shop', tool: 'sales', args: {} })).status, 429);
    assert.equal(hits, 31);
  } finally {
    setLocalOnlyMode(false);
    const { disconnect } = await import('../../src/tools/mcp.ts');
    await disconnect('shop1');
    run("DELETE FROM mcp_servers WHERE id = 'shop1'");
    mcp.close();
  }
});

test('Trev files: deduplicate batch paths, reject file/folder clashes and empty segments, rename/to-source resolve live file and clean history', async () => {
  const { id } = (await call('POST', '/projects', { name: 'EdgeCases' })).data.project as { id: string };
  const addAtt = (aid: string, name: string, text = 'hello') => {
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', aid, name, 'text/plain', text.length, text, Date.now());
    writeFileSync(path.join(UPLOAD_DIR, aid), text);
  };

  // Empty segment rejected
  addAtt('e1', 'bad.txt');
  assert.equal((await call('POST', `/projects/${id}/files`, { files: [{ id: 'e1', path: 'a//b.txt' }] })).status, 400);

  // Batch duplicate paths (case-insensitive) keeps last and drops superseded
  addAtt('d1', 'Readme.md', 'first');
  addAtt('d2', 'readme.md', 'second');
  const dupRes = await call('POST', `/projects/${id}/files`, { files: [{ id: 'd1', path: 'Readme.md' }, { id: 'd2', path: 'readme.md' }] });
  assert.equal(dupRes.status, 200);
  assert.equal(dupRes.data.files.length, 1);
  assert.equal(dupRes.data.files[0].id, 'd2');
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', 'd1'), undefined);

  // Folder / file collision rejected (cannot upload file "docs" when folder "docs" or "docs/sub" exists)
  await call('POST', `/projects/${id}/folders`, { path: 'docs' });
  addAtt('c1', 'docs');
  assert.equal((await call('POST', `/projects/${id}/files`, { files: [{ id: 'c1', path: 'docs' }] })).status, 400);

  // AI multi-version file: rename via stale v1 id renames live file + moves history; to-source drops version history
  await tool(id, 'project_create_file', { path: 'notes/rep.md', content: 'v1' });
  const v1Id = projectFiles(id).find((f) => f.path === 'notes/rep.md')!.id;
  await tool(id, 'project_create_file', { path: 'notes/rep.md', content: 'v2' });
  const v2Id = projectFiles(id).find((f) => f.path === 'notes/rep.md')!.id;
  assert.notEqual(v1Id, v2Id);

  // Rename using stale v1Id
  const renamed = await call('PATCH', `/projects/${id}/files/${v1Id}`, { path: 'notes/final.md' });
  assert.equal(renamed.status, 200);
  const liveAfterRename = projectFiles(id).find((f) => f.id === v2Id)!;
  assert.equal(liveAfterRename.path, 'notes/final.md');
  assert.equal(all('SELECT 1 FROM file_versions WHERE project_id = ? AND path = ?', id, 'notes/final.md').length, 2);
  assert.equal(all('SELECT 1 FROM file_versions WHERE project_id = ? AND path = ?', id, 'notes/rep.md').length, 0);

  // to-source using stale v1Id flips live row ai=0 and cleans up v1 blob + file_versions
  const srcRes = await call('POST', `/projects/${id}/files/${v1Id}/to-source`);
  assert.equal(srcRes.status, 200);
  assert.equal(projectFiles(id).find((f) => f.id === v2Id)?.ai, 0);
  assert.equal(all('SELECT 1 FROM file_versions WHERE project_id = ? AND path = ?', id, 'notes/final.md').length, 0);
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', v1Id), undefined);
  assert.equal(existsSync(path.join(UPLOAD_DIR, v1Id)), false);
});
