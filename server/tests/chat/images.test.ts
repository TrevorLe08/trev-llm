import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { allowAlways } = await import('../../src/tools/index.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
const { geminiBody, geminiOut, geminiPicture, pictureCaps, pictureName, pictureThinking, setPictureThinking, pictureType } = await import('../../src/chat/images.ts');
type FinishReason = import('@google/genai').FinishReason;

const work = mkdtempSync(path.join(tmpdir(), 'webgenai-pictures-'));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake picture')]);

// One mock for both: the chat model (a tool call or text, chosen from the request) and an OpenAI-style images API
// like 9Router's, with its own list of image models.
type Body = { model: string; messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] };
let reply: (b: Body) => { content?: string; call?: { name: string; args: unknown } } = () => ({ content: 'ok' });
let picture: Buffer = PNG; // what the images API sends back
const chats: Body[] = [];
const drawn: Record<string, unknown>[] = [];
const mock = http.createServer((req, res) => {
  const json = (v: unknown) => void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));
  if (req.url!.endsWith('/models/image')) return json({ object: 'list', data: [{ id: 'cf/flux-1-schnell', object: 'model' }] });
  if (req.url!.endsWith('/models')) return json({ object: 'list', data: [{ id: 'small', object: 'model' }] });
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    if (req.url!.endsWith('/images/generations')) {
      const b = JSON.parse(raw);
      drawn.push(b);
      // like Cloudflare's FLUX.2 through 9Router 0.6.1, which loses the prompt
      if (b.model === 'no-prompt') return void res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'AiError: prompt is required' } }));
      // like Cloudflare's Flux 1 through 9Router: a size becomes a width and height it refuses
      if (b.model === 'no-size' && b.size) return void res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: "Additional properties '/width, /height' not allowed" } }));
      return json({ created: 0, data: [{ b64_json: picture.toString('base64') }] });
    }
    const b = JSON.parse(raw) as Body;
    chats.push(b);
    const r = reply(b);
    const delta = r.call ? { role: 'assistant', ...(r.content && { content: r.content }), tool_calls: [{ index: 0, id: `c${chats.length}`, type: 'function', function: { name: r.call.name, arguments: JSON.stringify(r.call.args) } }] } : { role: 'assistant', content: r.content };
    const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', ...c })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: r.call ? 'tool_calls' : 'stop' }] }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
const mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`;
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', mockUrl, '', 'local');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'far', 'Far', 'openai', mockUrl, '', 'cloud');

const app = express().use(express.json({ limit: '5mb' })).use('/conversations', conversations).use('/projects', projects).use('/notebooks', notebooks).use('/settings', settings).use('/', chat);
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
  rmSync(work, { recursive: true, force: true });
});
const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const send = async (conv: string, content: string) => {
  const r = await fetch(`${base}/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'lm', model: 'small', content }) });
  return r.text();
};
const lastReply = (conv: string) => get<{ attachments_json: string; steps_json: string | null }>("SELECT attachments_json, steps_json FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY created_at DESC", conv)!;
const toolNames = (b: Body) => b.tools?.map((t) => t.function.name) ?? [];
// The model draws once (with `args`), then answers in words.
const drawThen = (args: unknown, done = { content: 'Here it is.' }) => (b: Body) => (b.messages.at(-1)?.role === 'tool' ? done : { call: { name: 'image_create', args } });

