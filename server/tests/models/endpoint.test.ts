import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { choiceProvider, pcmWav, publicChoice, withSavedKey } = await import('../../src/models/endpoint.ts');
const { googleBase } = await import('../../src/models/gemini.ts');
const { speak } = await import('../../src/chat/speech.ts');
const { embed } = await import('../../src/rag/embed.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');

// A mock of Google's own API (/v1beta/…, key in x-goog-api-key) and of an OpenAI-style one (/v1/…, Bearer key).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const seen: { url: string; key: string; body: Record<string, unknown> }[] = [];
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    seen.push({ url: req.url!, key: String(req.headers['x-goog-api-key'] ?? req.headers.authorization ?? ''), body: raw ? JSON.parse(raw) : {} });
    const json = (v: unknown, status = 200) => void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));
    if (req.url!.startsWith('/v1beta/') && req.headers['x-goog-api-key'] !== 'g-key') return json({ error: { message: 'API key not valid' } }, 400);
    if (req.url!.startsWith('/v1beta/models?'))
      return json({
        models: [
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        ],
      });
    if (req.url!.endsWith(':batchEmbedContents')) return json({ embeddings: (JSON.parse(raw).requests as unknown[]).map((_, i) => ({ values: [3, 4 + i] })) });
    if (req.url!.endsWith('preview-tts:generateContent')) return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.alloc(48_000).toString('base64') } }] } }] });
    if (req.url!.endsWith('3.8-flash-lite-tts:generateContent')) {
      const wav = Buffer.from(pcmWav(Buffer.alloc(48_000), 24000));
      const c2pa = Buffer.alloc(8 + 8000, 0x7f);
      c2pa.write('c2pa', 0);
      c2pa.writeUInt32LE(8000, 4);
      const full = Buffer.concat([wav, c2pa]);
      full.writeUInt32LE(full.length - 8, 4);
      return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: full.toString('base64') } }] } }] });
    }
    if (req.url!.endsWith('/images/generations')) return json({ data: [{ b64_json: PNG.toString('base64') }] });
    if (req.url!.endsWith('/models')) return json({ data: [{ id: 'dall-e-3' }, { id: 'gpt-4o' }] });
    json({ error: { message: `no ${req.url}` } }, 404);
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
const url = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;

