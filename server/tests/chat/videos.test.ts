import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { all, db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { allowAlways } = await import('../../src/tools/index.ts');
const { omniBody, secondsOf, videoType } = await import('../../src/chat/videos.ts');

// The sample clip in assets/ when it is there (it is not committed), else the smallest bytes an MP4 starts with.
const ASSET = path.join(import.meta.dirname, '../../../assets/6913345_Motion_Graphics_Motion_Graphic_1280x720.mp4');
const CLIP = existsSync(ASSET) ? readFileSync(ASSET) : Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(12)]);

// One mock for all: the chat model, Google's Interactions API and a 9Router/xAI-style videos API.
type Body = { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] };
let reply: (b: Body) => { content?: string; call?: { name: string; args: unknown } } = () => ({ content: 'ok' });
const asked: { url: string; key?: string; body: Record<string, unknown> }[] = [];
const mock = http.createServer((req, res) => {
  const json = (v: unknown) => void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));
  if (req.method === 'GET' && req.url === '/v1/videos/r1') return json({ status: 'done', video: { url: '/files/clip.mp4', duration: 5 }, model: 'xai/grok-imagine-video' });
  if (req.method === 'GET' && req.url === '/files/clip.mp4') return void res.writeHead(200, { 'Content-Type': 'video/mp4' }).end(CLIP);
  if (req.url!.endsWith('/models')) return json({ object: 'list', data: [{ id: 'small', object: 'model' }] });
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    if (req.url === '/v1beta/interactions') {
      asked.push({ url: req.url, key: req.headers['x-goog-api-key'] as string, body: JSON.parse(raw) });
      return json({ id: 'v1_x', status: 'completed', object: 'interaction', steps: [{ type: 'user_input', content: [] }, { type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: CLIP.toString('base64') }] }] });
    }
    if (req.url === '/v1/videos/generations') {
      asked.push({ url: req.url, body: JSON.parse(raw) });
      return json({ request_id: 'r1' });
    }
    const b = JSON.parse(raw) as Body;
    const r = reply(b);
    const delta = r.call ? { role: 'assistant', tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: r.call.name, arguments: JSON.stringify(r.call.args) } }] } : { role: 'assistant', content: r.content };
    const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', ...c })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: r.call ? 'tool_calls' : 'stop' }] }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
const root = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `${root}/v1`, '', 'local');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'g', 'Google', 'gemini', root, 'gkey', 'local');

const app = express().use(express.json({ limit: '5mb' })).use('/conversations', conversations).use('/projects', projects).use('/settings', settings).use('/', chat);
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
const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const lastUse = () => get<{ kind: string; model: string; usd: number | null }>("SELECT kind, model, usd FROM usage_log WHERE kind = 'video' ORDER BY id DESC LIMIT 1")!;

test('a clip is known by its bytes; the Omni request carries length, resolution and shape', () => {
  assert.equal(videoType(CLIP), 'video/mp4');
  assert.equal(videoType(Buffer.from('<html>')), null);
  const b = omniBody('gemini-omni-1.2-flash', { prompt: 'a fox', seconds: 4, resolution: '1080p', aspect: '9:16' });
  assert.deepEqual(b, { model: 'gemini-omni-1.2-flash', input: 'a fox', response_format: { type: 'video', duration: '4s', resolution: '1080p', aspect_ratio: '9:16' } });
  const fromPic = omniBody('m', { prompt: 'move', seconds: 5, resolution: '720p', aspect: '16:9', from: { bytes: Buffer.from('p'), mime: 'image/png' } });
  assert.deepEqual(fromPic.input, [{ type: 'image', data: 'cA==', mime_type: 'image/png' }, { type: 'text', text: 'move' }]);
  const pic = (s: string) => ({ bytes: Buffer.from(s), mime: 'image/png' });
  const cast = omniBody('m', { prompt: 'they dance', seconds: 5, resolution: '720p', aspect: '16:9', refs: [pic('a'), pic('b')] });
  assert.deepEqual((cast.input as { type: string; data?: string }[]).map((x) => x.data ?? x.type), ['YQ==', 'Yg==', 'text']);
  assert.match((cast.input as { text?: string }[])[2].text!, /^they dance\n\n.*None of them is a frame/);
  assert.equal(cast.response_format.aspect_ratio, '16:9'); // no frame to take the shape from
});

