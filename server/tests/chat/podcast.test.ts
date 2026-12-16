import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.STUDIO_RETRY_MS = '10';
process.env.SPEECH_RETRY_MS = '10';
process.env.BROWSER_PATH = 'none'; // no headless browser: a test's video is made from the pictures it sends
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
type ProviderRow = import('../../src/core/db.ts').ProviderRow;
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { audioDir, podcastSpeakers, request, KINDS, saveVideo } = await import('../../src/chat/studio.ts');
type Video = import('../../src/chat/studio.ts').Video;
const { soundMs } = await import('../../src/chat/speech.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');

// 24 kHz 16-bit mono WAV of `ms` of silence
const wav = (ms: number) => {
  const data = Buffer.alloc(48 * ms);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24);
  h.writeUInt32LE(48000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
};

// One mock for the model writing the script (scripted replies) and the speech API (a WAV as long as the words, or 429s).
let replies: string[] = [];
let busy = 0; // speech requests answered 429 before it reads
let draws: number[] = []; // the image model's answers in turn (200: a picture, else that error status)
let drawCalls = 0;
let refused = 0; // requests to write answered 401 (a refused key)
let writeCalls = 0;
const asked: { messages: { role: string; content: string }[] }[] = [];
const spoken: { model: string; input: string; voice?: string }[] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models/tts')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'gemini/gemini-2.5-flash-preview-tts' }] }));
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    if (req.url!.endsWith('/audio/speech')) {
      if (busy > 0 && busy--) return void res.writeHead(429, { 'Content-Type': 'application/json' }).end('{"error":{"message":"rate limited"}}');
      const b = JSON.parse(raw);
      spoken.push(b);
      return void res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(wav(10 * b.input.length));
    }
    if (req.url!.endsWith('/images/generations')) {
      drawCalls++;
      const status = draws.shift() ?? 200;
      if (status !== 200) return void res.writeHead(status, { 'Content-Type': 'application/json' }).end('{"error":{"message":"Insufficient credit"}}');
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
      return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ created: 0, data: [{ b64_json: png.toString('base64') }] }));
    }
    writeCalls++;
    if (refused > 0 && refused--) return void res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":{"message":"Invalid API key"}}');
    asked.push(JSON.parse(raw));
    const content = replies.shift() ?? 'no more replies';
    const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...c })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
