import assert from 'node:assert/strict';
import { once } from 'node:events';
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
await once(mock.listen(0, '127.0.0.1'), 'listening');
const app = express().use(express.json()).use('/providers', providers).use(modelSettings);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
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
  const mine = (rows: { providerId: string; model: string; perSecond?: unknown }[]) => rows.filter((r) => r.providerId === prov.id);
  let r = await put([{ model: 'a', price: { input: 1, cached: null, output: 2 } }, { model: 'b', price: { input: 0.5, cached: 0.1, output: 1 } }]);
  assert.deepEqual(mine(r.data).map((x) => x.model).sort(), ['a', 'b']);
  r = await put([{ model: 'a', price: null }, { model: 'b', price: { input: 3, cached: null, output: 4 } }]);
  assert.deepEqual(mine(r.data), [{ providerId: prov.id, model: 'b', input: 3, cached: null, output: 4, perCall: null, picture: null, perSecond: null }]);
  // a price per call (a picture) stays when a model's Settings saves only the token prices
  await put([{ model: 'b', price: { input: 0, cached: null, output: 0, perCall: 0.003, picture: 30 } }]);
  r = await put([{ model: 'b', price: { input: 1, cached: null, output: 2 } }]);
  assert.deepEqual(mine(r.data), [{ providerId: prov.id, model: 'b', input: 1, cached: null, output: 2, perCall: 0.003, picture: 30, perSecond: null }]);
  // a video's price per second, for some resolutions only; kept when only the token prices are sent
  await put([{ model: 'b', price: { input: 1, cached: null, output: 2, perSecond: { '720p': 0.07, '*': 0.05 } } }]);
  r = await put([{ model: 'b', price: { input: 1, cached: null, output: 2 } }]);
  assert.deepEqual(mine(r.data)[0].perSecond, { '720p': 0.07, '*': 0.05 });
  r = await put([{ model: 'c', price: { input: 1, cached: null, output: 1 } }, { model: 'd', price: { input: -1, cached: null, output: 1 } }]);
  assert.equal(r.status, 400);
  assert.equal(mine((await call('GET', '/model-prices')).data).length, 1);
});

test('providers default and persist category (local, cloud, paid) while keeping location in sync', async () => {
  const router = (await call('POST', '/providers', { name: '9router', kind: 'openai', base_url: 'http://localhost:20128/v1' })).data;
  assert.equal(router.category, 'cloud');
  assert.equal(router.location, 'cloud');

  const ollama = (await call('POST', '/providers', { name: 'Ollama', kind: 'openai', base_url: 'http://localhost:11434/v1' })).data;
  assert.equal(ollama.category, 'local');
  assert.equal(ollama.location, 'local');

  const gemini = (await call('POST', '/providers', { name: 'Google Gemini', kind: 'gemini', base_url: 'https://generativelanguage.googleapis.com' })).data;
  assert.equal(gemini.category, 'paid');
  assert.equal(gemini.location, 'cloud');

  const colab = (await call('POST', '/providers', { name: 'Google Colab', kind: 'openai', base_url: 'https://xyz.trycloudflare.com/v1', category: 'cloud' })).data;
  assert.equal(colab.category, 'cloud');
  assert.equal(colab.location, 'cloud');

  const edited = (await call('PUT', `/providers/${colab.id}`, { name: 'Colab Paid', kind: 'openai', base_url: 'https://xyz.trycloudflare.com/v1', category: 'paid' })).data;
  assert.equal(edited.category, 'paid');
  assert.equal(edited.location, 'cloud');

  const switchedLocal = (await call('PUT', `/providers/${colab.id}`, { name: 'Local Box', kind: 'openai', base_url: 'http://localhost:1234/v1', category: 'local' })).data;
  assert.equal(switchedLocal.category, 'local');
  assert.equal(switchedLocal.location, 'local');

  for (const id of [router.id, ollama.id, gemini.id, colab.id]) await call('DELETE', `/providers/${id}`);
});

