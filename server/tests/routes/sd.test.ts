import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// stable-diffusion.cpp against a stand-in for sd-server: a node script given the same arguments, which logs each start
// and request and answers as sd-server's API docs say.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const at = (f: string) => path.join(dataDir, f);
writeFileSync(
  at('fake.mjs'),
  `import http from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const opt = (k) => args[args.indexOf(k) + 1];
const log = (o) => appendFileSync(${JSON.stringify(at('fake.log'))}, JSON.stringify(o) + '\\n');
log({ start: args });
if (opt('--diffusion-model').includes('broken')) {
  console.error('[ERROR] cannot read tensors');
  process.exit(1);
}
const key = readFileSync(opt('--api-key-file'), 'utf8');
const jobs = {};
http.createServer(async (req, res) => {
  const send = (status, o) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
  if (req.headers.authorization !== 'Bearer ' + key) return send(401, { error: { message: 'bad key' } });
  let raw = '';
  for await (const c of req) raw += c;
  if (req.method === 'POST') log({ url: req.url, body: JSON.parse(raw) });
  if (req.url.endsWith('/capabilities')) return send(200, { output_formats_by_mode: { vid_gen: ['webm', 'webp'] } });
  if (req.url.endsWith('_gen')) {
    const id = 'job_' + Object.keys(jobs).length;
    jobs[id] = { video: req.url.endsWith('vid_gen'), prompt: JSON.parse(raw).prompt };
    return send(202, { id, status: 'queued' });
  }
  const job = jobs[req.url.split('/')[4]];
  if (job.prompt === 'slow') return send(200, { status: 'generating', result: null, error: null });
  if (job.prompt === 'fail') return send(200, { status: 'failed', result: null, error: { code: 'generation_failed', message: 'out of memory' } });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]).toString('base64');
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(16)]).toString('base64');
  send(200, { status: 'completed', result: job.video ? { b64_json: webm, mime_type: 'video/webm' } : { images: [{ index: 0, b64_json: png }] } });
}).listen(Number(opt('--listen-port')), '127.0.0.1');
`,
);
const realSpawn = childProcess.spawn;
childProcess.spawn = ((_bin: string, args: string[], o: object) => realSpawn(process.execPath, [at('fake.mjs'), ...args], o)) as typeof childProcess.spawn;
syncBuiltinESMExports();

const { db, get } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { sd } = await import('../../src/routes/sd.ts');
const { sdTakesRefs, stopSd, pictureSize, clipSize } = await import('../../src/models/sd.ts');
const { imageModels, makeImage } = await import('../../src/chat/images.ts');
const { makeVideo, videoModels } = await import('../../src/chat/videos.ts');
const { listModels } = await import('../../src/models/providers.ts');