const app = express().use(express.json()).use('/settings', settings);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
const call = async (method: string, u: string, body?: unknown) => {
  const r = await fetch(base + u, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const google = { api: 'gemini' as const, baseUrl: url, apiKey: 'g-key' };

test('a typed endpoint: local or cloud by its address; Google root from any form; the key kept back and kept', () => {
  assert.equal(googleBase('https://generativelanguage.googleapis.com/v1beta/openai/'), 'https://generativelanguage.googleapis.com');
  assert.equal(googleBase('https://generativelanguage.googleapis.com'), 'https://generativelanguage.googleapis.com');
  assert.equal(googleBase('http://localhost:20128/v1'), 'http://localhost:20128');
  assert.equal(choiceProvider({ providerId: 'custom', custom: google }).kind, 'gemini');
  assert.equal(choiceProvider({ providerId: 'custom', custom: { api: 'openai', baseUrl: 'http://localhost:20128/v1', apiKey: '' } }).location, 'cloud'); // 9Router forwards to the internet
  assert.equal(choiceProvider({ providerId: 'custom', custom: { api: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '' } }).location, 'local'); // Ollama
  assert.equal(choiceProvider({ providerId: 'custom', custom: { api: 'openai', baseUrl: 'http://localhost:1234/v1', apiKey: '' } }).location, 'local'); // LM Studio
  assert.equal(choiceProvider({ providerId: 'custom', custom: { api: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k' } }).location, 'cloud');
  const saved = { providerId: 'custom', model: 'm', custom: { api: 'openai' as const, baseUrl: 'https://x.test/v1', apiKey: 'secret' } };
  assert.deepEqual(publicChoice(saved)!.custom, { api: 'openai', baseUrl: 'https://x.test/v1', apiKey: '', hasKey: true });
  assert.equal(withSavedKey({ ...saved, custom: { ...saved.custom, apiKey: '' } }, saved)!.custom!.apiKey, 'secret'); // same address: kept
  assert.equal(withSavedKey({ ...saved, custom: { ...saved.custom, apiKey: '', baseUrl: 'https://y.test/v1' } }, saved)!.custom!.apiKey, ''); // another address: not
});

test("Google's own API: each tab lists only its models, embeds in one call, speaks as WAV", async () => {
  const list = async (tab: string) => (await call('POST', `/settings/${tab}/models`, { providerId: 'custom', custom: google })).data;
  assert.deepEqual(await list('embedding'), ['gemini-embedding-001']);
  assert.deepEqual(await list('image'), ['gemini-2.5-flash-image']);
  assert.deepEqual(await list('voice'), ['gemini-2.5-flash-preview-tts']);
  assert.match((await call('POST', '/settings/voice/models', { providerId: 'custom', custom: { ...google, apiKey: 'bad' } })).data.error, /API key not valid/);

  const v = await embed({ providerId: 'custom', model: 'gemini-embedding-001', custom: google }, ['a', 'b']);
  assert.deepEqual([...v[0]].map((x) => +x.toFixed(2)), [0.6, 0.8]); // made unit length
  assert.equal((seen.at(-1)!.body.requests as { model: string }[])[1].model, 'models/gemini-embedding-001');

  const s = await speak({ providerId: 'custom', model: 'gemini-2.5-flash-preview-tts', custom: google }, 'Puck', 'Xin chào');
  assert.deepEqual([s.mime, s.ms], ['audio/wav', 1000]); // 48,000 bytes of 24 kHz 16-bit PCM
  assert.deepEqual((seen.at(-1)!.body.generationConfig as { speechConfig: unknown }).speechConfig, { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } });

  const s38 = await speak({ providerId: 'custom', model: 'gemini-3.8-flash-lite-tts', custom: google }, 'Kore', 'Xin chào');
  assert.deepEqual([s38.mime, s38.ms], ['audio/wav', 1000]); // trailing c2pa chunk stripped, not counted as PCM
  assert.equal(s38.bytes.length, 44 + 48_000);
  assert.ok(Buffer.from(s38.bytes.subarray(44)).every((b) => b === 0));
});

test('an OpenAI-style endpoint with its own key: saved, never sent back, used again when saved without it', async () => {
  const custom = { api: 'openai', baseUrl: `${url}/v1`, apiKey: 'sk-own' };
  assert.deepEqual((await call('POST', '/settings/image/models', { providerId: 'custom', custom })).data, ['dall-e-3']);
  const saved = (await call('PUT', '/settings/image', { choice: { providerId: 'custom', model: 'dall-e-3', custom } })).data.choice;
  assert.deepEqual(saved.custom, { api: 'openai', baseUrl: `${url}/v1`, apiKey: '', hasKey: true });
  assert.ok(!JSON.stringify((await call('GET', '/settings/image')).data).includes('sk-own'));

  // the browser sends it back without the key (it never had it): the saved one is used
  assert.ok((await call('POST', '/settings/image/test', { choice: saved, prompt: 'a fox' })).data.url);
  assert.equal(seen.at(-1)!.key, 'Bearer sk-own');
  await call('PUT', '/settings/image', { choice: { ...saved, model: 'dall-e-2' } });
  assert.ok((await call('POST', '/settings/image/models', { providerId: 'custom', custom: { ...custom, apiKey: '' } })).data.includes('dall-e-3'));
  assert.equal(seen.at(-1)!.key, 'Bearer sk-own');

  // a cloud address obeys local only
  setLocalOnlyMode(true);
  assert.match((await call('PUT', '/settings/voice', { choice: { providerId: 'custom', model: 'x', custom: { api: 'openai', baseUrl: 'https://api.example.com/v1', apiKey: 'k' } } })).data.error, /Local only mode is on/);
  setLocalOnlyMode(false);
});

test('sub providers: saved once with their key, picked on any tab by id, edited for every tab, kept while in use', async () => {
  const made = (await call('POST', '/settings/endpoints', { name: 'Google AI Studio', ...google })).data;
  assert.match(made.id, /^ep-/);
  assert.ok(!JSON.stringify(made.list).includes('g-key'));
  assert.deepEqual(await (await call('POST', '/settings/voice/models', { providerId: made.id })).data, ['gemini-2.5-flash-preview-tts']);
  const saved = (await call('PUT', '/settings/voice', { choice: { providerId: made.id, model: 'gemini-2.5-flash-preview-tts' } })).data.choice;
  assert.equal(saved.providerId, made.id);
  assert.equal(choiceProvider(saved).name, 'Google AI Studio');
  assert.equal((await speak(withSavedKey(saved, null)!, 'Puck', 'Xin chào')).mime, 'audio/wav');
  assert.equal(seen.at(-1)!.key, 'g-key');

  // a new key for it reaches every tab using it; a blank one keeps it
  await call('PUT', `/settings/endpoints/${made.id}`, { name: 'Google', ...google, apiKey: 'bad' });
  assert.match((await call('POST', '/settings/voice/models', { providerId: made.id })).data.error, /API key not valid/);
  await call('PUT', `/settings/endpoints/${made.id}`, { name: 'Google', ...google, apiKey: '' });
  assert.match((await call('POST', '/settings/voice/models', { providerId: made.id })).data.error, /API key not valid/);
  await call('PUT', `/settings/endpoints/${made.id}`, { name: 'Google', ...google });

  assert.equal((await call('DELETE', `/settings/endpoints/${made.id}`)).status, 409); // the Voice tab uses it
  await call('PUT', '/settings/voice', { choice: null });
  assert.deepEqual((await call('DELETE', `/settings/endpoints/${made.id}`)).data.list.filter((e: { id: string }) => `ep-${e.id}` === made.id), []);
  assert.throws(() => choiceProvider({ providerId: made.id }), /no longer exists/);
});
