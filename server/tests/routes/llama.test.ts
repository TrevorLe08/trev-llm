import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// /api/llama routes that work without llama.cpp itself: settings and per-model load settings, checked before saving.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { llama } = await import('../../src/routes/llama.ts');

const app = express().use(express.json()).use('/', llama);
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

test('settings: a binary or folder that is not there is refused and nothing changes; real ones are kept and their models counted', async () => {
  const before = (await call('GET', '/llama')).data.settings;
  const missingBin = await call('PUT', '/llama/settings', { ...before, binary: path.join(dataDir, 'no-such-llama-server.exe') });
  assert.deepEqual([missingBin.status, missingBin.data.error], [400, 'No llama-server file at this path']);
  const missingDir = await call('PUT', '/llama/settings', { ...before, modelDirs: [path.join(dataDir, 'nowhere')] });
  assert.equal(missingDir.status, 400);
  assert.match(missingDir.data.error, /Folder not found: .*nowhere/);
  assert.deepEqual((await call('GET', '/llama')).data.settings, before);

  const models = path.join(dataDir, 'my-models');
  mkdirSync(models);
  writeFileSync(path.join(models, 'tiny-Q4_K_M.gguf'), 'gguf');
  const ok = await call('PUT', '/llama/settings', { ...before, modelDirs: [models] });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.data.settings.modelDirs, [models]);
  assert.equal(ok.data.files, 1);
});

test('load settings: an option the app sets itself, or a line that is not "key = value", is refused and not saved', async () => {
  for (const config of [{ extra: 'model = /etc/passwd' }, { extra: 'api-key = x' }, { extra: '[other]' }, { 'flash-attn': 'yes' }, { threads: 0 }])
    assert.equal((await call('PUT', '/llama/config', { model: 'tiny', config })).status, 400, JSON.stringify(config));
  assert.equal((await call('GET', '/llama/config')).data.tiny, undefined);
  const saved = await call('PUT', '/llama/config', { model: 'tiny', config: { 'ctx-size': 4096, extra: 'temp = 0.5' } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.tiny, { 'ctx-size': 4096, extra: 'temp = 0.5' });
});

test('download: only "author/repo[:quant]" names go to Hugging Face', async () => {
  for (const model of ['../../etc', 'just-a-name', 'a/b/c', 'a/b:c d', 'https://evil.example/x'])
    assert.equal((await call('POST', '/llama/download', { model })).status, 400, model);
});
