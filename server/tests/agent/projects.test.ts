import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-ap-test-'));
process.env.DATA_DIR = dataDir;
const { db } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { agentProjects } = await import('../../src/routes/agent-projects.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { agentPrompt, agentTools, inWorkspace, workspaceRoots } = await import('../../src/agent/tools.ts');
const { hasGit, markEnd, review, snapshot, undo } = await import('../../src/agent/snapshot.ts');

const rootParent = mkdtempSync(path.join(tmpdir(), 'webgenai-ap-dirs-'));
const mk = (...parts: string[]) => {
  const p = path.join(rootParent, ...parts);
  mkdirSync(p, { recursive: true });
  return realpathSync(p);
};
const dirA = mk('frontend');
const dirB = mk('backend');
const dirC = mk('extra', 'frontend');
const nestedA = mk('frontend', 'nested');

writeFileSync(path.join(dirA, 'app.ts'), 'export const hello = "front";\n');
writeFileSync(path.join(dirB, 'server.ts'), 'export const api = "back";\n');

const app = express()
  .use(express.json())
  .use('/agent-projects', agentProjects)
  .use('/conversations', conversations);
app.use(((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : err.message;
  res.status(status).json({ error: message });
}) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(rootParent, { recursive: true, force: true });
});

async function req(method: string, url: string, body?: unknown) {
  const r = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: (await r.json()) as Record<string, unknown> };
}

test('agent-projects CRUD: single/multi-folder, auto-naming, dedupe, nested rejection, delete with conversations', async () => {
  // Reject nested folders
  const nestedRes = await req('POST', '/agent-projects', { dirs: [dirA, nestedA] });
  assert.equal(nestedRes.status, 400);
  assert.match(String(nestedRes.json.error), /already inside/);

  // Create multi-folder project with duplicate path deduplicated and auto-named
  const created = await req('POST', '/agent-projects', { dirs: [dirA, dirB, dirA] });
  assert.equal(created.status, 200);
  const p = created.json as { id: string; name: string; dirs: string[] };
  assert.equal(p.name, 'frontend + backend');
  assert.deepEqual(p.dirs, [dirA, dirB]);

  // Create conversation linked to project
  const convRes = await req('POST', '/conversations', { agentProjectId: p.id, agent: { approval: 'ask' } });
  assert.equal(convRes.status, 200);
  const conv = (convRes.json as { conversation: { id: string; agent_dir: string; agent_project_id: string; agent_dirs: string[]; agent_project_name: string } }).conversation;
  assert.equal(conv.agent_project_id, p.id);
  assert.equal(conv.agent_dir, dirA);
  assert.deepEqual(conv.agent_dirs, [dirA, dirB]);
  assert.equal(conv.agent_project_name, 'frontend + backend');

  // Edit project: rename and add 3rd folder (with same basename -> disambiguated)
  const patched = await req('PATCH', `/agent-projects/${p.id}`, { name: 'Fullstack', dirs: [dirB, dirA, dirC] });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.name, 'Fullstack');
  assert.deepEqual(patched.json.dirs, [dirB, dirA, dirC]);

  // Existing conversation reflects updated dirs and updated primary agent_dir
  const convGet = await req('GET', `/conversations/${conv.id}`);
  assert.equal(convGet.status, 200);
  const updatedConv = (convGet.json as { conversation: { agent_dir: string; agent_dirs: string[]; agent_project_name: string } }).conversation;
  assert.equal(updatedConv.agent_dir, dirB);
  assert.deepEqual(updatedConv.agent_dirs, [dirB, dirA, dirC]);
  assert.equal(updatedConv.agent_project_name, 'Fullstack');

  // List projects
  const list = await fetch(`${base}/agent-projects`).then((r) => r.json() as Promise<{ id: string }[]>);
  assert.ok(list.some((x) => x.id === p.id));

  // Delete project also deletes its linked conversations
  const del = await req('DELETE', `/agent-projects/${p.id}`);
  assert.equal(del.status, 200);
  const gone = await req('GET', `/conversations/${conv.id}`);
  assert.equal(gone.status, 404);
});