const app = express().use(express.json()).use('/', sd);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(async () => {
  stopSd();
  server.close();
  db.close();
  await new Promise((r) => setTimeout(r, 200)); // Windows holds the folder until the child is gone
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});
const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const file = (name: string) => (writeFileSync(at(name), 'x'), at(name));
const logged = (): any[] => readFileSync(at('fake.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const starts = () => logged().filter((l) => l.start);
const sent = (url: string) => logged().findLast((l) => l.url?.endsWith(url))?.body;

const binary = file('sd-server.exe');
const draw = { name: 'Draw', kind: 'image', files: { 'diffusion-model': file('draw.gguf'), llm: file('llm.gguf'), vae: file('vae.gguf') }, lora: file('turbo.safetensors'), loraStrength: 0.8, steps: 8, cfg: 1, sampler: 'euler', sigmas: [1, 0.5, 0] };
const film = { name: 'Film', kind: 'video', files: { 'diffusion-model': file('film.gguf') }, steps: 3, cfg: 1, fps: 16 };
const broken = { name: 'Broken', kind: 'image', files: { 'diffusion-model': file('broken.gguf') }, steps: 8, cfg: 1 };

test('settings: missing files, a model without its main file and two of one name are refused; the saved ones are listed by what they make', async () => {
  assert.equal((await call('PUT', '/sd/settings', { binary: at('nowhere.exe') })).status, 400);
  assert.match((await call('PUT', '/sd/settings', { binary, models: [{ ...draw, lora: at('nowhere.gguf') }] })).data.error, /File not found: .*nowhere/);
  assert.equal((await call('PUT', '/sd/settings', { binary, models: [{ ...draw, files: { vae: draw.files.vae } }] })).status, 400);
  assert.equal((await call('PUT', '/sd/settings', { binary, models: [draw, draw] })).status, 400);
  assert.equal((await call('PUT', '/sd/settings', { binary, models: [{ ...draw, files: { ...draw.files, 'api-key': 'x' } }] })).status, 400);
  assert.equal((await call('PUT', '/sd/settings', { binary, models: [draw, film, broken] })).status, 200);
  const p = get<any>("SELECT * FROM providers WHERE id = 'sdcpp'");
  assert.equal(p.location, 'local');
  assert.deepEqual([await imageModels(p), await videoModels(p, {} as never), await listModels(p)], [['Draw', 'Broken'], ['Film'], []]);
});

test('a model whose file was deleted is not offered, says why, and does not block other changes', async () => {
  const p = get<any>("SELECT * FROM providers WHERE id = 'sdcpp'");
  const vae = draw.files.vae;
  rmSync(vae);
  assert.deepEqual(await imageModels(p), ['Broken']);
  const { data } = await call('GET', '/sd');
  assert.deepEqual([data.sizes[vae], data.sizes[draw.lora]], [null, 1]);
  await assert.rejects(makeImage({ providerId: 'sdcpp', model: 'Draw' }, { prompt: 'x' }), /File not found: .*vae\.gguf/);
  assert.equal((await call('PUT', '/sd/settings', { binary, models: [draw, { ...film, steps: 4 }, broken] })).status, 200);
  assert.equal((await call('PUT', '/sd/settings', { binary, models: [draw, film, broken] })).status, 200);
  file('vae.gguf'); // back: offered again
  assert.deepEqual(await imageModels(p), ['Draw', 'Broken']);
});

test('a picture: the server is started with the files, and given the sampling, the LoRA and the pictures to edit', async () => {
  const from = { bytes: Buffer.from('original'), mime: 'image/png' };
  const pic = await makeImage({ providerId: 'sdcpp', model: 'Draw' }, { prompt: 'a red fox', aspect: '16:9', inputs: [from] });
  assert.equal(pic.mime, 'image/png');
  const [{ start }] = starts();
  for (const [k, v] of [['--listen-ip', '127.0.0.1'], ['--diffusion-model', draw.files['diffusion-model']], ['--llm', draw.files.llm], ['--vae', draw.files.vae], ['--lora-model-dir', dataDir]]) assert.equal(start[start.indexOf(k) + 1], v);
  assert.ok(!start.includes(readFileSync(at('sd/server.key'), 'utf8'))); // the key is not on the command line
  const body = sent('/img_gen');
  assert.deepEqual([body.prompt, body.width, body.height], ['a red fox', ...pictureSize('16:9')]);
  assert.deepEqual(body.sample_params, { sample_method: 'euler', sample_steps: null, custom_sigmas: [1, 0.5, 0], guidance: { txt_cfg: 1 } });
  assert.deepEqual(body.lora, [{ path: 'turbo.safetensors', multiplier: 0.8 }]);
  assert.deepEqual(body.ref_images, [from.bytes.toString('base64')]);

  await makeImage({ providerId: 'sdcpp', model: 'Draw' }, { prompt: 'again' });
  assert.equal(starts().length, 1); // the same one serves the next picture
});

test('a clip: another model restarts the server; its length is in frames, and it starts from the picture', async () => {
  const from = { bytes: Buffer.from('first'), mime: 'image/png' };
  const clip = await makeVideo({ providerId: 'sdcpp', model: 'Film' }, { prompt: 'waves', aspect: '16:9', resolution: '480p', seconds: 5, from } as never);
  assert.equal(clip.mime, 'video/webm');
  assert.equal(starts().length, 2);
  const body = sent('/vid_gen');
  assert.deepEqual([body.width, body.height, body.video_frames, body.fps, body.output_format], [832, 480, 81, 16, 'webm']);
  assert.equal(body.sample_params.sample_steps, 3);
  assert.equal(body.init_image, from.bytes.toString('base64'));
  assert.equal((await call('GET', '/sd')).data.running, 'Film');
  await call('POST', '/sd/stop');
  assert.equal((await call('GET', '/sd')).data.running, null);
  assert.ok(!existsSync(at('sd/server.pid')));
});

test('only a Ref2VA model films from several pictures, and it takes no first frame', async () => {
  const cast = { ...film, name: 'Cast', files: { 'diffusion-model': file('minimax_h3_ref2va-Q4.gguf') } };
  await call('PUT', '/sd/settings', { binary, models: [draw, film, broken, cast] });
  assert.deepEqual(['Film', 'Cast'].map(sdTakesRefs), [false, true]);
  const pics = ['a', 'b'].map((s) => ({ bytes: Buffer.from(s), mime: 'image/png' }));
  await makeVideo({ providerId: 'sdcpp', model: 'Cast' }, { prompt: 'Lan (the character in reference picture 2) waves', aspect: '16:9', resolution: '480p', seconds: 2, refs: pics } as never);
  const body = sent('/vid_gen');
  assert.deepEqual([body.ref_images, body.init_image], [['YQ==', 'Yg=='], undefined]);
  assert.equal(body.prompt, 'Lan (the character in <Picture 2>) waves');
  await call('POST', '/sd/stop');
  await call('PUT', '/sd/settings', { binary, models: [draw, film, broken] });
});

test('what goes wrong is said, and stopping cancels the job', async () => {
  const c = { providerId: 'sdcpp', model: 'Draw' };
  await assert.rejects(makeImage(c, { prompt: 'fail' }), /out of memory/);
  await assert.rejects(makeImage({ ...c, model: 'Broken' }, { prompt: 'x' }), /could not start: .*cannot read tensors/);
  await assert.rejects(makeImage({ ...c, model: 'Gone' }, { prompt: 'x' }), /no image model named Gone/);
  const stop = new AbortController();
  const slow = makeImage(c, { prompt: 'slow' }, stop.signal);
  const waiting = makeImage(c, { prompt: 'after' }, stop.signal);
  setTimeout(() => stop.abort(), 2500);
  await assert.rejects(slow);
  await assert.rejects(waiting);
  for (let i = 0; i < 40 && !logged().some((l) => /\/cancel$/.test(l.url ?? '')); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(logged().some((l) => /\/jobs\/job_\d+\/cancel$/.test(l.url ?? '')));
  assert.ok(!logged().some((l) => l.body?.prompt === 'after'));
});

test('sizes: multiples of 32 in the shape asked for', () => {
  assert.deepEqual([pictureSize('1:1'), clipSize('16:9', '480p'), clipSize('9:16', '480p')], [[1024, 1024], [832, 480], [480, 832]]);
  for (const a of ['16:9', '9:16', '4:3', '3:4', '21:9']) for (const n of pictureSize(a)) assert.equal(n % 32, 0);
});