const url = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`;
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', url, '', 'local');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'far', 'Far', 'openai', url, '', 'cloud');

const app = express().use(express.json()).use('/notebooks', notebooks).use('/settings', settings);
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
type Out = { id: string; status: string; error: string | null; progress: string; content: { speakers: { name: string; voice?: string }[]; lines: { speaker: number; text: string; ms?: number }[]; audio?: string } | null };
const wait = async (nb: string, id: string) => {
  for (let i = 0; i < 200; i++) {
    const o = ((await call('GET', `/notebooks/${nb}/studio`)).data as Out[]).find((x) => x.id === id)!;
    if (o.status !== 'running') return o;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still running');
};
const script = (speakers: string[], lines: [string, string][]) => JSON.stringify({ title: 'Hoán vị lặp', speakers: speakers.map((name, i) => ({ name, role: i ? 'guest' : 'host' })), lines: lines.map(([speaker, text]) => ({ speaker, text })) });
const talk = script(['Lan', 'Minh'], [['Lan', 'Chào mọi người.'], ['Minh', 'Hôm nay ta nói về hoán vị lặp.'], ['Lan', 'Nó là gì vậy?'], ['minh', 'Là cách xếp các vật có thể giống nhau.']]);

async function notebook() {
  const nb = (await call('POST', '/notebooks', { name: 'Toán rời rạc' })).data.notebook.id as string;
  const text = 'Hoán vị lặp là cách xếp n vật trong đó có vật giống nhau.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', nb, 'chuong3.md', 'text/markdown', text.length, text, Date.now()); // the source's id: the notebook's, so each test has its own
  writeFileSync(path.join(UPLOAD_DIR, nb), text);
  await call('POST', `/notebooks/${nb}/sources`, { files: [{ id: nb }] });
  return nb;
}
const start = async (nb: string, options: object) => ((await call('POST', `/notebooks/${nb}/studio`, { kind: 'podcast', providerId: 'lm', model: 'main', options })).data as Out[])[0].id;

test('the request: a talk of 2 to 4, a lesson of 1 or 2, its length in words', () => {
  assert.equal(podcastSpeakers({}), 2);
  assert.equal(podcastSpeakers({ style: 'lesson', speakers: 4 }), 2);
  assert.equal(podcastSpeakers({ style: 'talk', speakers: 1 }), 2);
  assert.match(request(KINDS.podcast, { count: 'fewer', speakers: 3 }), /about 3 minutes in all: 450 to 550 words in English, 500 to 600 in Vietnamese: a deep dive, a real conversation between 3 people: a host .* and 2 guests, one who knows the subject well and the other who asks/);
  assert.match(request(KINDS.podcast, { style: 'lesson', count: 'more' }), /11 minutes in all: 1750 to 1900 words in English, 1900 to 2050 in Vietnamese: a lesson by one teacher/);
  assert.match(request(KINDS.podcast, {}), /no Markdown, lists, emojis, symbols, LaTeX or code/);
  // the other formats: their speakers kept in range, each its own brief
  assert.equal(podcastSpeakers({ style: 'brief', speakers: 3 }), 1);
  assert.equal(podcastSpeakers({ style: 'critique', speakers: 4 }), 3);
  assert.match(request(KINDS.podcast, { style: 'brief' }), /a brief: one host gives a bite-sized overview/);
  assert.match(request(KINDS.podcast, { style: 'critique' }), /a critique: a host and an expert reviewer/);
  assert.match(request(KINDS.podcast, { style: 'debate', speakers: 3 }), /a debate: a moderator and 2 debaters who take different positions/);
  assert.match(request(KINDS.podcast, { style: 'talkshow' }), /a talk show: an energetic host and 1 guest /);
});

test('a podcast: the script is checked, then every line read aloud in its speaker voice; one file to download', async () => {
  assert.deepEqual((await call('POST', '/settings/voice/models', { providerId: 'lm' })).data, ['edge-tts', 'gemini/gemini-2.5-flash-preview-tts']);
  await call('PUT', '/settings/voice', { choice: { providerId: 'lm', model: 'edge-tts' } });
  const nb = await notebook();

  // the names are picked knowing the voices
  assert.match(request(KINDS.podcast, { speakers: 2 }), /in order, the voices are speaker 1: female, speaker 2: male: pick names that fit them/);
  // a speaker who is not in the list: told, and written again
  replies = [script(['Lan', 'Minh'], [['Lan', 'a'], ['Hoa', 'b'], ['Minh', 'c'], ['Lan', 'd']]), talk];
  asked.length = 0;
  spoken.length = 0;
  busy = 1; // the first line waits out a 429
  const o = await wait(nb, await start(nb, { style: 'talk', speakers: 2, count: 'fewer' }));
  assert.equal(o.status, 'done', o.error ?? '');
  assert.match(asked[1].messages.at(-1)!.content, /"Hoa" is not one of the speakers \(Lan, Minh\)/);
  assert.deepEqual(o.content!.lines.map((l) => l.speaker), [0, 1, 0, 1]); // "minh" is Minh
  assert.deepEqual(spoken.map((s) => s.model), ['edge-tts/vi-VN-HoaiMyNeural', 'edge-tts/vi-VN-NamMinhNeural', 'edge-tts/vi-VN-HoaiMyNeural', 'edge-tts/vi-VN-NamMinhNeural']);
  assert.deepEqual(o.content!.speakers.map((s) => s.voice), ['vi-VN-HoaiMyNeural', 'vi-VN-NamMinhNeural']);
  assert.equal(o.content!.lines[0].ms, 10 * 'Chào mọi người.'.length);
  assert.equal(o.content!.audio, 'wav');
  assert.equal(o.progress, '');

  const one = await fetch(`${base}/notebooks/${nb}/studio/${o.id}/audio/1`);
  assert.equal(one.headers.get('content-type'), 'audio/wav');
  const all = await fetch(`${base}/notebooks/${nb}/studio/${o.id}/audio`);
  assert.match(all.headers.get('content-disposition')!, /Ho.*v.*l.*\.wav/);
  assert.equal(soundMs(new Uint8Array(await all.arrayBuffer()), 'audio/wav'), o.content!.lines.reduce((n, l) => n + l.ms!, 0));
  assert.equal((await fetch(`${base}/notebooks/${nb}/studio/${o.id}/audio/9`)).status, 404);

  // other voices: read again, the script as it is
  spoken.length = 0;
  await call('POST', `/notebooks/${nb}/studio/${o.id}/record`, { voices: ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'] });
  assert.equal((await wait(nb, o.id)).status, 'done');
  assert.deepEqual(spoken.map((s) => s.model), ['edge-tts/vi-VN-NamMinhNeural', 'edge-tts/vi-VN-HoaiMyNeural', 'edge-tts/vi-VN-NamMinhNeural', 'edge-tts/vi-VN-HoaiMyNeural']);

  await call('DELETE', `/notebooks/${nb}/studio/${o.id}`);
  assert.ok(!existsSync(audioDir(o.id)));
});

test('a podcast without a voice model keeps its script; Record again reads it once one is picked; cloud voices obey local only', async () => {
  await call('PUT', '/settings/voice', { choice: null });
  const nb = await notebook();
  replies = [talk];
  const o = await wait(nb, await start(nb, {}));
  assert.equal(o.status, 'error');
  assert.match(o.error!, /The script is written, but reading it aloud failed: no voice model is picked/);
  assert.equal(o.content!.lines.length, 4); // kept

  await call('PUT', '/settings/voice', { choice: { providerId: 'lm', model: 'gemini/gemini-2.5-flash-preview-tts' } });
  spoken.length = 0;
  await call('POST', `/notebooks/${nb}/studio/${o.id}/record`, {});
  assert.equal((await wait(nb, o.id)).status, 'done');
  assert.deepEqual(spoken.map((s) => [s.model, s.voice]).slice(0, 2), [['gemini/gemini-2.5-flash-preview-tts', 'Kore'], ['gemini/gemini-2.5-flash-preview-tts', 'Puck']]);

  setLocalOnlyMode(true);
  assert.match((await call('PUT', '/settings/voice', { choice: { providerId: 'far', model: 'x' } })).data.error, /Local only mode is on/);
  setLocalOnlyMode(false);
});

test("an agent makes a podcast with nb_studio: every choice, voices by their names, told first when it can't be read aloud", async () => {
  const { notebookAgentTools } = await import('../../src/agent/notebooks.ts');
  const nb = await notebook();
  run("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('agentrun-1', 'Agent', 1, 1)");
  const lm = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', 'lm')!;
  const studio = new Map(notebookAgentTools({ dir: null, approval: 'all', mustPlan: false, conversationId: 'agentrun-1', who: () => ({ provider: lm, model: 'main' }), ui: false })).get('nb_studio')!;
  const go = async (args: object) => (await studio.run({ notebook: nb, kind: 'podcast', ...args } as never, new AbortController().signal)).text;

  await call('PUT', '/settings/voice', { choice: null });
  asked.length = 0;
  assert.match(await go({}), /No voice model is picked yet: .* Models page, Voice tab/);
  await call('PUT', '/settings/voice', { choice: { providerId: 'lm', model: 'edge-tts' } });
  assert.match(await go({ voices: ['Mai'] }), /edge-tts has no voice "Mai"\. Its voices: vi-VN-HoaiMyNeural "Hoài My" \(female\), vi-VN-NamMinhNeural "Nam Minh" \(male\)/);
  assert.equal(asked.length, 0); // no script written for nothing

  replies = [script(['Minh'], [['Minh', 'Chào các em.'], ['Minh', 'Hôm nay học hoán vị lặp.'], ['Minh', 'Có n vật, vài vật giống nhau.'], ['Minh', 'Hết bài.']])];
  spoken.length = 0;
  const lesson = { style: 'lesson', speakers: 1, voices: ['nam minh'], count: 'more', topic: 'Chỉ hoán vị lặp' };
  const said = await go(lesson);
  const id = /\(item (\S+),/.exec(said)![1];
  // asked again on the next round while it is made (Gemma 4 did): the same item, not a second one
  assert.match(await go(lesson), new RegExp(`already being made \\(item ${id},`));
  const o = await wait(nb, id);
  assert.equal(o.status, 'done', o.error ?? '');
  assert.match(asked[0].messages.at(-1)!.content, /11 minutes in all: 1750 to 1900 words in English, 1900 to 2050 in Vietnamese: a lesson by one teacher[^]*Chỉ hoán vị lặp/);
  assert.deepEqual(new Set(spoken.map((s) => s.model)), new Set(['edge-tts/vi-VN-NamMinhNeural'])); // the voice asked for by its name
  assert.equal(spoken.length, 4);
  assert.match(await go({ kind: 'quiz', speakers: 2 }), /for a podcast only/);
});

test('a video: slides whose notes are the narration, each read aloud in one voice; its slides and clips are served', async () => {
  await call('PUT', '/settings/voice', { choice: { providerId: 'lm', model: 'edge-tts' } });
  const nb = await notebook();
  const deck = (notes: string[]) =>
    JSON.stringify({
      title: 'Hoán vị lặp',
      markdown: notes.map((n, i) => `## Phần ${i + 1}\n- một ý ngắn\n- một ý nữa${n ? `\nNote: ${n}` : ''}`).join('\n\n'),
    });
  // a slide without its narration: told, and made again
  replies = [deck(['Hôm nay ta học hoán vị lặp.', '']), deck(['Hôm nay ta học hoán vị lặp.', 'Vậy là hết bài.'])];
  asked.length = 0;
  spoken.length = 0;
  const id = ((await call('POST', `/notebooks/${nb}/studio`, { kind: 'video', providerId: 'lm', model: 'main', options: { voices: ['vi-VN-NamMinhNeural'] } })).data as Out[])[0].id;
  const o = (await wait(nb, id)) as unknown as { status: string; error: string | null; content: { slides: unknown[]; narration: number[]; audio: string; voice: string } };
  assert.equal(o.status, 'done', o.error ?? '');
  assert.match(asked[0].messages.at(-1)!.content, /one narrator reads its Note: aloud.*read aloud word for word/);
  assert.match(asked[1].messages.at(-1)!.content, /every slide needs a Note: line/);
  assert.deepEqual(spoken.map((s) => [s.model, s.input]), [
    ['edge-tts/vi-VN-NamMinhNeural', 'Hoán vị lặp'], // the title over the cover
    ['edge-tts/vi-VN-NamMinhNeural', 'Hôm nay ta học hoán vị lặp.'],
    ['edge-tts/vi-VN-NamMinhNeural', 'Vậy là hết bài.'],
  ]);
  assert.deepEqual(o.content.narration, [10 * 'Hoán vị lặp'.length, 10 * 'Hôm nay ta học hoán vị lặp.'.length, 10 * 'Vậy là hết bài.'.length]);
  assert.equal(o.content.voice, 'vi-VN-NamMinhNeural');
  const get = (u: string) => fetch(`${base}/notebooks/${nb}/studio/${id}${u}`);
  assert.equal((await get('/slides/1.png')).headers.get('content-type'), 'image/png');
  assert.equal((await get('/slides/3.png')).status, 200);
  assert.equal((await get('/narration/2')).headers.get('content-type'), 'audio/wav');
  assert.equal((await get('/narration/3')).status, 404);
});

