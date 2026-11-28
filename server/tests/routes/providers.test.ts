import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { providers } = await import('../../src/routes/providers.ts');
const { modelSettings } = await import('../../src/routes/model-settings.ts');

// An OpenAI-compatible server with two models.
const mock = http.createServer((_req, res) =>
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'gemini-x', object: 'model' }, { id: 'other', object: 'model' }] })),
);
mock.listen(0);
const app = express().use(express.json()).use('/providers', providers).use(modelSettings);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};

test('a provider keeps the icon it was given or picked; a blank one goes back to the guess', async () => {
  const add = await call('POST', '/providers', { name: 'Gem', kind: 'openai', base_url: 'http://127.0.0.1:1/v1', icon: 'lobe:gemini' });
  assert.equal(add.data.icon, 'lobe:gemini');
  const id = add.data.id;
  const plain = (await call('POST', '/providers', { name: 'Plain', kind: 'openai', base_url: 'http://127.0.0.1:1/v1' })).data;
  assert.equal(plain.icon, '');

  await call('PUT', `/providers/${id}/icon`, { icon: '🍌' });
  assert.equal((await call('GET', '/providers')).data.find((p: { id: string }) => p.id === id).icon, '🍌');
  // editing the provider in Settings keeps the icon when the form does not send one
  await call('PUT', `/providers/${id}`, { name: 'Gem 2', kind: 'openai', base_url: 'http://127.0.0.1:1/v1' });
  assert.equal((await call('GET', '/providers')).data.find((p: { id: string }) => p.id === id).icon, '🍌');
  await call('PUT', `/providers/${id}/icon`, { icon: null });
  assert.equal((await call('GET', '/providers')).data.find((p: { id: string }) => p.id === id).icon, '');
  assert.equal((await call('PUT', `/providers/${id}/icon`, { icon: 'x'.repeat(65) })).status, 400);
});

test('a model keeps the icon the user picked until it is reset; a deleted provider takes its icons along', async () => {
  run("INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES ('p', 'P', 'openai', ?, '', 'cloud')", `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`);
  const icons = async () => Object.fromEntries((await call('GET', '/providers/p/models')).data.map((m: { id: string; icon?: string }) => [m.id, m.icon ?? null]));
  assert.deepEqual(await icons(), { 'gemini-x': null, other: null });

  await call('PUT', '/providers/p/icons', { model: 'gemini-x', icon: 'lobe:gemini' });
  await call('PUT', '/providers/p/icons', { model: 'other', icon: '🍌' });
  await call('PUT', '/providers/p/icons', { model: 'other', icon: '🦙' });
  assert.deepEqual(await icons(), { 'gemini-x': 'lobe:gemini', other: '🦙' });

  await call('PUT', '/providers/p/icons', { model: 'gemini-x', icon: null });
  assert.deepEqual(await icons(), { 'gemini-x': null, other: '🦙' });
  assert.equal((await call('PUT', '/providers/p/icons', { model: 'other', icon: 'x'.repeat(65) })).status, 400);

  await call('DELETE', '/providers/p');
  assert.equal(db.prepare('SELECT count(*) AS n FROM model_icons').get()!.n, 0);
});

test("a model list's per-token prices (OpenRouter) become prices per million; variable or missing ones none", async () => {
  const { priceOf } = await import('../../src/models/providers.ts');
  assert.deepEqual(priceOf({ prompt: '0.000003', completion: '0.000015', input_cache_read: '0.0000002' }), { input: 3, cached: 0.2, output: 15 });
  assert.deepEqual(priceOf({ prompt: '0', completion: '0' }), { input: 0, cached: null, output: 0 }); // a free model
  assert.equal(priceOf({ prompt: '-1', completion: '-1' }), undefined); // openrouter/auto: depends on the model it picks
  assert.equal(priceOf(undefined), undefined);
});

test('a removed model is left out of the list until it is brought back; a deleted provider takes the list along', async () => {
  run("INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES ('r', 'R', 'openai', ?, '', 'cloud')", `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`);
  const ids = async () => (await call('GET', '/providers/r/models')).data.map((m: { id: string }) => m.id);
  await call('PUT', '/providers/r/removed', { models: ['other'], removed: true });
  assert.deepEqual(await ids(), ['gemini-x']);
  assert.deepEqual((await call('GET', '/providers/r/removed')).data, ['other']);
  await call('PUT', '/providers/r/removed', { models: ['other'], removed: false });
  assert.deepEqual(await ids(), ['gemini-x', 'other']);
  await call('PUT', '/providers/r/removed', { models: ['other', 'gemini-x'], removed: true });
  await call('DELETE', '/providers/r');
  assert.equal(db.prepare('SELECT count(*) AS n FROM model_removed').get()!.n, 0);
});

test('prices of several models save at once; null forgets one; a bad one saves none', async () => {
  const { data: prov } = await call('POST', '/providers', { name: 'Priced', kind: 'openai', base_url: 'http://127.0.0.1:1/v1' });
  const put = (prices: unknown) => call('PUT', '/model-prices', { providerId: prov.id, prices });
  const mine = (rows: { providerId: string; model: string }[]) => rows.filter((r) => r.providerId === prov.id);
  let r = await put([{ model: 'a', price: { input: 1, cached: null, output: 2 } }, { model: 'b', price: { input: 0.5, cached: 0.1, output: 1 } }]);
  assert.deepEqual(mine(r.data).map((x) => x.model).sort(), ['a', 'b']);
  r = await put([{ model: 'a', price: null }, { model: 'b', price: { input: 3, cached: null, output: 4 } }]);
  assert.deepEqual(mine(r.data), [{ providerId: prov.id, model: 'b', input: 3, cached: null, output: 4, perCall: null }]);
  // a price per call (a picture) stays when a model's Settings saves only the token prices
  await put([{ model: 'b', price: { input: 0, cached: null, output: 0, perCall: 0.003 } }]);
  r = await put([{ model: 'b', price: { input: 1, cached: null, output: 2 } }]);
  assert.deepEqual(mine(r.data), [{ providerId: prov.id, model: 'b', input: 1, cached: null, output: 2, perCall: 0.003 }]);
  r = await put([{ model: 'c', price: { input: 1, cached: null, output: 1 } }, { model: 'd', price: { input: -1, cached: null, output: 1 } }]);
  assert.equal(r.status, 400);
  assert.equal(mine((await call('GET', '/model-prices')).data).length, 1);
});
