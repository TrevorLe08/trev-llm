import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { all, db, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { boards } = await import('../../src/routes/boards.ts');
const { boardPrompt, boardTools, fullPrompt, markInterruptedItems, mentioned } = await import('../../src/chat/boards.ts');
const { saveUpload, setImageChoice } = await import('../../src/chat/images.ts');
const { setVideoChoice } = await import('../../src/chat/videos.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { sweepUnsentUploads } = await import('../../src/chat/store.ts');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake picture')]);
const drawn: { prompt: string; images?: string[] }[] = [];
let busy = 0;
let most = 0;
let hold: Promise<void> | null = null;
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', async () => {
    drawn.push(JSON.parse(raw));
    most = Math.max(most, ++busy);
    await (hold ?? new Promise((r) => setTimeout(r, 20)));
    busy--;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ created: 0, data: [{ b64_json: PNG.toString('base64') }] }));
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');

const app = express().use(express.json()).use('/boards', boards).use('/conversations', conversations);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/boards`;
after(() => {
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (method: string, p: string, body?: unknown): Promise<{ status: number; data: any }> => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};
const newBoard = async () => (await call('POST', '', { name: 'Fox' })).data.id as string;
const ask = (over: object = {}) => ({ kind: 'image', prompt: 'a fox', count: 1, options: { aspect: '16:9', size: '1K' }, ...over });
async function settled(id: string) {
  for (let n = 0; n < 200; n++) {
    const { items } = (await call('GET', `/${id}`)).data;
    if (items.every((i: { status: string }) => i.status !== 'running')) return items;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('still running');
}

test('a clip of two characters: a model that takes references gets both, another refuses; one picture is the first frame', async () => {
  const id = await newBoard();
  const upload = () => saveUpload('a.png', { bytes: PNG, mime: 'image/png' });
  const items = (await call('POST', `/${id}/pictures`, { ids: [upload(), upload()] })).data as { id: string }[];
  const refs = items.map((i) => i.id);
  run("UPDATE board_items SET character = 'Lan' WHERE id = ?", refs[0]);
  const film = async (over: object) => {
    const r = await call('POST', `/${id}/make`, { kind: 'video', prompt: 'they dance', count: 1, options: { aspect: '16:9', resolution: '480p', seconds: 5 }, ...over });
    await settled(id); // the mock makes no clip: only what it was sent matters here
    return { ...r, sent: drawn.at(-1) as unknown as { prompt: string; image?: object; reference_images?: object[] } };
  };
  setVideoChoice({ providerId: 'lm', model: 'wan-2.2' });
  assert.equal((await call('GET', '/makers')).data.video.refs, false);
  assert.match((await film({ refs })).data.error, /starts from one picture/);

  setVideoChoice({ providerId: 'lm', model: 'xai/grok-imagine-video' });
  assert.equal((await call('GET', '/makers')).data.video.refs, true);
  const two = await film({ refs: [refs[1]], prompt: '@Lan dances' });
  assert.equal(two.status, 200, JSON.stringify(two.data));
  assert.deepEqual([two.sent.reference_images?.length, two.sent.image], [2, undefined]);
  assert.equal(two.sent.prompt, 'Lan (the character in <IMAGE_1>) dances');
  const sheet = await film({ refs: [refs[0]] }); // a character's sheet is no first frame
  assert.deepEqual([sheet.sent.reference_images?.length, sheet.sent.image], [1, undefined]);
  const one = await film({ refs: [refs[1]] });
  assert.ok(one.sent.image && !one.sent.reference_images);
  setVideoChoice(null);
});

test('no model picked: refused, nothing on the board', async () => {
  const id = await newBoard();
  const r = await call('POST', `/${id}/make`, ask());
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Pick an image model/);
  assert.equal((await call('GET', `/${id}`)).data.items.length, 0);
});

test('options of another model: a shape it cannot draw is refused, the rest is left out', async () => {
  setImageChoice({ providerId: 'lm', model: 'flux' });
  const id = await newBoard();
  assert.match((await call('POST', `/${id}/make`, ask({ options: { aspect: '8:1', size: '1K' } }))).data.error, /does not draw 8:1/);
  const [made] = (await call('POST', `/${id}/make`, ask({ options: { aspect: '16:9', size: '4K' } }))).data;
  assert.deepEqual(made.options, { aspect: '16:9', size: '1K' });
  await settled(id);
});

test('several pictures one at a time on a local model; an edit is a new version sent with its picture', async () => {
  setImageChoice({ providerId: 'lm', model: 'flux' });
  const id = await newBoard();
  await call('POST', `/${id}/make`, ask({ count: 3 }));
  const [first, second] = await settled(id);
  assert.equal(most, 1);
  assert.notEqual(first.root_id, second.root_id);
  await call('POST', `/${id}/make`, ask({ prompt: 'make it blue', edit: first.id }));
  const edited = (await settled(id)).at(-1);
  assert.equal(edited.root_id, first.root_id);
  assert.deepEqual(edited.refs, [first.id]);
  assert.equal(drawn.at(-1)!.images!.length, 1);
  sweepUnsentUploads();
  assert.ok(existsSync(path.join(UPLOAD_DIR, edited.attachment_id)));
  assert.equal((await call('GET', '')).data.find((b: { id: string }) => b.id === id).cover, edited.attachment_id);
});

test('a character: drawn as a sheet, then sent along wherever @name is written', async () => {
  const id = await newBoard();
  await call('POST', `/${id}/make`, ask({ prompt: 'black hair, blue shirt', character: 'Minh' }));
  const [sheet] = await settled(id);
  assert.match(drawn.at(-1)!.prompt, /^Character sheet.*black hair, blue shirt$/);
  await call('POST', `/${id}/make`, ask({ prompt: '@minh on a bus' }));
  const scene = (await settled(id)).at(-1);
  assert.deepEqual([scene.refs, scene.character], [[sheet.id], null]);
  assert.equal(drawn.at(-1)!.prompt, 'Minh (the character in reference picture 1) on a bus');
  assert.equal((await call('PATCH', `/items/${scene.id}`, { character: 'MINH' })).status, 400); // one of each name
  assert.equal((await call('PATCH', `/items/${sheet.id}`, { character: null })).data.character, null);
});

test('mentions: the longest name wins and the newest version is used', () => {
  const c = (id: string, character: string) => ({ id, character, status: 'done' as const, kind: 'image' as const });
  const items = [c('1', 'Lan'), c('2', 'Lan Anh'), c('3', 'Lan Anh')];
  assert.deepEqual(mentioned('@Lan Anh waves', items), [{ name: 'Lan Anh', id: '3' }]);
  assert.deepEqual(mentioned('@lan meets @lan anh', items).map((m) => m.id), ['3', '1']);
  assert.equal(fullPrompt({ prompt: '@Lan meets @Lan Anh' }, mentioned('@Lan meets @Lan Anh', items), ['1', '3']), 'Lan (the character in reference picture 1) meets Lan Anh (the character in reference picture 2)');
});

test('deleting: a running one is stopped, a board takes its files along, others keep theirs', async () => {
  let go = () => {};
  hold = new Promise((r) => (go = r));
  const id = await newBoard();
  const [a, b] = (await call('POST', `/${id}/make`, ask({ count: 2 }))).data;
  const before = drawn.length;
  await call('DELETE', `/items/${b.id}`); // still waiting its turn
  await new Promise((r) => setTimeout(r, 50));
  go();
  hold = null;
  const items = await settled(id);
  assert.deepEqual(items.map((i: { id: string }) => i.id), [a.id]);
  assert.ok(drawn.length - before <= 1); // the deleted one was never asked for
  const own = saveUpload('mine.png', { bytes: PNG, mime: 'image/png' });
  const other = await newBoard();
  await call('POST', `/${id}/pictures`, { ids: [own] });
  await call('POST', `/${other}/pictures`, { ids: [own] });
  await call('DELETE', `/${id}`);
  assert.equal(existsSync(path.join(UPLOAD_DIR, items[0].attachment_id)), false);
  assert.ok(existsSync(path.join(UPLOAD_DIR, own)));
  assert.equal(all('SELECT * FROM board_items WHERE board_id = ?', id).length, 0);
});

test('an item cut short by a restart says so', async () => {
  const id = await newBoard();
  run("INSERT INTO board_items (id, board_id, root_id, kind, prompt, options, refs, status, model, created_at) VALUES ('x', ?, 'x', 'image', 'p', '{}', '[]', 'running', 'm', 1)", id);
  markInterruptedItems();
  assert.match((await settled(id))[0].error, /closed while/);
});

const agent = (id: string, vision = true) => {
  const tools = new Map(boardTools(id, () => vision));
  return (name: string, args: Record<string, unknown>, signal = new AbortController().signal) => tools.get(name)!.run(args, signal);
};
const idIn = (text: string) => /#[0-9a-f]{8}/.exec(text)![0];

test('the agent makes a character, a scene with it and a new version, and is told what is on the board', async () => {
  const id = await newBoard();
  const use = agent(id);
  assert.match(boardPrompt(id, true).board, /empty/);
  const sheet = await use('image_create', { prompt: 'a boy in a red coat', character: '@Minh' });
  assert.ok(sheet.ok && sheet.file!.id, sheet.text);
  await assert.rejects(async () => use('image_create', { prompt: 'another', character: 'minh' }), /already has a character/);
  const scene = await use('image_create', { prompt: '@Minh at a market', aspect: '9:16' });
  assert.match(drawn.at(-1)!.prompt, /^Minh \(the character in reference picture 1\) at a market/);
  const next = await use('image_create', { prompt: 'make it night', edit: idIn(scene.text) });
  const { board, guide } = boardPrompt(id, false);
  assert.match(board, new RegExp(`${idIn(next.text)} picture, version 2 of 2, 9:16: make it night`)); // an edit keeps its shape
  assert.match(board, /character @Minh/);
  assert.doesNotMatch(guide, /board_look/);
  assert.ok((await use('board_look', { id: idIn(next.text) })).image);
  assert.equal((await agent(id, false)('board_look', { id: idIn(next.text) })).ok, false);
  await assert.rejects(async () => use('image_create', { prompt: 'x', edit: '#00000000' }), /Nothing on the board/);
});

test('the agent is told of every picture, the old ones in short', async () => {
  const id = await newBoard();
  for (let n = 0; n < 70; n++)
    run("INSERT INTO board_items (id, board_id, root_id, kind, prompt, options, refs, status, model, created_at) VALUES (?, ?, ?, 'image', ?, '{}', '[]', 'done', 'm', ?)", `many${n}-${id}`, id, `many${n}-${id}`, 'x'.repeat(300), n);
  const lines = boardPrompt(id, true).board.split('\n').filter((l) => l.startsWith('#'));
  assert.equal(lines.length, 70);
  assert.equal(lines[9].match(/x+$/)![0].length, 60);
  assert.equal(lines[10].match(/x+$/)![0].length, 200);
});

test('the agent keeps the notes and reads them back; an unclear change alters nothing', async () => {
  const id = await newBoard();
  const use = agent(id);
  assert.doesNotMatch(boardPrompt(id, true).board, /<notes>/);
  await use('board_note', { new_str: '## Style\nink' });
  await use('board_note', { new_str: '## Scenes\n- ink pond' });
  assert.equal((await use('board_note', { old_str: 'ink', new_str: 'oil' })).ok, false); // there twice
  assert.ok((await use('board_note', { old_str: 'Style\nink', new_str: 'Style\n$& oil' })).ok); // no pattern of replace()
  assert.match(boardPrompt(id, true).board, /<notes>\n## Style\n\$& oil\n\n## Scenes\n- ink pond\n<\/notes>/);
  assert.equal((await use('board_note', { new_str: 'x'.repeat(20_001) })).ok, false);
  await call('PATCH', `/${id}`, { notes: 'mine' });
  assert.equal((await call('GET', `/${id}`)).data.board.notes, 'mine');
});

test('folders: what is made goes in the open one, a picture moves with its versions, deleting one keeps what is in it', async () => {
  const id = await newBoard();
  const { data: f } = await call('POST', `/${id}/folders`, { name: 'Scene 1' });
  assert.equal((await call('POST', `/${id}/folders`, { name: 'scene 1' })).status, 400);
  const other = await newBoard();
  assert.equal((await call('PATCH', `/${other}`, { openFolder: f.id })).status, 404);
  await call('PATCH', `/${id}`, { openFolder: f.id });
  const use = agent(id);
  await call('PATCH', `/${id}`, { openFolder: null }); // left since: the agent still works for where it was asked
  const fox = idIn((await use('image_create', { prompt: 'a fox' })).text);
  const loose = idIn((await agent(id)('image_create', { prompt: 'a hen' })).text);
  const next = idIn((await agent(id)('image_create', { prompt: 'at night', edit: fox })).text);
  const where = async () => new Map((await settled(id)).map((i: { id: string; folder_id: string | null }) => [`#${i.id.slice(0, 8)}`, i.folder_id]));
  assert.deepEqual([...(await where())], [[fox, f.id], [loose, null], [next, f.id]]);
  assert.match(boardPrompt(id, true).board, /Folders: "Scene 1"[\s\S]*at night/);
  await assert.rejects(async () => use('board_move', { ids: [loose, '#00000000'], folder: 'New' }), /Nothing on the board/);
  await use('board_move', { ids: [next], folder: 'Chosen' });
  const now = await where();
  assert.ok(now.get(fox) && now.get(fox) !== f.id && now.get(fox) === now.get(next));
  await use('board_move', { ids: [loose], folder: 'SCENE 1' }); // the one there is
  assert.equal((await where()).get(loose), f.id);
  await call('DELETE', `/folders/${f.id}`);
  assert.equal((await where()).get(loose), null);
  assert.deepEqual((await call('GET', `/${id}`)).data.folders.map((x: { name: string }) => x.name), ['Chosen']);
});

