import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-m2-routes-'));
process.env.DATA_DIR = dataDir;

const { db, get, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { resetPaidGuardState } = await import('../../src/chat/paid-guard.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
const { setEmbedChoice } = await import('../../src/rag/embed.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { providers } = await import('../../src/routes/providers.ts');
const { llama } = await import('../../src/routes/llama.ts');

let upstreamCalls = 0;
const mockUpstream = http.createServer((req, res) => {
  upstreamCalls++;
  if (req.url?.endsWith('/models')) {
    return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'gpt-5', object: 'model' }] }));
  }
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const url = req.url ?? '';
    if (url.endsWith('/systemone') || url.endsWith('/decisions')) {
      return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ answers: { q: { type: 'choice', choice: 'code' } }, usage: { input_tokens: 5, output_tokens: 1 } }));
    }
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'gpt-5', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Newton Second Law' } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.write(chunk({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 4 } }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mockUpstream.listen(0, '127.0.0.1'), 'listening');
const mockUrl = `http://127.0.0.1:${(mockUpstream.address() as AddressInfo).port}/v1`;

const app = express()
  .use(express.json())
  .use('/notebooks', notebooks)
  .use('/settings', settings)
  .use('/providers', providers)
  .use('/', chat)
  .use('/', llama);

app.use(((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : (err as Error).message;
  res.status(status).json({ error: message, ...(err instanceof HttpError ? err.extra : undefined) });
}) as ErrorRequestHandler);

const server = app.listen(0, '127.0.0.1');

await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
  mockUpstream.closeAllConnections();
  mockUpstream.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  upstreamCalls = 0;
  resetPaidGuardState();
  setLocalOnlyMode(false);
  setEmbedChoice(null);
  run('DELETE FROM usage_log');
  run('DELETE FROM providers WHERE id LIKE ?', 'm2r-%');
  run('DELETE FROM summary_jobs');
  run('DELETE FROM source_summaries');
  run('DELETE FROM studio_outputs');
  run('DELETE FROM notebook_sources');
  run('DELETE FROM messages');
  run('DELETE FROM conversations');
  run('DELETE FROM attachments');
  run('DELETE FROM notebooks');
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // SSE or plain text
  }
  return { status: r.status, text, json };
};

function seedPaid(id = 'm2r-paid', guard: Record<string, unknown> = { manualOnly: true }) {
  run(
    'INSERT INTO providers (id, name, kind, base_url, api_key, location, category, icon, guard_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    `Paid-${id}`,
    'openai',
    mockUrl,
    'sk-test',
    'cloud',
    'paid',
    '',
    JSON.stringify(guard),
  );
}

test('M2.2: explicit user actions (POST summaries, POST /settings/title/test, POST /settings/decision/test) are allowed under manualOnly=true', async () => {
  seedPaid('m2r-paid', { manualOnly: true });
  const nb = (await call('POST', '/notebooks', { name: 'Physics' })).json.notebook as { id: string };
  const big = 'force equals mass times acceleration. '.repeat(2500);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'm2r-src', 'ch1.txt', 'text/plain', big.length, big, Date.now());
  run('INSERT INTO notebook_sources (notebook_id, attachment_id, added_at, selected, note) VALUES (?, ?, ?, 1, 0)', nb.id, 'm2r-src', Date.now());

  const sumRes = await call('POST', `/notebooks/${nb.id}/summaries`, { providerId: 'm2r-paid', model: 'gpt-5' });
  assert.equal(sumRes.status, 200, sumRes.text);

  const titleRes = await call('POST', '/settings/title/test', { choice: { providerId: 'm2r-paid', model: 'gpt-5' } });
  assert.equal(titleRes.status, 200, titleRes.text);
  assert.equal(titleRes.json.sample, 'Newton Second Law');

  const decRes = await call('POST', '/settings/decision/test', { choice: { providerId: 'm2r-paid', model: 'jev-1' } });
  assert.equal(decRes.status, 200, decRes.text);
  assert.equal(decRes.json.sample, 'code');
});

test('M2.2 & M2.3: POST summaries, studio, embedding/build & messages enforce daily quota synchronously with PAID_DAILY_QUOTA', async () => {
  seedPaid('m2r-quota', { manualOnly: true, dailyTokenLimit: 100 });
  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', Date.now(), 'm2r-quota', 'gpt-5', 'chat', 150, 0, 0);

  const nb = (await call('POST', '/notebooks', { name: 'Bio' })).json.notebook as { id: string };
  const big = 'cell biology text. '.repeat(2500);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'm2r-bio', 'bio.txt', 'text/plain', big.length, big, Date.now());
  run('INSERT INTO notebook_sources (notebook_id, attachment_id, added_at, selected, note) VALUES (?, ?, ?, 1, 0)', nb.id, 'm2r-bio', Date.now());

  const sumQuota = await call('POST', `/notebooks/${nb.id}/summaries`, { providerId: 'm2r-quota', model: 'gpt-5' });
  assert.equal(sumQuota.status, 429);
  assert.equal(sumQuota.json.code, 'PAID_DAILY_QUOTA');

  const studioQuota = await call('POST', `/notebooks/${nb.id}/studio`, { kind: 'flashcards', providerId: 'm2r-quota', model: 'gpt-5' });
  assert.equal(studioQuota.status, 429);
  assert.equal(studioQuota.json.code, 'PAID_DAILY_QUOTA');

  setEmbedChoice({ providerId: 'm2r-quota', model: 'text-embedding-3-small' });
  const buildQuota = await call('POST', '/settings/embedding/build');
  assert.equal(buildQuota.status, 429);
  assert.equal(buildQuota.json.code, 'PAID_DAILY_QUOTA');

  run('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, 1, 1)', 'm2r-conv', 'Test');
  const msgQuota = await call('POST', '/conversations/m2r-conv/messages', { providerId: 'm2r-quota', model: 'gpt-5', content: 'hi' });
  assert.equal(msgQuota.status, 429);
  assert.equal(msgQuota.json.code, 'PAID_DAILY_QUOTA');
  assert.equal(upstreamCalls, 0);
});