test("a deck's pictures: drawn for its Image: lines, and none more once the image model is out of credit", async () => {
  await call('PUT', '/settings/image', { choice: { providerId: 'lm', model: 'flux' } });
  const nb = await notebook();
  replies = [JSON.stringify({ title: 'Hoán vị lặp', markdown: [1, 2, 3, 4].map((i) => `## Phần ${i}\n- một ý\n- ý nữa\nImage: scene ${i}\nNote: nói`).join('\n\n') })];
  [draws, drawCalls] = [[200, 402], 0];
  asked.length = 0;
  const id = ((await call('POST', `/notebooks/${nb}/studio`, { kind: 'slides', providerId: 'lm', model: 'main' })).data as Out[])[0].id;
  const o = (await wait(nb, id)) as unknown as { status: string; error: string | null; content: { slides: { picture?: string }[] } };
  await call('PUT', '/settings/image', { choice: null });
  assert.equal(o.status, 'done', o.error ?? '');
  assert.match(asked[0].messages.at(-1)!.content, /add a line `Image: …`/);
  assert.equal(drawCalls, 2); // the 402 ends the drawing: slides 3 and 4 are not asked for
  assert.deepEqual(o.content.slides.map((s) => s.picture), ['png', undefined, undefined, undefined]);
  assert.equal((await fetch(`${base}/notebooks/${nb}/studio/${id}/picture/0`)).headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${base}/notebooks/${nb}/studio/${id}/picture/1`)).status, 404);
});

test('making stops at once on an error another try cannot fix (a refused key), with no more tries', async () => {
  const nb = await notebook();
  [refused, writeCalls] = [5, 0];
  const id = ((await call('POST', `/notebooks/${nb}/studio`, { kind: 'slides', providerId: 'lm', model: 'main' })).data as Out[])[0].id;
  const o = await wait(nb, id);
  refused = 0;
  assert.equal(o.status, 'error');
  assert.match(o.error ?? '', /Failed after 1 tries/);
  assert.equal(writeCalls, 1);
});

test('Try again: a failed item is made anew in its place with its model; one not failed is refused', async () => {
  const nb = await notebook();
  [refused, writeCalls] = [1, 0];
  const id = ((await call('POST', `/notebooks/${nb}/studio`, { kind: 'slides', providerId: 'lm', model: 'main' })).data as Out[])[0].id;
  assert.equal((await wait(nb, id)).status, 'error');
  replies = [JSON.stringify({ title: 'Hoán vị lặp', markdown: '## Phần 1\n- một ý\n- ý nữa\nNote: nói' })];
  const list = (await call('POST', `/notebooks/${nb}/studio/${id}/retry`)).data as Out[];
  assert.equal(list.length, 1); // in its place, not a new item
  const o = await wait(nb, id);
  assert.equal(o.status, 'done', o.error ?? '');
  assert.equal(o.error, null);
  assert.equal(writeCalls, 2); // the refused try, then the one that wrote it
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${id}/retry`)).status, 400);
});

