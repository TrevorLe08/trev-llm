import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// The plans an agent showed for an OK, kept as Markdown (agent/plans.ts), and the route the page reads one with.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { PLANS_DIR, readPlan, savePlan } = await import('../../src/agent/plans.ts');
const { conversations } = await import('../../src/routes/conversations.ts');

const app = express().use(express.json()).use('/conversations', conversations);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const ask = (id: string, args: unknown) => ({ id, name: 'ask_user', args: typeof args === 'string' ? args : JSON.stringify(args), status: 'pending' as const });

test('a plan is kept trimmed under its chat and call, read back as written; nothing is kept for no plan or bad JSON', () => {
  savePlan('chat-a', ask('call_1', { question: 'OK?', plan: '\n# Plan\n1. Read\n2. Write\n\n' }));
  assert.equal(readPlan('chat-a', 'call_1'), '# Plan\n1. Read\n2. Write\n');
  assert.equal(readPlan('chat-a', 'call_2'), null); // never saved
  for (const [id, args] of [['c3', { question: 'no plan' }], ['c4', { plan: '   ' }], ['c5', { plan: 42 }], ['c6', '{broken']] as const) {
    savePlan('chat-b', ask(id, args));
    assert.equal(readPlan('chat-b', id), null, id);
  }
  assert.ok(!existsSync(path.join(PLANS_DIR, 'chat-b'))); // not even its folder
});

test('a call id that would leave the folder is neither written nor read', () => {
  for (const id of ['../escape', '..\\escape', 'a/b', 'x.md', '']) {
    savePlan('chat-c', ask(id, { plan: 'evil' }));
    assert.equal(readPlan('chat-c', id), null, id);
  }
  assert.deepEqual(readdirSync(dataDir).filter((f) => f.startsWith('escape')), []);
  assert.ok(!existsSync(path.join(PLANS_DIR, 'escape.md')));
});

test('GET /conversations/:id/plans/:call: the text, 404 once cleaned up, and 404 for a chat that does not exist', async () => {
  run("INSERT INTO conversations (id, title, created_at, updated_at, agent_dir) VALUES ('run-1', 'Run', 1, 1, '')");
  savePlan('run-1', ask('call_9', { plan: 'Step one' }));
  const ok = await fetch(`${base}/conversations/run-1/plans/call_9`);
  assert.deepEqual([ok.status, await ok.json()], [200, { text: 'Step one\n' }]);
  rmSync(path.join(PLANS_DIR, 'run-1'), { recursive: true });
  assert.equal((await fetch(`${base}/conversations/run-1/plans/call_9`)).status, 404);
  assert.equal((await fetch(`${base}/conversations/nope/plans/call_9`)).status, 404);
});
