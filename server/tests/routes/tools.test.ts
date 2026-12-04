import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { strToU8, unzipSync, zipSync } from 'fflate';

// /api/mcp, /api/skills and the approval routes, as the Tools page calls them.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run, SKILLS_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { tools } = await import('../../src/routes/tools.ts');

const app = express().use(express.json()).use('/', tools);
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
const upload = async (url: string, form: FormData) => {
  const r = await fetch(base + url, { method: 'POST', body: form });
  return { status: r.status, data: await r.json() };
};
type Server = { id: string; name: string; transport: string; command: string; args: string[]; envKeys: string[]; url: string; headerKeys: string[]; enabled: boolean; status: { state: string } };
const saved = (id: string) => get<{ env_json: string; headers_json: string; url: string }>('SELECT env_json, headers_json, url FROM mcp_servers WHERE id = ?', id)!;

test('MCP servers: added, listed without their secrets, changed keeping a secret left blank, and deleted', async () => {
  // switched off, so listing does not start the program
  const { id } = (await call('POST', '/mcp', { transport: 'stdio', name: 'Files', command: 'node', args: ['srv.js'], env: { TOKEN: 's3cret' }, enabled: false })).data;
  const listed = ((await call('GET', '/mcp')).data as Server[]).find((s) => s.id === id)!;
  assert.deepEqual([listed.name, listed.command, listed.args, listed.envKeys, listed.enabled, listed.status.state], ['Files', 'node', ['srv.js'], ['TOKEN'], false, 'off']);
  assert.doesNotMatch(JSON.stringify(listed), /s3cret/);

  // the page sends a secret back empty: kept; a new value replaces it
  assert.equal((await call('PUT', `/mcp/${id}`, { transport: 'stdio', name: 'Files 2', command: 'node', env: { TOKEN: '', MORE: 'x' }, enabled: false })).status, 200);
  assert.deepEqual(JSON.parse(saved(id).env_json), { TOKEN: 's3cret', MORE: 'x' });
  await call('PUT', `/mcp/${id}`, { transport: 'stdio', name: 'Files 2', command: 'node', env: { TOKEN: 'new' }, enabled: false });
  assert.deepEqual(JSON.parse(saved(id).env_json), { TOKEN: 'new' });

  assert.equal((await call('PUT', '/mcp/no-such-id', { transport: 'stdio', name: 'x', command: 'node' })).status, 404);
  assert.equal((await call('PUT', '/mcp/no-such-id/tools', { enabled: false })).status, 404);
  assert.equal((await call('DELETE', `/mcp/${id}`)).status, 200);
  assert.equal(saved(id), undefined);
});

test('MCP servers: an icon is kept with the server, picked again on its own, and dropped with null', async () => {
  const { id } = (await call('POST', '/mcp', { transport: 'stdio', name: 'Notes', command: 'node', icon: '📚', enabled: false })).data;
  const icon = async () => ((await call('GET', '/mcp')).data as (Server & { icon: string })[]).find((s) => s.id === id)!.icon;
  assert.equal(await icon(), '📚');
  assert.equal((await call('PUT', `/mcp/${id}/icon`, { icon: 'lobe:notion' })).status, 200);
  assert.equal(await icon(), 'lobe:notion');
  await call('PUT', `/mcp/${id}/icon`, { icon: null });
  assert.equal(await icon(), '');
  assert.equal((await call('PUT', '/mcp/no-such-id/icon', { icon: '📚' })).status, 404);
  assert.equal((await call('PUT', `/mcp/${id}/icon`, { icon: 'x'.repeat(65) })).status, 400);
  // a picture of one's own: made small in the browser (a data: URL), or its https address
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal((await call('PUT', `/mcp/${id}/icon`, { icon: png })).status, 200);
  assert.equal(await icon(), png);
  assert.equal((await call('PUT', `/mcp/${id}/icon`, { icon: 'https://example.com/logo.png' })).status, 200);
  for (const bad of ['data:image/svg+xml;base64,PHN2Zz4=', 'http://example.com/logo.png', 'javascript:alert(1)', '<img src=x>'])
    assert.equal((await call('PUT', `/mcp/${id}/icon`, { icon: bad })).status, 400, bad);
  await call('DELETE', `/mcp/${id}`);
});