test('listModels parses OpenRouter, Groq, and Mistral metadata and filters non-chat models', async () => {
  const { listModels } = await import('../../src/models/providers.ts');
  const realFetch = globalThis.fetch;
  const mockResponses: Record<string, unknown> = {
    'https://openrouter.ai/api/v1/models': {
      data: [
        {
          id: 'anthropic/claude-sonnet-4.5',
          name: 'Claude Sonnet 4.5',
          context_length: 200000,
          architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
          reasoning: { supported_efforts: ['low', 'medium', 'high'] },
          pricing: { prompt: '0.000003', completion: '0.000015' },
        },
        {
          id: 'black-forest-labs/flux.2-pro',
          name: 'FLUX.2 Pro',
          architecture: { input_modalities: ['text'], output_modalities: ['image'] },
        },
      ],
    },
    'https://api.groq.com/openai/v1/models': {
      data: [
        { id: 'llama-3.3-70b-versatile', active: true, context_window: 131072 },
        { id: 'deprecated-model', active: false, context_window: 8192 },
        { id: 'whisper-large-v3', active: true, context_window: 448 },
      ],
    },
    'https://api.mistral.ai/v1/models': {
      data: [
        { id: 'mistral-large-latest', max_context_length: 128000, capabilities: { completion_chat: true, vision: true } },
        { id: 'mistral-embed', max_context_length: 8192, capabilities: { completion_chat: false } },
      ],
    },
  };
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    const body = mockResponses[u];
    return new Response(JSON.stringify(body ?? { data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  try {
    const orList = await listModels({ id: 'or', name: 'OpenRouter', kind: 'openai', base_url: 'https://openrouter.ai/api/v1', api_key: 'k', location: 'cloud', icon: '' });
    assert.equal(orList.length, 1);
    assert.equal(orList[0].id, 'anthropic/claude-sonnet-4.5');
    assert.equal(orList[0].name, 'Claude Sonnet 4.5');
    assert.equal(orList[0].vision, true);
    assert.equal(orList[0].maxContext, 200000);
    assert.deepEqual(orList[0].reasoning, ['low', 'medium', 'high']);

    const groqList = await listModels({ id: 'gq', name: 'Groq', kind: 'openai', base_url: 'https://api.groq.com/openai/v1', api_key: 'k', location: 'cloud', icon: '' });
    assert.deepEqual(
      groqList.map((m) => ({ id: m.id, maxContext: m.maxContext })),
      [{ id: 'llama-3.3-70b-versatile', maxContext: 131072 }],
    );

    const mistralList = await listModels({ id: 'ms', name: 'Mistral', kind: 'openai', base_url: 'https://api.mistral.ai/v1', api_key: 'k', location: 'cloud', icon: '' });
    assert.deepEqual(
      mistralList.map((m) => ({ id: m.id, maxContext: m.maxContext, vision: m.vision })),
      [{ id: 'mistral-large-latest', maxContext: 128000, vision: true }],
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('built-in llama.cpp is a fixed singleton: cannot duplicate, change kind, or delete, while renaming works', async () => {
  // seeded on db startup
  const list = (await call('GET', '/providers')).data as { id: string; kind: string; name: string }[];
  const builtin = list.find((p) => p.kind === 'llamacpp');
  assert.ok(builtin);

  // cannot create a second llamacpp provider
  const dup = await call('POST', '/providers', { name: 'Second llama', kind: 'llamacpp' });
  assert.equal(dup.status, 400);

  // cannot change built-in llamacpp kind
  const retype = await call('PUT', `/providers/${builtin.id}`, { name: 'Changed', kind: 'openai', base_url: 'http://localhost:11434/v1' });
  assert.equal(retype.status, 400);

  // cannot convert another provider into llamacpp
  const other = (await call('POST', '/providers', { name: 'Other', kind: 'openai', base_url: 'http://127.0.0.1:1/v1' })).data;
  const convert = await call('PUT', `/providers/${other.id}`, { name: 'Other', kind: 'llamacpp' });
  assert.equal(convert.status, 400);
  await call('DELETE', `/providers/${other.id}`);

  // cannot delete built-in llamacpp
  const del = await call('DELETE', `/providers/${builtin.id}`);
  assert.equal(del.status, 400);

  // renaming built-in llamacpp succeeds
  const renamed = await call('PUT', `/providers/${builtin.id}`, { name: 'Local Engine', kind: 'llamacpp' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.name, 'Local Engine');
});

test('paid provider persists guardrails, computes dailyUsage, preserves guard when omitted on PUT, and grants allow-once', async () => {
  const created = await call('POST', '/providers', {
    name: 'OpenAI Key',
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    category: 'paid',
    guard: { dailyTokenLimit: 120_000, manualOnly: true },
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.category, 'paid');
  assert.equal(created.data.guard.dailyTokenLimit, 120_000);
  assert.equal(created.data.guard.manualOnly, true);
  assert.deepEqual(created.data.dailyUsage, { used: 0, limit: 120_000, ratio: 0 });

  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', Date.now(), created.data.id, 'gpt-5', 'chat', 70_000, 10_000, 20_000);

  // Editing without sending guard keeps saved guard values and updates dailyUsage.
  const edited = await call('PUT', `/providers/${created.data.id}`, {
    name: 'OpenAI Renamed',
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    category: 'paid',
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.guard.dailyTokenLimit, 120_000);
  assert.equal(edited.data.dailyUsage.used, 80_000);

  const allow = await call('POST', `/providers/${created.data.id}/allow-once`, {});
  assert.equal(allow.status, 200);
  assert.deepEqual(allow.data, { ok: true });

  await call('DELETE', `/providers/${created.data.id}`);
});

test('provider catalog supports custom models, import-all restore/unhide, and deletes custom entries with provider', async () => {
  run("INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES ('cat', 'Catalog', 'openai', ?, '', 'cloud')", `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`);

  // Hide one and remove the other from upstream list.
  await call('PUT', '/providers/cat/hidden', { models: ['gemini-x'], hidden: true });
  await call('PUT', '/providers/cat/removed', { models: ['other'], removed: true });
  let listed = (await call('GET', '/providers/cat/models')).data as { id: string; hidden?: boolean; custom?: boolean }[];
  assert.deepEqual(listed.map((m) => [m.id, !!m.hidden]), [['gemini-x', true]]);

  // Add a custom model; it appears with custom: true.
  const addCustom = await call('POST', '/providers/cat/custom-models', { model: 'custom/fast-model', name: 'Fast Custom' });
  assert.equal(addCustom.status, 200);
  listed = (await call('GET', '/providers/cat/models')).data;
  const custom = listed.find((m) => m.id === 'custom/fast-model');
  assert.ok(custom && custom.custom === true);

  // Import-all restores removed and unhides hidden models.
  const imported = await call('POST', '/providers/cat/import-all', {});
  assert.equal(imported.status, 200);
  assert.equal(imported.data.restoredRemoved, 1);
  assert.equal(imported.data.unhidden, 1);
  listed = (await call('GET', '/providers/cat/models')).data;
  assert.deepEqual(listed.map((m) => [m.id, !!m.hidden]), [
    ['gemini-x', false],
    ['other', false],
    ['custom/fast-model', false],
  ]);

  // Delete custom model individually, and verify provider delete cleans up custom rows too.
  await call('DELETE', '/providers/cat/custom-models', { model: 'custom/fast-model' });
  listed = (await call('GET', '/providers/cat/models')).data;
  assert.equal(listed.some((m) => m.id === 'custom/fast-model'), false);

  await call('POST', '/providers/cat/custom-models', { model: 'custom/second' });
  await call('DELETE', '/providers/cat');
  assert.equal(db.prepare('SELECT count(*) AS n FROM model_custom').get()!.n, 0);
});

test('listModels caches upstream calls, deduplicates concurrent calls, bypasses on refresh, and invalidates on PUT/DELETE', async () => {
  const { listModels, clearModelListCache } = await import('../../src/models/providers.ts');
  clearModelListCache();

  let hits = 0;
  const counted = http.createServer((_req, res) => {
    hits++;
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'm1', object: 'model' }] }));
    }, 20);
  });
  await once(counted.listen(0, '127.0.0.1'), 'listening');
  const url = `http://127.0.0.1:${(counted.address() as AddressInfo).port}/v1`;

  try {
    const created = (await call('POST', '/providers', { name: 'CachedP', kind: 'openai', base_url: url })).data;
    const pid = created.id as string;

    // Concurrent calls hit upstream only once.
    const [a, b] = await Promise.all([
      call('GET', `/providers/${pid}/models`),
      call('GET', `/providers/${pid}/models`),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(hits, 1);

    // Subsequent call within TTL uses cache.
    await call('GET', `/providers/${pid}/models`);
    assert.equal(hits, 1);

    // Explicit ?refresh=1 bypasses cache and updates it.
    await call('GET', `/providers/${pid}/models?refresh=1`);
    assert.equal(hits, 2);
    await call('GET', `/providers/${pid}/models`);
    assert.equal(hits, 2);

    // Direct listModels({ refresh: true }) also bypasses cache.
    await listModels({ id: pid, name: 'CachedP', kind: 'openai', base_url: url, api_key: '', location: 'cloud', icon: '' }, { refresh: true });
    assert.equal(hits, 3);

    // PUT /providers/:id invalidates cache.
    await call('PUT', `/providers/${pid}`, { name: 'CachedP2', kind: 'openai', base_url: url });
    await call('GET', `/providers/${pid}/models`);
    assert.equal(hits, 4);

    // DELETE /providers/:id clears cache.
    await call('DELETE', `/providers/${pid}`);
    await listModels({ id: pid, name: 'CachedP2', kind: 'openai', base_url: url, api_key: '', location: 'cloud', icon: '' });
    assert.equal(hits, 5);
  } finally {
    clearModelListCache();
    counted.close();
  }
});