test('inWorkspace security: alias prefixing, absolute paths, .git block, outside rejection, symlink escape', async (t) => {
  const roots = workspaceRoots([dirA, dirB, dirC]);
  assert.deepEqual(
    roots.map((r) => r.name),
    ['frontend', 'backend', 'frontend-2'],
  );

  // Alias prefixing
  const r1 = inWorkspace(roots, 'frontend/app.ts', false);
  assert.equal(r1.full, path.join(dirA, 'app.ts'));
  assert.equal(r1.display, 'frontend/app.ts');

  const r2 = inWorkspace(roots, 'frontend-2/new.txt', true, true);
  assert.equal(r2.full, path.join(dirC, 'new.txt'));
  assert.equal(r2.display, 'frontend-2/new.txt');

  // Absolute path inside one of the roots
  const rAbs = inWorkspace(roots, path.join(dirB, 'server.ts'), false);
  assert.equal(rAbs.full, path.join(dirB, 'server.ts'));
  assert.equal(rAbs.display, 'backend/server.ts');

  // Outside all project folders
  assert.throws(() => inWorkspace(roots, path.join(tmpdir(), 'outside.txt')), /outside the project folders/);
  assert.throws(() => inWorkspace(roots, 'frontend/../backend/server.ts'), /outside the working folder/);
  assert.throws(() => inWorkspace(roots, 'unknown/file.ts', true, true), /must start with a project folder name/);

  // .git write protection
  assert.throws(() => inWorkspace(roots, 'backend/.git/config', true), /\.git/);

  // Symlink escape
  const outside = mkdtempSync(path.join(tmpdir(), 'webgenai-ap-out-'));
  writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  try {
    symlinkSync(outside, path.join(dirB, 'escape'), 'junction');
  } catch {
    rmSync(outside, { recursive: true, force: true });
    return t.skip('this computer does not let a program make links');
  }
  try {
    assert.throws(() => inWorkspace(roots, 'backend/escape/secret.txt'), /outside the working folder/);
  } finally {
    rmSync(path.join(dirB, 'escape'), { force: true, recursive: false });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('multi-folder ws_list, ws_search, ws_read, ws_write, ws_edit, run_command with folder', async () => {
  const dirs = [dirA, dirB];
  const prompt = agentPrompt(dirs);
  assert.match(prompt, /across 2 project folders/);
  assert.match(prompt, /frontend\/app\.ts/);
  assert.match(prompt, /backend\/server\.ts/);

  const tools = new Map(agentTools(dirs, 'all'));
  const sig = new AbortController().signal;

  const listed = await tools.get('ws_list')!.run({}, sig);
  assert.equal(listed.ok, true);
  assert.match(listed.text, /frontend\/app\.ts/);
  assert.match(listed.text, /backend\/server\.ts/);

  const searched = await tools.get('ws_search')!.run({ query: 'export const' }, sig);
  assert.equal(searched.ok, true);
  assert.match(searched.text, /frontend\/app\.ts:1:/);
  assert.match(searched.text, /backend\/server\.ts:1:/);

  const readB = await tools.get('ws_read')!.run({ path: 'backend/server.ts' }, sig);
  assert.equal(readB.ok, true);
  assert.match(readB.text, /api = "back"/);

  const wrote = await tools.get('ws_write')!.run({ path: 'frontend/extra.txt', content: 'line1\n' }, sig);
  assert.equal(wrote.ok, true);
  assert.equal(readFileSync(path.join(dirA, 'extra.txt'), 'utf8'), 'line1\n');

  const edited = await tools.get('ws_edit')!.run({ path: 'backend/server.ts', old_str: '"back"', new_str: '"updated"' }, sig);
  assert.equal(edited.ok, true);
  assert.match(readFileSync(path.join(dirB, 'server.ts'), 'utf8'), /"updated"/);

  const cmd = await tools.get('run_command')!.run(
    { command: process.platform === 'win32' ? '(Get-Location).Path' : 'pwd', folder: 'backend' },
    sig,
  );
  assert.equal(cmd.ok, true);
  assert.ok(cmd.text.toLowerCase().includes(dirB.toLowerCase()), cmd.text);
});

test('multi-folder snapshot, review, and undo (single-file and whole run)', async (t) => {
  if (!(await hasGit())) return t.skip('git is not installed');
  const convId = 'multi-snap-test';
  const dirs = [dirA, dirB];

  // Ensure baseline files
  writeFileSync(path.join(dirA, 'keep.txt'), 'beforeA\n');
  writeFileSync(path.join(dirB, 'keep.txt'), 'beforeB\n');

  await snapshot(convId, dirs, 'r1');

  writeFileSync(path.join(dirA, 'keep.txt'), 'afterA\n');
  writeFileSync(path.join(dirA, 'addedA.txt'), 'newA\n');
  writeFileSync(path.join(dirB, 'keep.txt'), 'afterB\n');
  await markEnd(convId, dirs);

  const rev = await review(convId, dirs, ['r1']);
  assert.deepEqual(rev.runs, ['r1']);
  assert.deepEqual(
    rev.files.map((f) => f.path),
    ['backend/keep.txt', 'frontend/addedA.txt', 'frontend/keep.txt'],
  );

  const diffA = await review(convId, dirs, ['r1'], 'r1', 'frontend/keep.txt');
  assert.match(diffA.patch ?? '', /-beforeA/);
  assert.match(diffA.patch ?? '', /\+afterA/);

  // Single-file undo across multi-root
  const one = await undo(convId, dirs, 'r1', ['frontend/addedA.txt']);
  assert.deepEqual(one.removed, ['frontend/addedA.txt']);
  assert.equal(existsSync(path.join(dirA, 'addedA.txt')), false);
  assert.equal(readFileSync(path.join(dirA, 'keep.txt'), 'utf8'), 'afterA\n');

  // Whole undo restores both folders
  const allUndone = await undo(convId, dirs, 'r1');
  assert.ok(allUndone.restored.includes('frontend/keep.txt'));
  assert.ok(allUndone.restored.includes('backend/keep.txt'));
  assert.equal(readFileSync(path.join(dirA, 'keep.txt'), 'utf8'), 'beforeA\n');
  assert.equal(readFileSync(path.join(dirB, 'keep.txt'), 'utf8'), 'beforeB\n');
});