test('M6.3: through the routes, Allow once lets one message past the daily quota; Auto is refused under Manual pick only; turning it off lets Auto through', async () => {
  seedPaid('m2r-once', { manualOnly: true, dailyTokenLimit: 100 });
  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', Date.now(), 'm2r-once', 'gpt-5', 'chat', 150, 0, 0);
  run('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, 1, 1)', 'm2r-once-conv', 'Test');
  const send = () => call('POST', '/conversations/m2r-once-conv/messages', { providerId: 'm2r-once', model: 'gpt-5', content: 'hi' });
  assert.equal((await send()).json.code, 'PAID_DAILY_QUOTA');
  assert.equal((await call('POST', '/providers/m2r-once/allow-once')).status, 200);
  assert.equal((await send()).status, 200); // the one let through
  assert.equal((await send()).json.code, 'PAID_DAILY_QUOTA'); // used up
  assert.equal(upstreamCalls, 1);
  assert.equal((await call('POST', '/providers/no-such-provider/allow-once')).status, 404);

  seedPaid('m2r-auto', { manualOnly: true });
  run('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, 1, 1)', 'm2r-auto-conv', 'Test');
  const auto = await call('POST', '/conversations/m2r-auto-conv/messages', { providerId: 'm2r-auto', model: 'auto', content: 'hi' });
  assert.deepEqual([auto.status, auto.json.code], [400, 'PAID_MANUAL_ONLY']);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = 'm2r-auto-conv'")!.n, 0); // refused before anything is written
  run("UPDATE providers SET guard_json = ? WHERE id = 'm2r-auto'", JSON.stringify({ manualOnly: false }));
  assert.notEqual((await call('POST', '/conversations/m2r-auto-conv/messages', { providerId: 'm2r-auto', model: 'auto', content: 'hi' })).json.code, 'PAID_MANUAL_ONLY');
});

test('M2.3: POST /conversations/:id/messages enforces largePromptThreshold synchronously before inserting user message', async () => {
  seedPaid('m2r-large', { manualOnly: true, dailyTokenLimit: 0, largePromptThreshold: 500 });
  run('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, 1, 1)', 'm2r-conv-lg', 'Large');

  const oversized = 'token '.repeat(1200); // > 500 estimated tokens
  const blocked = await call('POST', '/conversations/m2r-conv-lg/messages', {
    providerId: 'm2r-large',
    model: 'gpt-5',
    content: oversized,
  });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.json.code, 'PAID_LARGE_PROMPT');
  assert.equal(get<{ n: number }>('SELECT count(*) AS n FROM messages WHERE conversation_id = ?', 'm2r-conv-lg')?.n, 0);
  assert.equal(upstreamCalls, 0);

  const confirmed = await call('POST', '/conversations/m2r-conv-lg/messages', {
    providerId: 'm2r-large',
    model: 'gpt-5',
    content: oversized,
    confirmLargePrompt: true,
  });
  assert.equal(confirmed.status, 200);
  assert.ok(confirmed.text.includes('Newton Second Law'));
});

test('M2.5: Local-only mode blocks provider model discovery/test, 9router custom endpoints, voice fetch, and HF llama download', async () => {
  seedPaid('m2r-cloud', {});
  setLocalOnlyMode(true);

  const modelsRes = await call('GET', '/providers/m2r-cloud/models');
  assert.equal(modelsRes.status, 400);
  assert.match(modelsRes.text, /Local only mode is on/);

  const testRes = await call('POST', '/providers/m2r-cloud/test');
  assert.equal(testRes.status, 400);
  assert.match(testRes.text, /Local only mode is on/);

  // Custom 9Router address on localhost:20128 must be treated as 'cloud' and blocked!
  const routerTabRes = await call('POST', '/settings/voice/models', {
    providerId: 'custom',
    custom: { api: 'openai', baseUrl: 'http://localhost:20128/v1', apiKey: '' },
  });
  assert.equal(routerTabRes.status, 400);
  assert.match(routerTabRes.text, /Local only mode is on/);

  const dlRes = await call('POST', '/llama/download', { model: 'ggml-org/gemma-3-4b-it-GGUF:Q4_K_M' });
  assert.equal(dlRes.status, 400);
  assert.match(dlRes.text, /Local only mode is on/);

  // GET /settings/voice/voices with saved HeyGen must NOT fetch outbound under localOnlyMode
  let heygenFetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((url: string | URL, init?: RequestInit) => {
    if (String(url).includes('heygen.test')) {
      heygenFetchCalled = true;
      return Promise.resolve(Response.json({ voices: [] }));
    }
    return origFetch(url, init);
  }) as typeof fetch;
  try {
    setLocalOnlyMode(false);
    await call('PUT', '/settings/voice', {
      choice: { providerId: 'custom', model: 'heygen-voice-1-turbo-free', custom: { api: 'heygen', baseUrl: 'https://heygen.test', apiKey: 'hk' } },
    });
    heygenFetchCalled = false;
    setLocalOnlyMode(true);
    const voicesRes = await origFetch(`${base}/settings/voice/voices`);
    assert.equal(voicesRes.status, 200);
    assert.equal(heygenFetchCalled, false);
  } finally {
    globalThis.fetch = origFetch;
  }

  assert.equal(upstreamCalls, 0);
});