test('stopping the agent stops what it was making; one reply cannot go on making without end', async () => {
  const id = await newBoard();
  const use = agent(id);
  let go = () => {};
  hold = new Promise((r) => (go = r));
  const ac = new AbortController();
  const making = use('image_create', { prompt: 'a fox' }, ac.signal);
  ac.abort();
  go();
  hold = null;
  assert.equal((await making).ok, false);
  assert.equal((await settled(id)).length, 0);
  for (let n = 1; n < 12; n++) assert.ok((await use('image_create', { prompt: 'a fox' })).ok);
  assert.match((await use('image_create', { prompt: 'a fox' })).text, /already/);
});

test('an agent chat is listed by its generation alone and goes with it', async () => {
  const id = await newBoard();
  const url = base.replace(/boards$/, 'conversations');
  const post = (body: object) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const chat = (await (await post({ boardId: id })).json()).conversation;
  assert.equal(chat.board_id, id);
  assert.equal((await post({ boardId: 'gone' })).status, 404);
  assert.deepEqual((await call('GET', `/${id}`)).data.chats.map((c: { id: string }) => c.id), [chat.id]);
  assert.deepEqual(await (await fetch(url)).json(), []);
  assert.deepEqual(await (await fetch(`${url}?q=new`)).json(), []);
  await call('DELETE', `/${id}`);
  assert.equal((await fetch(`${url}/${chat.id}`)).status, 404);
});

test('a model that draws only from words is not sent a picture to change', async () => {
  const id = await newBoard();
  setImageChoice({ providerId: 'lm', model: 'cf/leonardo/lucid-origin' });
  await call('POST', `/${id}/make`, ask());
  const [first] = await settled(id);
  assert.equal(first.status, 'done');
  const r = await call('POST', `/${id}/make`, ask({ edit: first.id }));
  assert.equal(r.status, 400);
  assert.match(r.data.error, /only draws from words/);
});