test('MCP servers: one still starting is listed as connecting, not waited for', async () => {
  // a program that never answers and quits after 2s: the list must not wait that long
  const { id } = (await call('POST', '/mcp', { transport: 'stdio', name: 'Slow', command: process.execPath, args: ['-e', 'setTimeout(() => {}, 2000)'] })).data;
  const t0 = Date.now();
  const slow = ((await call('GET', '/mcp')).data as Server[]).find((s) => s.id === id)!;
  assert.equal(slow.status.state, 'connecting');
  assert.ok(Date.now() - t0 < 1500);
  await call('DELETE', `/mcp/${id}`);
});

test('MCP servers: a bad one is refused and nothing is saved', async () => {
  const before = (await call('GET', '/mcp')).data.length;
  for (const bad of [
    { transport: 'http', name: 'x', url: 'ftp://files.example/mcp' },
    { transport: 'http', name: 'x', url: 'not a url' },
    { transport: 'stdio', name: 'x', command: '   ' },
    { transport: 'stdio', name: 'x'.repeat(61), command: 'node' },
    { transport: 'websocket', name: 'x', url: 'ws://a' },
  ])
    assert.equal((await call('POST', '/mcp', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await call('GET', '/mcp')).data.length, before);
});

test('MCP import: Claude Desktop style, a url makes an http server and a command a program, headers kept but not shown', async () => {
  const r = await call('POST', '/mcp/import', { mcpServers: { local: { command: 'npx', args: ['-y', 'srv'], enabled: false }, remote: { url: 'https://mcp.example/x', headers: { Authorization: 'Bearer k' }, enabled: false } } });
  assert.deepEqual(r.data, { added: ['local', 'remote'] });
  const list = (await call('GET', '/mcp')).data as Server[];
  const remote = list.find((s) => s.name === 'remote')!;
  assert.deepEqual([remote.transport, remote.url, remote.headerKeys], ['http', 'https://mcp.example/x', ['Authorization']]);
  assert.equal(list.find((s) => s.name === 'local')!.transport, 'stdio');
  assert.equal(JSON.parse(saved(remote.id).headers_json).Authorization, 'Bearer k');
  assert.equal((await call('POST', '/mcp/import', { servers: {} })).status, 400); // not the shape it reads
});

const skillZip = (name: string, body = 'Do it.') => new Blob([zipSync({ [`${name}/SKILL.md`]: strToU8(`---\nname: ${name}\ndescription: Says hi. Use when greeting.\n---\n${body}`), [`${name}/notes.txt`]: strToU8('hello') })]);

test('skills: a .zip or a folder installs, its files are listed and read, it is switched off and on, and deleted', async () => {
  const none = await upload('/skills/upload', new FormData());
  assert.deepEqual([none.status, none.data.error], [400, 'No .zip file selected']);

  const form = new FormData();
  form.append('file', skillZip('greet'), 'greet.zip');
  assert.deepEqual((await upload('/skills/upload', form)).data, { installed: ['greet'] });
  const folder = new FormData();
  folder.append('files', new Blob(['---\nname: tidy\ndescription: Tidies. Use when asked to tidy.\n---\n']), 'tidy/SKILL.md');
  folder.append('files', new Blob(['print(1)']), 'tidy/scripts/a.py');
  assert.deepEqual((await upload('/skills/upload-folder', folder)).data, { installed: ['tidy'] });
  assert.equal((await upload('/skills/upload-folder', new FormData())).status, 400);

  type Skill = { name: string; dir: string; enabled: boolean };
  const skills = async () => (await call('GET', '/skills')).data.skills as Skill[];
  assert.deepEqual((await skills()).map((s) => s.name).sort(), ['greet', 'tidy']);
  assert.deepEqual((await call('GET', '/skills/tidy/files')).data.files.sort(), ['SKILL.md', 'scripts/', 'scripts/a.py']);
  assert.equal((await call('GET', '/skills/greet/file?path=notes.txt')).data.text, 'hello');
  assert.notEqual((await call('GET', `/skills/greet/file?path=${encodeURIComponent('../tidy/SKILL.md')}`)).status, 200); // not outside its folder
  assert.equal((await call('GET', '/skills/nope/files')).status, 404);

  const greet = (await skills()).find((s) => s.name === 'greet')!;
  await call('PUT', '/skills/enabled', { dir: greet.dir, enabled: false });
  assert.equal((await skills()).find((s) => s.name === 'greet')!.enabled, false);
  await call('PUT', '/skills/enabled', { dir: greet.dir, enabled: true });
  assert.equal((await skills()).find((s) => s.name === 'greet')!.enabled, true);

  // PUT /skills/settings updates scope & manual independently and rejects unknown dir
  assert.equal((await call('PUT', '/skills/settings', { dir: path.join(SKILLS_DIR, 'missing'), scope: 'agent' })).status, 404);
  assert.equal((await call('PUT', '/skills/settings', { dir: greet.dir, scope: 'chat' })).status, 200);
  let updated = (await skills()).find((s) => s.name === 'greet')! as Skill & { scope: string; manual: boolean };
  assert.deepEqual([updated.scope, updated.manual], ['chat', false]);
  assert.equal((await call('PUT', '/skills/settings', { dir: greet.dir, manual: true })).status, 200);
  updated = (await skills()).find((s) => s.name === 'greet')! as Skill & { scope: string; manual: boolean };
  assert.deepEqual([updated.scope, updated.manual], ['chat', true]);
  assert.ok(get('SELECT 1 FROM skill_settings WHERE dir = ?', greet.dir));

  // only a folder right inside the skills folder can be deleted
  for (const dir of [SKILLS_DIR, path.join(SKILLS_DIR, '..'), dataDir, path.join(SKILLS_DIR, 'greet', '..', '..')])
    assert.equal((await call('DELETE', '/skills', { dir })).status, 400, dir);
  assert.ok(existsSync(SKILLS_DIR));
  assert.equal((await call('DELETE', '/skills', { dir: greet.dir })).status, 200);
  assert.equal(get('SELECT 1 FROM skill_settings WHERE dir = ?', greet.dir), undefined);
  assert.deepEqual((await skills()).map((s) => s.name), ['tidy']);
});

test('skills: made in the app, edited, downloaded and replaced in place', async () => {
  const md = (name: string, body = 'Steps.') => `---\nname: ${name}\ndescription: Writes. Use when asked to write.\n---\n${body}`;
  const form = (fields: Record<string, string>, files: Record<string, string> = {}) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    for (const [p, v] of Object.entries(files)) f.append('files', new Blob([v]), p);
    return f;
  };
  const fields = { name: 'scribe', description: 'Writes. Use when asked to write.', instructions: 'Steps.' };
  assert.equal((await upload('/skills/save', form({ ...fields, name: 'two words' }))).status, 400);
  assert.equal((await upload('/skills/save', form({ ...fields, instructions: ' ' }))).status, 400);
  assert.equal((await upload('/skills/save', form(fields, { '../out.txt': 'x' }))).status, 400); // nothing outside its folder
  assert.equal(existsSync(path.join(SKILLS_DIR, 'scribe')), false); // a bad path writes nothing
  assert.deepEqual((await upload('/skills/save', form(fields, { 'references/style.md': 'Short.', 'scripts/run.py': 'print(1)' }))).data, { name: 'scribe' });
  assert.equal((await upload('/skills/save', form(fields))).status, 409); // never over a skill already there
  assert.deepEqual((await call('GET', '/skills/scribe/files')).data.files.sort(), ['SKILL.md', 'references/', 'references/style.md', 'scripts/', 'scripts/run.py']);

  // an edit keeps the front matter it does not show, adds and removes files
  await call('PUT', '/skills/settings', { dir: path.join(SKILLS_DIR, 'scribe'), manual: true });
  await call('PUT', '/skills/scribe/file', { path: 'SKILL.md', text: md('scribe').replace('---\n', '---\nscope: chat\n') });
  const edited = await upload('/skills/save?edit=scribe', form({ ...fields, instructions: 'Better steps.', remove: '["scripts/run.py"]' }, { 'assets/logo.txt': 'L' }));
  assert.deepEqual(edited.data, { name: 'scribe' });
  assert.match((await call('GET', '/skills/scribe/file?path=SKILL.md')).data.text, /^---\nscope: chat\nname: scribe\n[\s\S]*Better steps\.\n$/);
  assert.deepEqual((await call('GET', '/skills/scribe/files')).data.files.sort(), ['SKILL.md', 'assets/', 'assets/logo.txt', 'references/', 'references/style.md', 'scripts/']);
  assert.equal((await upload('/skills/save?edit=scribe', form({ ...fields, remove: 'nope' }))).status, 400);

  // a new name in the front matter: the reply gives it, for the page's address
  assert.deepEqual((await call('PUT', '/skills/scribe/file', { path: 'SKILL.md', text: md('writer', 'New steps.') })).data, { name: 'writer' });
  assert.match((await call('GET', '/skills/writer/file?path=SKILL.md')).data.text, /New steps\./);
  assert.notEqual((await call('PUT', '/skills/writer/file', { path: '../tidy/SKILL.md', text: 'x' })).status, 200);
  assert.equal((await call('PUT', '/skills/writer/file', { path: 'new.md', text: 'x' })).status, 404); // existing files only

  const dl = await fetch(`${base}/skills/writer/download`);
  assert.equal(dl.headers.get('content-type'), 'application/zip');
  assert.deepEqual(Object.keys(unzipSync(new Uint8Array(await dl.arrayBuffer()))).sort(), ['scribe/SKILL.md', 'scribe/assets/logo.txt', 'scribe/references/style.md']);

  // Replace: the upload goes in the skill's own folder, whatever it is called; one skill only
  const zipForm = new FormData();
  zipForm.append('file', skillZip('greet', 'Replaced.'), 'greet.zip');
  assert.deepEqual((await upload('/skills/upload?into=writer', zipForm)).data, { installed: ['scribe'] });
  assert.match((await call('GET', '/skills/greet/file?path=SKILL.md')).data.text, /Replaced\./);
  assert.equal(existsSync(path.join(SKILLS_DIR, 'greet')), false);
  const two = new FormData();
  two.append('file', new Blob([zipSync({ 'a/SKILL.md': strToU8(md('a')), 'b/SKILL.md': strToU8(md('b')) })]), 'two.zip');
  assert.equal((await upload('/skills/upload?into=greet', two)).status, 400);
});

test('approvals: a call no longer waiting is a 404; "always" keys are listed and removed one by one', async () => {
  assert.equal((await call('POST', '/tool-calls/decide', { messageId: 'm', callId: 'c', decision: 'allow' })).status, 404);
  assert.equal((await call('POST', '/tool-calls/decide', { messageId: 'm', callId: 'c', decision: 'maybe' })).status, 400);
  run("INSERT INTO tool_allow (key) VALUES ('agent:/w:run:git status'), ('agent:web:nodejs.org')");
  assert.deepEqual((await call('GET', '/tool-allow')).data, ['agent:/w:run:git status', 'agent:web:nodejs.org']);
  await call('DELETE', '/tool-allow', { key: 'agent:web:nodejs.org' });
  assert.deepEqual((await call('GET', '/tool-allow')).data, ['agent:/w:run:git status']);
});