test('a picture is known by its bytes; names get its real extension; Gemini requests and replies', () => {
  assert.equal(pictureType(PNG), 'image/png');
  assert.equal(pictureType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(pictureType(Buffer.from('RIFF0000WEBPVP8 ')), 'image/webp');
  assert.equal(pictureType(Buffer.from('<html>error</html>')), null);
  assert.equal(pictureName('cat.jpg', 'image/png'), 'cat.png');
  assert.equal(pictureName('a:b?', 'image/webp'), 'a b.webp');
  assert.equal(pictureName('', 'image/jpeg'), 'picture.jpg');

  const body = geminiBody('make it blue', '16:9', [{ bytes: PNG, mime: 'image/png' }]);
  assert.deepEqual(body.config, { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9' } });
  assert.deepEqual(body.contents[0].parts, [{ inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }, { text: 'make it blue' }]);
  assert.deepEqual(geminiPicture({ candidates: [{ content: { parts: [{ text: 'sure' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] } }] }), PNG);
  assert.throws(() => geminiPicture({ candidates: [{ finishReason: 'IMAGE_SAFETY' as FinishReason, content: { parts: [{ text: 'I cannot draw that.' }] } }] }), /no picture \(IMAGE_SAFETY\): I cannot draw that/);
});

test('the Image tab: 9Router-style list, pick, try; a cloud provider is refused in local-only mode', async () => {
  assert.deepEqual((await call('POST', '/settings/image/models', { providerId: 'lm' })).data, ['cf/flux-1-schnell']);
  assert.deepEqual((await call('GET', '/settings/image')).data, { choice: null, aspect: '1:1' });
  const tried = await call('POST', '/settings/image/test', { choice: { providerId: 'lm', model: 'cf/flux-1-schnell' }, prompt: 'a red fox', aspect: '9:16' });
  assert.equal(tried.data.url, `data:image/png;base64,${PNG.toString('base64')}`);
  assert.deepEqual(drawn.at(-1), { model: 'cf/flux-1-schnell', prompt: 'a red fox', n: 1, size: '1024x1536', response_format: 'b64_json', aspect_ratio: '9:16' });
  assert.equal(all('SELECT * FROM attachments').length, 0); // a try is not kept
  // a model that takes no size: asked again with the shape only
  assert.ok((await call('POST', '/settings/image/test', { choice: { providerId: 'lm', model: 'no-size' }, prompt: 'a fox' })).data.url);
  assert.deepEqual(drawn.slice(-2).map((b) => [b.size, b.aspect_ratio]), [['1024x1024', '1:1'], [undefined, '1:1']]);
  assert.match((await call('POST', '/settings/image/test', { choice: { providerId: 'lm', model: 'no-prompt' }, prompt: 'a fox' })).data.error, /did not pass the prompt on to no-prompt.*Pick another/);

  setLocalOnlyMode(true);
  assert.match((await call('PUT', '/settings/image', { choice: { providerId: 'far', model: 'x' } })).data.error, /Local only mode is on/);
  setLocalOnlyMode(false);
  assert.deepEqual((await call('PUT', '/settings/image', { choice: { providerId: 'lm', model: 'cf/flux-1-schnell' } })).data, { choice: { providerId: 'lm', model: 'cf/flux-1-schnell' }, aspect: '1:1' });
  // the shape a picture takes when the AI names none
  assert.equal((await call('PUT', '/settings/image/aspect', { aspect: '16:9' })).data.aspect, '16:9');
  assert.equal((await call('PUT', '/settings/image/aspect', { aspect: '2:1' })).status, 400);
  await call('PUT', '/settings/image/aspect', { aspect: '1:1' });
});

test('a chat: the picture is kept with the reply, and the next one starts from it by name', async () => {
  await call('PUT', '/settings/image', { choice: { providerId: 'lm', model: 'cf/flux-2-klein' } }); // its own image model, so it runs alone too
  allowAlways('image_create');
  const conv = (await call('POST', '/conversations', {})).data.conversation.id;
  // "drawing it now…" said before the call is dropped (Gemini 3.5 Flash Lite wrote it as a ```ui block)
  reply = (b) => (b.messages.at(-1)?.role === 'tool' ? { content: 'Here it is.' } : { content: 'Đang vẽ, đợi xíu...', call: { name: 'image_create', args: { prompt: 'a red fox in snow', name: 'fox.jpg', aspect: '16:9' } } });
  chats.length = 0;
  await send(conv, 'vẽ con cáo');
  assert.ok(toolNames(chats[0]).includes('image_create'));
  assert.deepEqual(JSON.parse(lastReply(conv).steps_json!).map((r: { content: string }) => r.content), ['', 'Here it is.']);
  const files = JSON.parse(lastReply(conv).attachments_json) as { id: string; name: string; mime: string }[];
  assert.deepEqual(files.map((f) => [f.name, f.mime]), [['fox.png', 'image/png']]); // the extension follows the bytes
  assert.deepEqual(readFileSync(path.join(UPLOAD_DIR, files[0].id)), PNG);
  assert.equal(drawn.at(-1)!.size, '1536x1024');

  // named as the model asked for it (Gemma 4 did): the picture saved as fox.png is found all the same
  reply = drawThen({ prompt: 'make the background blue', name: 'fox-blue.png', from: ['fox.jpg'] });
  await send(conv, 'đổi nền xanh');
  assert.deepEqual(drawn.at(-1)!.images, [`data:image/png;base64,${PNG.toString('base64')}`]);
  assert.match(JSON.parse(lastReply(conv).steps_json!)[0].calls[0].result, /^Changed and saved fox-blue\.png/);

  // a name that is not there: nothing drawn, and the model is told what there is
  const before = drawn.length;
  reply = drawThen({ prompt: 'x', name: 'y.png', from: ['dog.png'] });
  await send(conv, 'sửa con chó');
  assert.equal(drawn.length, before);
  assert.match(JSON.parse(lastReply(conv).steps_json!)[0].calls[0].result, /No picture "dog\.png": nothing was drawn\. Pictures here: fox\.png, fox-blue\.png\. Call image_create again/);

  // what is not a picture is not kept
  picture = Buffer.from('<html>quota exceeded</html>');
  reply = drawThen({ prompt: 'x', name: 'z.png' });
  const count = all('SELECT * FROM attachments').length;
  await send(conv, 'vẽ nữa');
  picture = PNG;
  assert.match(JSON.parse(lastReply(conv).steps_json!)[0].calls[0].result, /not a PNG, JPEG or WebP picture/);
  assert.equal(all('SELECT * FROM attachments').length, count);
});

test('a Trev keeps pictures as its files, an agent writes them in its folder, a notebook has no image tool', async () => {
  allowAlways('image_create'); // as the test above, so it runs alone too
  await call('PUT', '/settings/image', { choice: { providerId: 'lm', model: 'cf/flux-1-schnell' } }); // its own image model, so it runs alone too
  const p = (await call('POST', '/projects', { name: 'Art' })).data.project.id;
  const tconv = (await call('POST', '/conversations', { projectId: p })).data.conversation.id;
  reply = drawThen({ prompt: 'a logo', name: 'art/logo.png' });
  await send(tconv, 'vẽ logo');
  await send(tconv, 'vẽ lại logo');
  const made = all<{ path: string; ai: number }>('SELECT path, ai FROM project_files WHERE project_id = ? ORDER BY added_at', p);
  assert.deepEqual(made.map((f) => [f.path, f.ai]), [['art/logo.png', 1], ['art/logo (2).png', 1]]);
  assert.equal(lastReply(tconv).attachments_json, '[]'); // the Trev's file, not the reply's

  const aconv = (await call('POST', '/conversations', { agentDir: work })).data.conversation.id;
  reply = (b) => (b.messages.at(-1)?.role === 'tool' ? { call: { name: 'finish', args: { summary: 'Done.' } } } : { call: { name: 'image_create', args: { prompt: 'an icon', name: 'img/icon.png' } } });
  await send(aconv, 'vẽ icon');
  assert.deepEqual(readFileSync(path.join(work, 'img', 'icon.png')), PNG);
  assert.deepEqual(JSON.parse(lastReply(aconv).attachments_json).map((f: { name: string }) => f.name), ['icon.png']); // shown in the chat too

  const nb = (await call('POST', '/notebooks', { name: 'Study' })).data.notebook.id;
  const nconv = (await call('POST', '/conversations', { notebookId: nb })).data.conversation.id;
  reply = () => ({ content: 'ok' });
  chats.length = 0;
  await send(nconv, 'vẽ gì đó');
  assert.ok(!toolNames(chats[0]).includes('image_create'));

  // no image model picked: no tool, nothing about pictures in the request
  await call('PUT', '/settings/image', { choice: null });
  const conv = (await call('POST', '/conversations', {})).data.conversation.id;
  chats.length = 0;
  await send(conv, 'vẽ con mèo');
  assert.deepEqual(toolNames(chats[0]), ['create_file', 'ui_format', 'tool_schema']); // a model on this computer looks the ui shapes up
});

test('the Title tab tests any model without keeping it', async () => {
  reply = () => ({ content: 'Định luật 2 Newton' });
  const before = (await call('GET', '/settings/title')).data;
  assert.equal((await call('POST', '/settings/title/test', { choice: { providerId: 'lm', model: 'small' } })).data.sample, 'Định luật 2 Newton');
  assert.deepEqual((await call('GET', '/settings/title')).data, before); // tried, not picked
  reply = () => ({ content: 'ok' });
});

test('the Agent tab tests any model without keeping it', async () => {
  reply = () => ({ content: 'OK' });
  const before = (await call('GET', '/settings/agent-models')).data;
  assert.equal((await call('POST', '/settings/agent/test', { choice: { providerId: 'lm', model: 'small' } })).data.sample, 'OK');
  assert.deepEqual((await call('GET', '/settings/agent-models')).data, before); // tried, not picked
  reply = () => ({ content: 'ok' });
});

test("a Gemini picture's own tokens are counted apart from its text output", () => {
  const u = { candidatesTokenCount: 1150, thoughtsTokenCount: 200, candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1120 }, { modality: 'TEXT', tokenCount: 30 }] };
  assert.deepEqual(geminiOut(u as Parameters<typeof geminiOut>[0]), { output: 230, picture: 1120 });
  assert.deepEqual(geminiOut({ candidatesTokenCount: 40 }), { output: 40, picture: 0 });
  assert.deepEqual(geminiOut(undefined), { output: 0, picture: 0 });
  assert.equal(geminiBody('a fox', '1:1', [], '4K').config.imageConfig.imageSize, '4K');
  assert.equal('thinkingConfig' in geminiBody('a fox', '1:1', []).config, false);
  assert.deepEqual(geminiBody('a fox', '1:1', [], '1K', 'high').config.thinkingConfig, { thinkingLevel: 'HIGH' });
});

test('a picture model is offered only what it takes', () => {
  assert.deepEqual([pictureCaps('gemini-nano-banana-2.1', true).sizes, pictureCaps('gemini-nano-banana-2.1', true).aspects.length], [['1K', '2K', '4K'], 14]);
  assert.deepEqual(pictureCaps('gemini-3.1-flash-lite-image', true).thinking, ['minimal', 'high']);
  assert.deepEqual(pictureCaps('gemini-3-pro-image-preview', true).thinking, []);
  const level = (m: string) => pictureThinking(m, true);
  assert.deepEqual([level('gemini-nano-banana-3'), level('gemini-3-pro-image-preview')], ['high', undefined]);
  setPictureThinking('medium');
  assert.deepEqual([level('gemini-nano-banana-3'), level('gemini-3.1-flash-lite-image')], ['medium', 'high']); // one it does not have: its highest
  assert.deepEqual([pictureCaps('gemini-nano-banana-3', false).sizes, pictureCaps('gemini-nano-banana-3', false).aspects.length], [[], 5]); // through a gateway
});