test('a video as one MP4: a JPEG per slide and its narration, encoded by ffmpeg; wrong pictures refused', async (t) => {
  const { execFileSync } = await import('node:child_process');
  try {
    execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version']);
  } catch {
    return t.skip('ffmpeg is not installed');
  }
  const { createCanvas } = await import('@napi-rs/canvas');
  const jpeg = () => createCanvas(320, 180).encodeSync('jpeg');
  await call('PUT', '/settings/voice', { choice: { providerId: 'lm', model: 'edge-tts' } });
  const nb = await notebook();
  replies = [JSON.stringify({ title: 'Hoán vị', markdown: '## Một\n- a\n- b\nNote: Câu một.\n\n## Hai\n- c\n- d\nNote: Câu hai.' })];
  const id = ((await call('POST', `/notebooks/${nb}/studio`, { kind: 'video', providerId: 'lm', model: 'main' })).data as Out[])[0].id;
  assert.equal((await wait(nb, id)).status, 'done');
  const send = (pics: Uint8Array[]) => {
    const form = new FormData();
    for (const p of pics) form.append('frames', new Blob([p as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), 'f.jpg');
    return fetch(`${base}/notebooks/${nb}/studio/${id}/video.mp4`, { method: 'POST', body: form });
  };
  assert.equal((await send([jpeg()])).status, 400); // 3 clips: the cover and 2 slides
  const file = `${base}/notebooks/${nb}/studio/${id}/video.mp4`;
  assert.equal((await fetch(file)).status, 404); // not made yet
  const made = await send([jpeg(), jpeg(), jpeg()]);
  assert.equal(made.status, 204, await made.clone().text());
  const r = await fetch(`${file}?download`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'video/mp4');
  assert.match(r.headers.get('content-disposition') ?? '', /attachment/);
  // the pictures stop when the voice does
  const mp4Dir = mkdtempSync(path.join(tmpdir(), 'trev-mp4-'));
  t.after(() => rmSync(mp4Dir, { recursive: true, force: true }));
  const out = path.join(mp4Dir, 'v.mp4');
  writeFileSync(out, Buffer.from(await (await fetch(file)).arrayBuffer()));
  const probe = (s: string) => parseFloat(execFileSync((process.env.FFMPEG_PATH || 'ffmpeg').replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1'), ['-v', 'error', '-select_streams', s, '-show_entries', 'stream=duration', '-of', 'csv=p=0', out]).toString());
  assert.ok(Math.abs(probe('v:0') - probe('a:0')) < 0.2, `video ${probe('v:0')} s, audio ${probe('a:0')} s`);
  const mp4 = Buffer.from(await r.arrayBuffer());
  assert.equal(mp4.subarray(4, 8).toString(), 'ftyp');
  // with the last scene: the last slide fades into it, its chime over it; it runs on past the voice by the scene less the fade
  const { OUTRO } = await import('../../src/chat/video-file.ts');
  const v = ((await call('GET', `/notebooks/${nb}/studio`)).data as Out[]).find((x) => x.id === id)!.content as unknown as Video;
  await saveVideo(id, v, [jpeg(), jpeg(), jpeg()], undefined, Array.from({ length: OUTRO.fps * OUTRO.seconds }, jpeg));
  writeFileSync(out, Buffer.from(await (await fetch(file)).arrayBuffer()));
  const talk = v.narration!.reduce((a, b) => a + b, 0) / 1000;
  for (const s of ['v:0', 'a:0']) assert.ok(Math.abs(probe(s) - (Math.max(0, talk - OUTRO.fade) + OUTRO.seconds)) < 0.2, `${s}: ${probe(s)} s`);
});

test('a video: each slide fades into the next, fully shown as its narration starts; as long as the narration', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  try {
    execFileSync(ffmpeg, ['-version']);
  } catch {
    return t.skip('ffmpeg is not installed');
  }
  const { createCanvas } = await import('@napi-rs/canvas');
  const { chime, CROSSFADE, slidesVideo } = await import('../../src/chat/video-file.ts');
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-fade-'));
  const colour = (fill: string) => {
    const c = createCanvas(320, 180);
    const g = c.getContext('2d');
    g.fillStyle = fill;
    g.fillRect(0, 0, 320, 180);
    return c.encodeSync('jpeg');
  };
  const ms = [1000, 1500, 800];
  const clips = ms.map((m, i) => (writeFileSync(path.join(dir, `${i}.wav`), chime(m / 1000)), path.join(dir, `${i}.wav`)));
  const out = path.join(dir, 'v.mp4');
  writeFileSync(out, await slidesVideo([colour('#ff0000'), colour('#0000ff'), colour('#00ff00')], clips, ms));
  // the colour of the whole picture at a moment, as one pixel
  const at = (s: number) => [...execFileSync(ffmpeg, ['-v', 'error', '-ss', String(s), '-i', out, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];
  const probe = (s: string) => parseFloat(execFileSync(ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1'), ['-v', 'error', '-select_streams', s, '-show_entries', 'stream=duration', '-of', 'csv=p=0', out]).toString());
  try {
    for (const s of ['v:0', 'a:0']) assert.ok(Math.abs(probe(s) - 3.3) < 0.15, `${s}: ${probe(s)} s`);
    const [r0, , b0] = at(0.3);
    assert.ok(r0 > 200 && b0 < 50, `red first: ${at(0.3)}`);
    const [r1, , b1] = at(1 - CROSSFADE / 2); // halfway through the fade: red and blue mixed
    assert.ok(r1 > 60 && r1 < 200 && b1 > 60 && b1 < 200, `a mix: ${[r1, b1]}`);
    const [r2, , b2] = at(1.1); // blue's narration has started: blue alone
    assert.ok(r2 < 50 && b2 > 200, `blue: ${at(1.1)}`);
    const [, g3] = at(3.1);
    assert.ok(g3 > 200, `green last: ${at(3.1)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the chime: a 16-bit mono WAV as long as the last scene, loud but never clipped', async () => {
  const { chime, OUTRO } = await import('../../src/chat/video-file.ts');
  const w = chime();
  assert.deepEqual([w.subarray(0, 4).toString(), w.subarray(8, 16).toString(), w.readUInt16LE(22), w.readUInt32LE(24), w.readUInt16LE(34)], ['RIFF', 'WAVEfmt ', 1, 44100, 16]);
  assert.equal(w.readUInt32LE(40), OUTRO.seconds * 44100 * 2);
  let peak = 0;
  for (let i = 44; i < w.length; i += 2) peak = Math.max(peak, Math.abs(w.readInt16LE(i)));
  assert.ok(peak > 8000 && peak < 32767, `peak ${peak}`);
  assert.equal(w.readInt16LE(44), 0); // silent until the logo lands
});

test('video revise: rewrites 1 slide, re-narrates only its clip, drops stale video.mp4, and undo restores slide + audio', async () => {
  await call('PUT', '/settings/voice', { choice: { providerId: 'lm', model: 'tts-1' } });
  const nb = (await call('POST', '/notebooks', { name: 'VideoReviseNb' })).data.notebook.id as string;
  const text = 'Cache keeps recent items fast. RAM stores working programs.';
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'vid-src', 'notes.md', 'text/plain', text.length, text, Date.now());
  writeFileSync(path.join(UPLOAD_DIR, 'vid-src'), text);
  await call('POST', `/notebooks/${nb}/sources`, { files: [{ id: 'vid-src' }] });

  const initialVideo = {
    title: 'Fast Memory',
    markdown: '## Why cache matters?\nNote: Ever wondered why programs run faster?\n\n## Cache speed\n- Saves recent values\nNote: Short original note.',
  };
  replies = [JSON.stringify(initialVideo)];
  spoken.length = 0;
  const started = (await call('POST', `/notebooks/${nb}/studio`, { kind: 'video', providerId: 'lm', model: 'main' })).data as { id: string }[];
  const outId = started[0].id;
  let item: { status: string; content: Video & { undo?: unknown } } | undefined;
  for (let i = 0; i < 100; i++) {
    item = ((await call('GET', `/notebooks/${nb}/studio`)).data as typeof item[]).find((x) => x && 'status' in x)!;
    if (item && item.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(item?.status, 'done');
  const origMs = item!.content.narration![2];
  // Simulate a pre-rendered video.mp4 that must be invalidated after revise/undo
  const mp4Path = path.join(audioDir(outId), 'video.mp4');
  writeFileSync(mp4Path, Buffer.from('stale-mp4'));

  spoken.length = 0;
  const longerNote = 'This much longer revised narration explains exactly how L1 cache serves data.';
  replies = [JSON.stringify({ markdown: `## Cache speed updated\n- Keeps hot data close\nNote: ${longerNote}` })];
  const rev = await call('POST', `/notebooks/${nb}/studio/${outId}/revise`, { slide: 1, instruction: 'expand explanation' });
  assert.equal(rev.status, 200);
  // Only the revised slide (clip index 2) was spoken again
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].input, longerNote);
  assert.equal(existsSync(mp4Path), false);
  const afterRev = (rev.data as { id: string; content: Video & { undo?: unknown } }[]).find((x) => x.id === outId)!;
  assert.equal(afterRev.content.slides[1].title, 'Cache speed updated');
  assert.ok(afterRev.content.narration![2] > origMs);
  assert.ok(afterRev.content.undo);

  // Undo restores slide content, original narration ms, and removes stale video.mp4 if recreated
  writeFileSync(mp4Path, Buffer.from('stale-mp4-2'));
  const undone = await call('POST', `/notebooks/${nb}/studio/${outId}/revise`, { undo: true });
  assert.equal(undone.status, 200);
  assert.equal(existsSync(mp4Path), false);
  const afterUndo = (undone.data as { id: string; content: Video & { undo?: unknown } }[]).find((x) => x.id === outId)!;
  assert.equal(afterUndo.content.slides[1].title, 'Cache speed');
  assert.equal(afterUndo.content.narration![2], origMs);
  assert.equal(afterUndo.content.undo, undefined);
});
