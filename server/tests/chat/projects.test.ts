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
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { projectContext, projectTools, withProjectImages } = await import('../../src/chat/projects.ts');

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
  assert.match((await tool(id, 'project_create_file', { path: 'report.docx', content: '# Again' })).text, /saved as report \(2\)\.docx/);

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
  assert.match(projectContext(id, 10_000, true).text, /When the user asks to change a file, write the whole changed version/);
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
