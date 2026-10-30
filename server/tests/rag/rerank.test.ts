import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, run } = await import('../../src/core/db.ts');
const { rerankHits, setRerankChoice, status, toUnit } = await import('../../src/rag/rerank.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const hit = (id: number, text: string, score: number) => ({ id, attachment_id: 'a', start: 0, page: null, heading: '', text, score });

test('scores become 0..1: probabilities stay, logits go through a sigmoid', () => {
  assert.deepEqual(toUnit([0.9, 0.1]), [0.9, 0.1]);
  const s = toUnit([3, -2]);
  assert.ok(s[0] > 0.9 && s[1] < 0.2);
});

test('the reranker reorders the best passages; without one, or when it fails, they stay as they were', async () => {
  run("INSERT INTO providers (id, name, kind, base_url, api_key, location, icon) VALUES ('r', 'Rerank', 'openai', 'http://127.0.0.1:9/v1', 'k', 'local', '')");
  const hits = [hit(1, 'loops', 0.5), hit(2, 'pointers', 0.4), hit(3, 'arrays', 0.3)];
  assert.equal(await rerankHits('what is a pointer', hits), hits); // none picked

  setRerankChoice({ providerId: 'r', model: 'bge-reranker' });
  const sent: { url: string; body: { query: string; documents: string[] } }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return Response.json({ results: [{ index: 1, relevance_score: 4 }, { index: 0, relevance_score: -1 }, { index: 2, relevance_score: -3 }] });
  }) as typeof fetch;
  try {
    const out = await rerankHits('what is a pointer', hits);
    assert.equal(sent[0].url, 'http://127.0.0.1:9/v1/rerank');
    assert.deepEqual(sent[0].body.documents, ['loops', 'pointers', 'arrays']);
    assert.deepEqual(out.map((p) => p.id), [2, 1, 3]);
    assert.ok(out[0].score > 0.9 && out[2].score < 0.1);

    globalThis.fetch = (async () => new Response('no', { status: 500 })) as typeof fetch;
    assert.equal(await rerankHits('q', hits), hits);
    assert.match(status.error, /500|Reranker/);
  } finally {
    globalThis.fetch = real;
    setRerankChoice(null);
  }
});
