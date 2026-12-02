import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-m1-routes-'));
process.env.DATA_DIR = dataDir;

const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { providers } = await import('../../src/routes/providers.ts');
const { tools } = await import('../../src/routes/tools.ts');
const { auth, resetAuthThrottle } = await import('../../src/routes/auth.ts');
const { uploads } = await import('../../src/routes/uploads.ts');
const { audioDir } = await import('../../src/chat/studio.ts');

const mockUpstream = http.createServer((req, res) => {
  if (req.url?.endsWith('/rerank')) {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({ results: [{ index: 0, relevance_score: 0.9 }, { index: 1, relevance_score: 0.1 }] }),
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [] }));
});
await once(mockUpstream.listen(0, '127.0.0.1'), 'listening');
const mockBase = `http://127.0.0.1:${(mockUpstream.address() as AddressInfo).port}/v1`;

const app = express()
  .use(express.json())
  .use('/notebooks', notebooks)
  .use('/conversations', conversations)
  .use('/settings', settings)
  .use('/providers', providers)
  .use('/uploads', uploads)
  .use('/', tools)
  .use('/auth', auth);

app.use(((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : (err as Error).message;
  res.status(status).json({ error: message });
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

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, text: await r.text() };
};

const rawCall = (method: string, rawPath: string) =>
  new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: (server.address() as AddressInfo).port, method, path: rawPath }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    req.end();
  });

test('M1.1: DELETE studio output and DELETE conversation reject traversal and cross-notebook IDOR', async () => {
  const nb1 = JSON.parse((await call('POST', '/notebooks', { name: 'NB1' })).text).notebook.id as string;
  const nb2 = JSON.parse((await call('POST', '/notebooks', { name: 'NB2' })).text).notebook.id as string;
  const outId = 'out-keep-1';
  run(
    'INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)',
    outId, nb1, 'podcast', 'P', 'done', 'p', 'm',
  );
  mkdirSync(audioDir(outId), { recursive: true });
  writeFileSync(path.join(audioDir(outId), '0.mp3'), 'audio');

  // Raw path traversal payloads (un-normalized by client URL parser)
  for (const p of [`/notebooks/${nb1}/studio/%2e%2e`, `/notebooks/${nb1}/studio/..%5c..`]) {
    const trav = await rawCall('DELETE', p);
    assert.equal(trav.status, 400, p);
  }
  for (const p of ['/conversations/%2e%2e', '/conversations/..%5c..']) {
    const trav = await rawCall('DELETE', p);
    assert.equal(trav.status, 400, p);
  }

  // Cross-notebook IDOR does not delete nb1's output or audio
  const idor = await call('DELETE', `/notebooks/${nb2}/studio/${outId}`);
  assert.equal(idor.status, 200);
  assert.ok(get('SELECT 1 FROM studio_outputs WHERE id = ?', outId));
  assert.equal(existsSync(path.join(audioDir(outId), '0.mp3')), true);
});

test('M1.6: /settings/rerank never leaks custom.apiKey; PUT providers/mcp drops secret on origin change; auth rate-limits brute force', async () => {
  const putRerank = await call('PUT', '/settings/rerank', {
    choice: { providerId: 'custom', model: 'rerank-1', custom: { api: 'openai', baseUrl: mockBase, apiKey: 'rk-super-secret' } },
    confirmCloud: true,
  });
  assert.equal(putRerank.status, 200);
  assert.ok(!putRerank.text.includes('rk-super-secret'));
  const getRerank = await call('GET', '/settings/rerank');
  assert.equal(getRerank.status, 200);
  assert.ok(!getRerank.text.includes('rk-super-secret'));
  await call('PUT', '/settings/rerank', { choice: null });

  // Provider secret cleared on origin change, preserved on same origin
  const createdProv = JSON.parse((await call('POST', '/providers', { name: 'P', kind: 'openai', base_url: 'https://one.example/v1', api_key: 'sk-123' })).text);
  assert.equal(createdProv.hasKey, true);
  const sameOrigin = JSON.parse((await call('PUT', `/providers/${createdProv.id}`, { name: 'P2', kind: 'openai', base_url: 'https://one.example/v2' })).text);
  assert.equal(sameOrigin.hasKey, true);
  const diffOrigin = JSON.parse((await call('PUT', `/providers/${createdProv.id}`, { name: 'P2', kind: 'openai', base_url: 'https://evil.example/v1' })).text);
  assert.equal(diffOrigin.hasKey, false);

  // SSRF addresses rejected on POST /providers
  assert.equal((await call('POST', '/providers', { name: 'Bad1', kind: 'openai', base_url: 'http://169.254.169.254/v1' })).status, 400);
  assert.equal((await call('POST', '/providers', { name: 'Bad2', kind: 'openai', base_url: 'http://0.0.0.0:7332/v1' })).status, 400);

  // MCP secret headers cleared on origin change
  const mcpId = JSON.parse((await call('POST', '/mcp', { transport: 'http', name: 'M', url: 'https://one.example/mcp', headers: { Authorization: 'Bearer mcp-secret' } })).text).id as string;
  await call('PUT', `/mcp/${mcpId}`, { transport: 'http', name: 'M', url: 'https://two.example/mcp', headers: { Authorization: '' } });
  const mcpRow = get<{ headers_json: string }>('SELECT headers_json FROM mcp_servers WHERE id = ?', mcpId)!;
  assert.ok(!mcpRow.headers_json.includes('mcp-secret'));

  // Auth rate-limit after 5 wrong attempts
  resetAuthThrottle();
  await call('PUT', '/auth/password', { next: 'secret123' });
  for (let i = 0; i < 5; i++) {
    assert.equal((await call('POST', '/auth/unlock', { password: 'wrong' })).status, 401);
  }
  assert.equal((await call('POST', '/auth/unlock', { password: 'wrong' })).status, 429);
  const unlock = await fetch(`${base}/auth/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'secret123' }),
  });
  assert.equal(unlock.status, 429); // still locked out until window/reset
  resetAuthThrottle();
  const ok = await fetch(`${base}/auth/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'secret123' }),
  });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie')?.split(';')[0] ?? '';
  await fetch(`${base}/auth/password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ current: 'secret123', next: null }),
  });
});

test('M1.7: uploads reject spoofed images, clean all files on partial failure, and video.mp4 checks outputId before buffering', async () => {
  const filesBefore = readdirSync(UPLOAD_DIR).length;
  const rowsBefore = get<{ n: number }>('SELECT COUNT(*) AS n FROM attachments')!.n;

  const form = new FormData();
  form.append('files', new Blob(['hello'], { type: 'text/plain' }), 'ok.txt');
  form.append('files', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'spoof.png');
  form.append('files', new Blob(['later'], { type: 'text/plain' }), 'later.txt');
  const res = await fetch(`${base}/uploads`, { method: 'POST', body: form });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /not a valid image/);
  assert.equal(readdirSync(UPLOAD_DIR).length, filesBefore);
  assert.equal(get<{ n: number }>('SELECT COUNT(*) AS n FROM attachments')!.n, rowsBefore);

  const nb = JSON.parse((await call('POST', '/notebooks', { name: 'VidNB' })).text).notebook.id as string;
  const vForm = new FormData();
  vForm.append('frames', new Blob([Buffer.from([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }), '0.jpg');
  const vRes = await fetch(`${base}/notebooks/${nb}/studio/nonexistent/video.mp4`, { method: 'POST', body: vForm });
  assert.equal(vRes.status, 404);
});
