import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { createProjectFile } = await import('../../src/chat/projects.ts');
const { STORE, compilePage, pageLib } = await import('../../src/chat/pages.ts');

const app = express().use(express.json()).use('/projects', projects);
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

test('page libraries: only the listed ones, React through Preact with createRoot', () => {
  const react = pageLib('react.js')!;
  assert.match(react, /preactCompat/);
  assert.match(react, /createRoot/);
  assert.doesNotMatch(react, /sourceMappingURL/);
  for (const n of ['chart.js', 'd3.js', 'tailwind.js']) assert.ok(pageLib(n)!.length > 10_000, n);
  for (const n of ['../package.json', 'constructor', 'toString', 'react']) assert.equal(pageLib(n), undefined, n);
});

test('a component compiles to a script that draws its default export with the libraries it imports', () => {
  const src = `import React, { useState } from 'react';\nimport * as d3 from 'd3';\nexport default function App() { const [n] = useState(d3.max([1, 7])); return <div className="p-2">{n}<></></div>; }`;
  const { libs, script } = compilePage('app.jsx', src);
  assert.deepEqual(libs, ['react.js', 'tailwind.js', 'd3.js']);
  const drawn: unknown[] = [];
  const React = { createElement: (t: unknown, p: unknown, ...c: unknown[]) => ({ t, p, c }), useState: (v: unknown) => [v], Fragment: 'F' };
  const root = { hasChildNodes: () => false };
  runInNewContext(script, { React, ReactDOM: { createRoot: () => ({ render: (v: unknown) => drawn.push(v) }) }, d3: { max: (a: number[]) => Math.max(...a) }, document: { getElementById: () => root } });
  assert.equal(drawn.length, 1);
  const el = drawn[0] as { t: () => { p: unknown; c: unknown[] } };
  const out = el.t();
  assert.equal(JSON.stringify(out.p), '{"className":"p-2"}'); // made in the vm's realm
  assert.equal(out.c[0], 7);

  assert.deepEqual(compilePage('a.tsx', 'const x: number = 1; export default () => null;').libs, ['react.js', 'tailwind.js']);
  const withLiteral = compilePage('lit.jsx', `import React from 'react';\nexport default function App() { const msg = 'const fs = require("fs")'; return <div>{msg}</div>; }`);
  assert.deepEqual(withLiteral.libs, ['react.js', 'tailwind.js']);
  assert.throws(() => compilePage('b.jsx', "import { LineChart } from 'recharts';"), /imports recharts, which pages cannot load here/);
  assert.throws(() => compilePage('c.jsx', 'export default () => <div>'), /c\.jsx does not compile/);
});

test('a page keeps its own data: per file, within limits, moved and deleted with the file; other files have none', async () => {
  const id = 'p1';
  db.prepare('INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(id, 'Pages', Date.now(), Date.now());
  const page = await createProjectFile(id, 'apps/todo.html', '<p>todo</p>');
  const other = await createProjectFile(id, 'apps/other.jsx', 'export default () => null;');
  const note = await createProjectFile(id, 'note.md', '# Note');
  const store = (fid: string, body: unknown) => call('POST', `/projects/${id}/files/${fid}/storage`, body);

  assert.equal((await store(page.id, { op: 'set', key: 'items', value: '["a"]' })).status, 200);
  await store(page.id, { op: 'set', key: 'items:done', value: '1' });
  await store(page.id, { op: 'set', key: 'theme', value: 'dark' });
  assert.equal((await store(page.id, { op: 'get', key: 'items' })).data.value, '["a"]');
  assert.deepEqual((await store(page.id, { op: 'list', prefix: 'items' })).data.value, ['items', 'items:done']);
  assert.equal((await store(other.id, { op: 'get', key: 'items' })).data.value, null); // its own keys only
  await store(page.id, { op: 'delete', key: 'theme' });
  assert.deepEqual((await store(page.id, { op: 'list' })).data.value, ['items', 'items:done']);
  assert.equal((await store(note.id, { op: 'get', key: 'x' })).status, 400); // not a page
  assert.equal((await store(page.id, { op: 'drop', key: 'x' })).status, 400);
  assert.equal((await store(page.id, { op: 'set', key: '', value: 'x' })).status, 400);

  const keys = STORE.keys;
  STORE.keys = 2;
  assert.match((await store(page.id, { op: 'set', key: 'third', value: 'x' })).data.error, /up to 2 keys/);
  assert.equal((await store(page.id, { op: 'set', key: 'items', value: '[]' })).status, 200); // replacing one is fine
  STORE.keys = keys;

  // a new version keeps the data; a rename and a folder move take it along; deleting the file deletes it
  await createProjectFile(id, 'apps/todo.html', '<p>todo v2</p>');
  const v2 = (await call('GET', `/projects/${id}`)).data.files.find((f: { path: string }) => f.path === 'apps/todo.html').id;
  assert.equal((await store(v2, { op: 'get', key: 'items' })).data.value, '[]');
  await call('PATCH', `/projects/${id}/files/${v2}`, { path: 'apps/list.html' });
  await call('POST', `/projects/${id}/folders/rename`, { from: 'apps', to: 'tools' });
  assert.equal((await store(v2, { op: 'get', key: 'items' })).data.value, '[]');
  await call('DELETE', `/projects/${id}/files/${v2}`);
  assert.equal(get('SELECT 1 FROM page_data WHERE project_id = ?', id), undefined);
});

test('a component compiles through the route; asking the AI needs a picked model and a page', async () => {
  const id = 'p2';
  db.prepare('INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(id, 'Comp', Date.now(), Date.now());
  const comp = await createProjectFile(id, 'app.jsx', 'export default function App() { return <b>hi</b>; }');
  const note = await createProjectFile(id, 'n.md', 'x');
  const r = (await call('GET', `/projects/${id}/files/${comp.id}/page`)).data;
  assert.deepEqual(r.libs, ['react.js', 'tailwind.js']);
  assert.match(r.script, /React\.createElement\('b'/);
  assert.equal((await call('GET', `/projects/${id}/files/${note.id}/page`)).status, 400);
  assert.match((await call('POST', `/projects/${id}/files/${comp.id}/complete`, { providerId: 'x', model: 'auto', prompt: 'hi' })).data.error, /Pick a model/);
  assert.equal((await call('POST', `/projects/${id}/files/${note.id}/complete`, { providerId: 'x', model: 'm', prompt: 'hi' })).status, 400);
  assert.equal((await call('POST', `/projects/${id}/files/${comp.id}/complete`, { providerId: 'x', model: 'm', prompt: '' })).status, 400);
});
