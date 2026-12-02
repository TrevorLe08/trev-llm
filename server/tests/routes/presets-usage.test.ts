import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// /api/presets and /api/usage as the page calls them.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { presets } = await import('../../src/routes/presets.ts');
const { usage } = await import('../../src/routes/usage.ts');
const { logUsage } = await import('../../src/core/usage.ts');

const app = express().use(express.json()).use('/presets', presets).use('/usage', usage);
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
type Preset = { id: string; name: string; system_prompt: string; params: Record<string, unknown> };

test('presets: added, listed by name, changed and deleted; a nameless or badly set one is refused and nothing is written', async () => {
  run('DELETE FROM presets');
  await call('POST', '/presets', { name: 'Tutor', system_prompt: 'Teach step by step.', params: { temperature: 0.3 } });
  const list = (await call('POST', '/presets', { name: '  Coder ', system_prompt: '', params: {} })).data as Preset[];
  assert.deepEqual(list.map((p) => p.name), ['Coder', 'Tutor']); // by name, trimmed
  const tutor = list.find((p) => p.name === 'Tutor')!;
  assert.equal(tutor.params.temperature, 0.3);

  const changed = (await call('PUT', `/presets/${tutor.id}`, { name: 'Tutor', system_prompt: 'Shorter.', params: {} })).data as Preset[];
  assert.equal(changed.find((p) => p.id === tutor.id)!.system_prompt, 'Shorter.');

  for (const bad of [{ name: '   ', system_prompt: '', params: {} }, { name: 'x', params: {} }, { name: 'x', system_prompt: '', params: { temperature: 'hot' } }])
    assert.equal((await call('POST', '/presets', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await call('PUT', `/presets/${tutor.id}`, { name: '', system_prompt: '', params: {} })).status, 400);
  assert.deepEqual(((await call('GET', '/presets')).data as Preset[]).map((p) => p.name), ['Coder', 'Tutor']);

  assert.deepEqual(((await call('DELETE', `/presets/${tutor.id}`)).data as Preset[]).map((p) => p.name), ['Coder']);
});

test('usage: the range, page and tags of the query narrow the report; a bad range or page falls back, not a 500', async () => {
  run('DELETE FROM usage_log');
  logUsage({ kind: 'chat' }, 'p', 'small', { input: 100, output: 10 });
  logUsage({ kind: 'search' }, 'p', 'small', { input: 50, output: 5 });
  logUsage({ kind: 'embed' }, 'e', 'bge', { input: 30, output: 0 });
  run("INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, 'p', 'small', 'chat', 7, 0, 0)", Date.now() - 3 * 86_400_000);
  const req = async (q: string) => (await call('GET', `/usage?${q}`)).data as { totals: { requests: number; input: number } };

  assert.equal((await req('range=today')).totals.requests, 3);
  assert.equal((await req('range=7d')).totals.requests, 4);
  assert.equal((await req('range=forever')).totals.requests, 3); // unknown range: today
  assert.equal((await req('range=all&kind=chat')).totals.requests, 2);
  assert.equal((await req('range=all&kind=chat&kind=search')).totals.requests, 3); // repeated: any of them
  assert.equal((await req('range=all&kind=!chat')).totals.requests, 2); // "!": left out
  assert.equal((await req('range=all&model=bge')).totals.input, 30);
  assert.equal((await req('range=all&q=SMA')).totals.requests, 3); // the model's name, any case
  for (const q of ['page=-1', 'page=abc', 'page=1e9', `q=${'x'.repeat(500)}`]) assert.equal((await call('GET', `/usage?range=all&${q}`)).status, 200, q);
});
