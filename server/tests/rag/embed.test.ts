import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run } = await import('../../src/core/db.ts');
const { dropIndex, ensureIndexed, searchChunks } = await import('../../src/rag/chunks.ts');
const { deleteVectors, embedStatus, fuse, hybridSearch, job, queueEmbedding, setEmbedChoice, storedVectors } = await import('../../src/rag/embed.ts');

// A stand-in embedding server that knows one thing: "con trỏ" and "pointer" mean the same. Each input becomes a vector
// over three meanings, so a Vietnamese question lands near the English passage that shares no word with it.
const MEANINGS = [/pointer|con trỏ/i, /recursion|đệ quy/i, /bread|bánh mì/i];
let calls = 0;
let failing = false;
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    calls++;
    if (failing) return void res.writeHead(500).end('{"error":{"message":"down"}}');
    const { input } = JSON.parse(body) as { input: string[] };
    const own = (t: string) => Array.from({ length: 16 }, (_, i) => ([...t].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 16 === i ? 0.5 : 0)); // texts differ a little
    const data = input.map((t, index) => ({ object: 'embedding', index, embedding: [...MEANINGS.map((m) => (m.test(t) ? 1 : 0)), ...own(t)] }));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data }));
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as { port: number }).port;
after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const p = (id: number, score = 0) => ({ id, attachment_id: 'x', start: 0, page: null, heading: '', text: `${id}`, score });
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
};

test('fusion ranks a passage both searches found first, keeps each once, and drops a near-copy of a better one', () => {
  const v = new Map([[1, Float32Array.of(1, 0)], [2, Float32Array.of(0, 1)], [3, Float32Array.of(0, 1)]]);
  const out = fuse([[p(1), p(2)], [p(2), p(3), p(4)]], 10, (id) => v.get(id));
  assert.deepEqual(out.map((x) => x.id), [2, 1, 4]); // 3 says what 2 says
  assert.equal(fuse([[p(1), p(2)], [p(4)]], 2, () => undefined).length, 2);
});