test("the Video tab: Google's Omni films in one request, priced by Google's rate for its resolution", async () => {
  await call('PUT', '/settings/video', { choice: { providerId: 'g', model: 'gemini-omni-1.2-flash' } });
  const r = await call('POST', '/settings/video/test', { choice: { providerId: 'g', model: 'gemini-omni-1.2-flash' }, prompt: 'a marble run', seconds: 4, resolution: '360p' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const id = /\/api\/uploads\/(.+)$/.exec(r.data.url)![1];
  assert.deepEqual(readFileSync(path.join(UPLOAD_DIR, id)), CLIP);
  assert.equal(get<{ mime: string }>('SELECT mime FROM attachments WHERE id = ?', id)!.mime, 'video/mp4');
  assert.deepEqual(asked.at(-1), { url: '/v1beta/interactions', key: 'gkey', body: { model: 'gemini-omni-1.2-flash', input: 'a marble run', response_format: { type: 'video', duration: '4s', resolution: '360p', aspect_ratio: '16:9' } } });
  const use = lastUse();
  assert.equal(use.kind, 'video');
  assert.ok(Math.abs(use.usd! - 4 * 0.023172) < 1e-9); // 1,931 tokens a second at $12 per 1M
});

test('a Trev keeps the clip a 9Router-style API made as its file; a typed price per second counts', async () => {
  await call('PUT', '/settings/video', { choice: { providerId: 'lm', model: 'xai/grok-imagine-video' } });
  allowAlways('video_create');
  const p = (await call('POST', '/projects', { name: 'Clips' })).data.project.id;
  const conv = (await call('POST', '/conversations', { projectId: p })).data.conversation.id;
  reply = (b) => (b.messages.at(-1)?.role === 'tool' ? { content: 'Here it is.' } : { call: { name: 'video_create', args: { prompt: 'a red fox runs', name: 'fox.mov', resolution: '480p' } } });
  const send = () => fetch(`${base}/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'small', content: 'làm video con cáo' }) }).then((r) => r.text());
  await send();
  assert.deepEqual(asked.at(-1), { url: '/v1/videos/generations', body: { model: 'xai/grok-imagine-video', prompt: 'a red fox runs', duration: 5, resolution: '480p', aspect_ratio: '16:9' } });
  const files = all<{ path: string; mime: string; id: string }>('SELECT f.path, a.mime, a.id FROM project_files f JOIN attachments a ON a.id = f.attachment_id WHERE f.project_id = ?', p);
  assert.deepEqual(files.map((f) => [f.path, f.mime]), [['fox.mp4', 'video/mp4']]); // named for what it is
  assert.deepEqual(readFileSync(path.join(UPLOAD_DIR, files[0].id)), CLIP);
  assert.equal(lastUse().usd, null); // no price typed: unknown, not free

  run("INSERT INTO model_prices (provider_id, model, input, cached, output, per_second) VALUES ('lm', 'xai/grok-imagine-video', 0, NULL, 0, ?)", JSON.stringify({ '*': 0.05 }));
  await send();
  assert.ok(Math.abs(lastUse().usd! - 0.25) < 1e-9); // 5 s at $0.05
});

test('a clip may be as long as its model takes; an unknown model is left to its provider', () => {
  assert.deepEqual(secondsOf('gemini-omni-1.2-flash'), { min: 3, max: 15 });
  assert.deepEqual(secondsOf('xai/grok-imagine-video'), { min: 1, max: 15 });
  assert.ok(secondsOf('kling-4.5').max >= 45);
});
