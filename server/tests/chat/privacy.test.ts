import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
const { defaultLocation } = await import('../../src/core/location.ts');
const { requireUnlocked } = await import('../../src/core/auth.ts');
const { auth } = await import('../../src/routes/auth.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { assertMayUse, isLocalConversation, mayUseHelper, setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
const { resolveAgentModel } = await import('../../src/agent/models.ts');

const app = express()
  .use(express.json())
  .use('/api/auth', auth)
  .use('/api', requireUnlocked)
  .use('/api/conversations', conversations)
  .use('/api/projects', projects);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown, cookie = '') => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
};

test('providers are labelled local or cloud from their kind and address', () => {
  assert.equal(defaultLocation('llamacpp', ''), 'local');
  assert.equal(defaultLocation('openai', 'http://192.168.1.5:11434/v1'), 'cloud'); // another machine
  assert.equal(defaultLocation('openai', 'http://127.0.0.1:11434/v1'), 'local'); // Ollama
  assert.equal(defaultLocation('openai', 'http://localhost:20128/v1'), 'cloud'); // 9router forwards to the internet
  assert.equal(defaultLocation('openai', 'https://api.openai.com/v1'), 'cloud');
  // the seeded providers got theirs on start
  assert.equal(get<{ location: string }>("SELECT location FROM providers WHERE id = '9router'")?.location, 'cloud');
  assert.equal(get<{ location: string }>("SELECT location FROM providers WHERE id = 'llamacpp'")?.location, 'local');
  assert.equal(get("SELECT 1 FROM providers WHERE kind = 'lmstudio'"), undefined); // no longer offered
});

test('cloud providers are refused in local-only mode and in local-only projects', async () => {
  const cloud = { id: 'c', name: 'Cloud', kind: 'openai' as const, base_url: '', api_key: '', location: 'cloud' as const, icon: '' };
  const local = { ...cloud, id: 'l', name: 'Local', location: 'local' as const };

  setLocalOnlyMode(true);
  assert.throws(() => assertMayUse(cloud), /Local only mode is on/);
  assert.doesNotThrow(() => assertMayUse(local));
  setLocalOnlyMode(false);
  assert.doesNotThrow(() => assertMayUse(cloud));

  const p = (await call('POST', '/projects', { name: 'Secret' })).data.project.id;
  await call('PATCH', `/projects/${p}`, { localOnly: true });
  const inside = (await call('POST', '/conversations', { projectId: p })).data.conversation;
  assert.throws(() => assertMayUse(cloud, inside), /Trev "Secret" is local only/);
  assert.doesNotThrow(() => assertMayUse(local, inside));

  // a chat that already went to a cloud model can't be moved in
  const used = (await call('POST', '/conversations')).data.conversation.id;
  run("UPDATE conversations SET provider_id = '9router' WHERE id = ?", used);
  const moved = await call('PATCH', `/conversations/${used}`, { projectId: p });
  assert.equal(moved.status, 400);
  assert.match(moved.data.error, /local only, and this chat already uses a cloud provider/);
});

test('deleting a chat deletes its files, unless something else still uses them', async () => {
  const file = (id: string) => {
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, `${id}.txt`, 'text/plain', 1, 'secret text', Date.now());
    writeFileSync(path.join(UPLOAD_DIR, id), 'x');
  };
  file('only-here');
  file('shared');
  const msg = (conv: string, ids: string[]) =>
    run(
      'INSERT INTO messages (id, conversation_id, role, content, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      `${conv}-${ids.join()}`, conv, 'user', 'hi', JSON.stringify(ids.map((id) => ({ id }))), Date.now(),
    );
  const a = (await call('POST', '/conversations')).data.conversation.id;
  const b = (await call('POST', '/conversations')).data.conversation.id;
  msg(a, ['only-here', 'shared']);
  msg(b, ['shared']);

  await call('DELETE', `/conversations/${a}`);
  assert.equal(existsSync(path.join(UPLOAD_DIR, 'only-here')), false);
  assert.equal(get("SELECT 1 FROM attachments WHERE id = 'only-here'"), undefined);
  assert.equal(existsSync(path.join(UPLOAD_DIR, 'shared')), true); // chat b still has it
  await call('DELETE', `/conversations/${b}`);
  assert.equal(existsSync(path.join(UPLOAD_DIR, 'shared')), false);
});

test('app lock: a password locks the API until this browser unlocks it', async () => {
  assert.equal((await call('GET', '/conversations')).status, 200); // no password yet

  const set = await call('PUT', '/auth/password', { next: 'hunter22' });
  assert.equal(set.data.enabled, true);
  const locked = await call('GET', '/conversations');
  assert.equal(locked.status, 401);
  assert.equal(locked.data.locked, true);
  assert.equal((await call('GET', '/conversations', undefined, set.cookie)).status, 200); // the browser that set it

  assert.equal((await call('POST', '/auth/unlock', { password: 'wrong' })).status, 401);
  const unlocked = await call('POST', '/auth/unlock', { password: 'hunter22' });
  assert.equal((await call('GET', '/conversations', undefined, unlocked.cookie)).status, 200);

  await call('POST', '/auth/lock', undefined, unlocked.cookie);
  assert.equal((await call('GET', '/conversations', undefined, unlocked.cookie)).status, 401);

  assert.equal((await call('PUT', '/auth/password', { current: 'nope', next: null }, set.cookie)).status, 401);
  assert.equal((await call('PUT', '/auth/password', { current: 'hunter22', next: null }, set.cookie)).data.enabled, false);
  assert.equal((await call('GET', '/conversations')).status, 200);
});

test('mayUseHelper: local conversation blocks cloud helpers while keeping local helpers active', () => {
  const cloud = { id: '9router', name: '9router', kind: 'openai' as const, base_url: 'http://localhost:20128/v1', api_key: '', location: 'cloud' as const, icon: '' };
  const local = { id: 'llamacpp', name: 'llama.cpp', kind: 'llamacpp' as const, base_url: '', api_key: '', location: 'local' as const, icon: '' };

  run("INSERT INTO conversations (id, title, provider_id, created_at, updated_at) VALUES ('conv-helper-switch', 'Helper', 'llamacpp', 0, 0)");
  const conv = { id: 'conv-helper-switch', provider_id: 'llamacpp' } as never;

  assert.equal(isLocalConversation(conv), true);
  assert.equal(mayUseHelper(cloud, conv), false);
  assert.equal(mayUseHelper(local, conv), true);

  // resolveAgentModel respects mayUseHelper for local conversations
  assert.equal(resolveAgentModel({ providerId: '9router', model: 'gpt-5' }, conv), null);
  assert.equal(resolveAgentModel({ providerId: 'llamacpp', model: 'qwen-local' }, conv)?.provider.id, 'llamacpp');

  // Switching the conversation's provider in DB to cloud immediately re-enables cloud helpers
  run("UPDATE conversations SET provider_id = '9router' WHERE id = 'conv-helper-switch'");
  assert.equal(isLocalConversation(conv), false);
  assert.equal(mayUseHelper(cloud, conv), true);
  assert.equal(resolveAgentModel({ providerId: '9router', model: 'gpt-5' }, conv)?.provider.id, '9router');
});