test('a Vietnamese question finds the English passage by meaning; keyword search alone when the model fails or is off', async () => {
  const add = (id: string, text: string) => run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, `${id}.md`, 'text/plain', text.length, text, Date.now());
  add('ptr', 'Function pointers let a program pass behaviour around as data.');
  add('rec', 'Recursion means a function that calls itself until a base case.');
  add('vn', 'Con trỏ hàm trong C là gì? Xem chương 7.');
  await ensureIndexed(['ptr', 'rec', 'vn']);
  const ids = ['ptr', 'rec', 'vn'];
  const sources = async (q: string) => (await hybridSearch(q, ids, 8)).map((h) => h.attachment_id);

  assert.deepEqual(await sources('con trỏ hàm'), ['vn']); // no model: words only

  run("INSERT INTO providers (id, name, kind, base_url, api_key, location, icon) VALUES ('fake', 'Fake', 'openai', ?, '', 'local', '')", `http://127.0.0.1:${port}/v1`);
  setEmbedChoice({ providerId: 'fake', model: 'meaning-1' });
  queueEmbedding(ids);
  await until(() => !job.running);
  assert.equal(embedStatus().embedded, 0); // only notebook sources are counted
  assert.equal(get<{ n: number }>("SELECT count(*) AS n FROM rag_vec WHERE model = 'fake:meaning-1'")!.n, 3);

  const found = await sources('con trỏ hàm');
  assert.ok(found.includes('ptr') && found.includes('vn'), found.join());
  assert.ok(!found.includes('rec')); // nearest by default only, not by meaning

  // another model: the old vectors do not count and are made again
  setEmbedChoice({ providerId: 'fake', model: 'meaning-2' });
  const before = calls;
  await sources('đệ quy');
  await until(() => !job.running);
  assert.ok(calls > before + 1);
  assert.equal(get<{ n: number }>("SELECT count(*) AS n FROM rag_vec WHERE model = 'fake:meaning-2'")!.n, 3);

  failing = true;
  assert.deepEqual(await sources('con trỏ hàm'), ['vn']); // the model is down: words only
  assert.match(job.error, /down|500/);
  failing = false;

  run('DELETE FROM attachments WHERE id = ?', 'ptr');
  assert.equal(get<{ n: number }>("SELECT count(*) AS n FROM rag_vec WHERE attachment_id = 'ptr'")!.n, 0);

  // vectors left by a model no longer in use are listed, and deleted without touching those of the one in use
  setEmbedChoice({ providerId: 'fake', model: 'meaning-3' });
  assert.deepEqual(storedVectors().map((v) => [v.providerId, v.model, v.count, v.bytes, v.inUse]), [['fake', 'meaning-2', 2, 2 * 19 * 4, false]]);
  queueEmbedding(['rec']);
  await until(() => !job.running);
  assert.equal(deleteVectors(false), 1); // vn's, still from meaning-2
  assert.deepEqual(storedVectors().map((v) => [v.model, v.count, v.inUse]), [['meaning-3', 1, true]]);
  assert.equal(deleteVectors(true), 1);
  assert.deepEqual(storedVectors(), []);

  // deleting an attachment mid-embed never inserts orphan rows into rag_vec, and per-project local_only doesn't clobber job.error
  job.error = '';
  add('del-mid', 'Pointer arithmetic in C.');
  await ensureIndexed(['del-mid']);
  run("INSERT INTO providers (id, name, kind, base_url, api_key, location, icon) VALUES ('cloud-e', 'CloudE', 'openai', 'https://api.example.com/v1', 'k', 'cloud', '')");
  setEmbedChoice({ providerId: 'cloud-e', model: 'embed-cloud' });
  run('INSERT INTO projects (id, name, instructions, created_at, updated_at, local_only) VALUES (?, ?, ?, ?, ?, ?)', 'loc-p', 'Secret', '', Date.now(), Date.now(), 1);
  assert.deepEqual(await hybridSearch('pointer', ['del-mid'], 8, { id: 'c1', project_id: 'loc-p' }), searchChunks('pointer', ['del-mid'], 8));
  assert.equal(job.error, '');

  // slow embedding server: delete attachment OR dropIndex before response returns
  let releaseSlow: (() => void) | undefined;
  const slowServer = createServer((_req, res) => {
    new Promise<void>((r) => (releaseSlow = r)).then(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ object: 'embedding', index: 0, embedding: [1, 0, 0] }] }));
    });
  });
  await new Promise<void>((r) => slowServer.listen(0, '127.0.0.1', r));
  try {
    const slowPort = (slowServer.address() as { port: number }).port;
    run("INSERT INTO providers (id, name, kind, base_url, api_key, location, icon) VALUES ('slow-e', 'Slow', 'openai', ?, '', 'local', '')", `http://127.0.0.1:${slowPort}/v1`);
    setEmbedChoice({ providerId: 'slow-e', model: 'slow-1' });
    queueEmbedding(['del-mid']);
    await until(() => typeof releaseSlow === 'function');
    run('DELETE FROM attachments WHERE id = ?', 'del-mid');
    releaseSlow!();
    await until(() => !job.running);
    assert.equal(get<{ n: number }>("SELECT count(*) AS n FROM rag_vec WHERE attachment_id = 'del-mid'")!.n, 0);

    // dropIndex while embedding is in-flight never writes stale vectors back into rag_vec
    releaseSlow = undefined;
    add('stale-mid', 'Original content before edit.');
    await ensureIndexed(['stale-mid']);
    queueEmbedding(['stale-mid']);
    await until(() => typeof releaseSlow === 'function');
    dropIndex('stale-mid');
    releaseSlow!();
    await until(() => !job.running);
    assert.equal(get<{ n: number }>("SELECT count(*) AS n FROM rag_vec WHERE attachment_id = 'stale-mid'")!.n, 0);
  } finally {
    slowServer.closeAllConnections();
    slowServer.close();
  }
  setEmbedChoice(null);
});
