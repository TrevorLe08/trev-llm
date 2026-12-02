import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-m4-routes-'));
process.env.DATA_DIR = dataDir;

const { db, get, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { providers } = await import('../../src/routes/providers.ts');
const { tools } = await import('../../src/routes/tools.ts');

const app = express().use(express.json()).use('/providers', providers).use('/', tools);
app.use(((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError ? 400 : 500;
  res.status(status).json({ error: (err as Error).message });
}) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, unknown> };
};

test('M4.1: DELETE /providers/:id also forgets its stars, prices and per-model settings', async () => {
  const id = (await call('POST', '/providers', { name: 'Gone', kind: 'openai', base_url: 'https://gone.example/v1', api_key: 'k' })).json.id as string;
  run('INSERT INTO model_stars VALUES (?, ?)', id, 'm');
  run('INSERT INTO model_prices (provider_id, model, input, cached, output) VALUES (?, ?, 1, NULL, 2)', id, 'm');
  run("INSERT INTO model_settings (provider_id, model, system_prompt, params_json) VALUES (?, ?, 'be brief', '{}')", id, 'm');
  assert.equal((await call('DELETE', `/providers/${id}`)).status, 200);
  for (const table of ['providers', 'model_stars', 'model_prices', 'model_settings'])
    assert.equal(get<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ${table === 'providers' ? 'id' : 'provider_id'} = ?`, id)!.n, 0, table);
});

test('M4.1: POST /mcp/import with one bad entry adds none of them', async () => {
  const before = get<{ n: number }>('SELECT count(*) AS n FROM mcp_servers')!.n;
  const bad = await call('POST', '/mcp/import', { mcpServers: { good: { command: 'node', args: ['a.js'] }, broken: { command: '' } } });
  assert.equal(bad.status, 400);
  assert.equal(get<{ n: number }>('SELECT count(*) AS n FROM mcp_servers')!.n, before);

  const ok = await call('POST', '/mcp/import', { mcpServers: { one: { command: 'node' }, two: { url: 'https://mcp.example/x' } } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.added, ['one', 'two']);
  assert.equal(get<{ n: number }>('SELECT count(*) AS n FROM mcp_servers')!.n, before + 2);
});
