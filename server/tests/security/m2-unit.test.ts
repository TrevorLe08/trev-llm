import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-m2-unit-'));
process.env.DATA_DIR = dataDir;
process.env.SUMMARY_RETRY_MS = '5000';

const { db, get, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { checkPaidRequest, grantAllowOnce, resetPaidGuardState } = await import('../../src/chat/paid-guard.ts');
const { ask, NEED_ASK, NEEDS, setDecisionChoice } = await import('../../src/models/decision.ts');
const { rerank, rerankHits, setRerankChoice } = await import('../../src/rag/rerank.ts');
const { resolveRequestedSubModel } = await import('../../src/agent/models.ts');
const { streamRound } = await import('../../src/chat/stream.ts');
const { ensureIndexed } = await import('../../src/rag/chunks.ts');
const { job: embedJob, queueEmbedding, setEmbedChoice } = await import('../../src/rag/embed.ts');
const { notebookSources } = await import('../../src/chat/notebooks.ts');
const { queueSummaries, summaryStates } = await import('../../src/chat/summaries.ts');
const { loadHeygenVoices } = await import('../../src/chat/speech.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  resetPaidGuardState();
  setLocalOnlyMode(false);
  setDecisionChoice(null);
  setRerankChoice(null);
  setEmbedChoice(null);
  run('DELETE FROM usage_log');
  run('DELETE FROM providers WHERE id LIKE ?', 'm2-%');
  run('DELETE FROM summary_jobs');
  run('DELETE FROM source_summaries');
  run('DELETE FROM notebook_sources');
  run('DELETE FROM conversations');
  run('DELETE FROM projects');
  run('DELETE FROM attachments');
  run('DELETE FROM notebooks');
});

function insertPaidProvider(id = 'm2-paid', guard: Record<string, unknown> = {}) {
  run(
    'INSERT INTO providers (id, name, kind, base_url, api_key, location, category, icon, guard_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    `Paid-${id}`,
    'openai',
    'https://api.openai.com/v1',
    'sk-test',
    'cloud',
    'paid',
    '',
    JSON.stringify(guard),
  );
  return get<import('../../src/core/db.ts').ProviderRow>('SELECT * FROM providers WHERE id = ?', id)!;
}

test('M2.1: decision.ask() enforces manualOnly (implicit blocked, explicit allowed) and daily quota', async (t) => {
  insertPaidProvider('m2-dec', { manualOnly: true, dailyTokenLimit: 100 });
  const fetchSpy = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ answers: { q: { type: 'choice', choice: 'code' } }, usage: { input_tokens: 10, output_tokens: 2 } }),
  );
  const c = { providerId: 'm2-dec', model: 'jev-1' };

  await assert.rejects(
    ask(c, 'hello', { q: { type: 'choice', instructions: NEED_ASK, criteria: NEEDS } }, { kind: 'decision', explicit: false }, AbortSignal.timeout(1000)),
    (e: unknown) => e instanceof HttpError && e.status === 400 && e.extra?.code === 'PAID_MANUAL_ONLY',
  );
  assert.equal(fetchSpy.mock.callCount(), 0);

  const ans = await ask(c, 'fix python', { q: { type: 'choice', instructions: NEED_ASK, criteria: NEEDS } }, { kind: 'decision', explicit: true }, AbortSignal.timeout(1000));
  assert.equal(ans.q, 'code');
  assert.equal(fetchSpy.mock.callCount(), 1);

  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', Date.now(), 'm2-dec', 'jev-1', 'decision', 150, 0, 0);
  await assert.rejects(
    ask(c, 'fix python', { q: { type: 'choice', instructions: NEED_ASK, criteria: NEEDS } }, { kind: 'decision', explicit: true }, AbortSignal.timeout(1000)),
    (e: unknown) => e instanceof HttpError && e.status === 429 && e.extra?.code === 'PAID_DAILY_QUOTA',
  );
});

test('M2.1 & M2.5: rerank() & rerankHits() enforce manualOnly, quota, usage logging, and local-only Trev privacy', async (t) => {
  insertPaidProvider('m2-rr', { manualOnly: true, dailyTokenLimit: 500 });
  run("INSERT INTO providers (id, name, kind, base_url, api_key, location, category, icon, guard_json) VALUES ('m2-rr-cloud', 'CloudRR', 'openai', 'https://api.example.com/v1', 'k', 'cloud', 'cloud', '', '{}')");
  const fetchSpy = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      results: [{ index: 1, relevance_score: 0.9 }, { index: 0, relevance_score: 0.1 }],
      usage: { prompt_tokens: 42 },
    }),
  );

  const hits = [
    { id: 1, attachment_id: 'a', start: 0, page: null, heading: '', text: 'first', score: 0.5 },
    { id: 2, attachment_id: 'a', start: 0, page: null, heading: '', text: 'second', score: 0.4 },
  ];
  setRerankChoice({ providerId: 'm2-rr', model: 'rerank-v1' });

  // Implicit rerankHits under manualOnly must NOT call upstream fetch
  const fallback = await rerankHits('q', hits);
  assert.equal(fallback, hits);
  assert.equal(fetchSpy.mock.callCount(), 0);

  // Explicit rerank() succeeds and logs usage
  const scores = await rerank({ providerId: 'm2-rr', model: 'rerank-v1' }, 'q', ['first', 'second'], AbortSignal.timeout(1000), { explicit: true });
  assert.deepEqual(scores, [0.1, 0.9]);
  assert.equal(fetchSpy.mock.callCount(), 1);
  assert.equal(get<{ n: number }>("SELECT input AS n FROM usage_log WHERE provider_id = 'm2-rr' AND kind = 'search'")?.n, 42);

  // Local-only Trev blocks cloud sub-provider/provider in rerank
  run("INSERT INTO projects (id, name, instructions, local_only, created_at, updated_at) VALUES ('m2-proj', 'Secret', '', 1, 1, 1)");
  await assert.rejects(
    rerank({ providerId: 'm2-rr-cloud', model: 'rerank-v1' }, 'q', ['a', 'b'], AbortSignal.timeout(1000), {
      explicit: true,
      conv: { id: 'c1', project_id: 'm2-proj' },
    }),
    /local only/i,
  );
});

test('M2.1: resolveRequestedSubModel blocks switching models on Paid manualOnly provider while allowing active or subTarget model', async () => {
  const paid = insertPaidProvider('m2-sub', { manualOnly: true });
  const infos = [
    { id: 'gpt-5', loaded: [] },
    { id: 'gpt-5-mini', loaded: [] },
  ];

  // Switching to another model on manualOnly Paid provider is blocked
  const switched = await resolveRequestedSubModel('gpt-5-mini', paid, infos, undefined, { currentModel: 'gpt-5', subTarget: null });
  assert.ok('error' in switched && /Manual pick only/.test(switched.error));

  // Same active model is allowed
  const same = await resolveRequestedSubModel('gpt-5', paid, infos, undefined, { currentModel: 'gpt-5', subTarget: null });
  assert.ok('model' in same && same.model === 'gpt-5');

  // Explicitly configured subTarget model is allowed
  const withTarget = await resolveRequestedSubModel('gpt-5-mini', paid, infos, undefined, {
    currentModel: 'gpt-5',
    subTarget: { provider: paid, model: 'gpt-5-mini' },
  });
  assert.ok('model' in withTarget && withTarget.model === 'gpt-5-mini');
});

test('M2.3: streamRound checks Paid guard once before effort-downgrade retry (no double burst or lost bypass)', async (t) => {
  const paid = insertPaidProvider('m2-sr', { manualOnly: true, dailyTokenLimit: 100, burstPerMinute: 1 });
  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', Date.now(), paid.id, 'm', 'chat', 150, 0, 0);
  grantAllowOnce(paid.id);

  let attempt = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    attempt++;
    if (attempt === 1) {
      return new Response(JSON.stringify({ error: { message: "Unsupported value: 'reasoning_effort' does not support 'xhigh'" } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const sse =
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta: { role: 'assistant', content: 'hi' } }] })}\n\n` +
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n` +
      'data: [DONE]\n\n';
    return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  });

  let out = '';
  await streamRound(
    paid,
    { model: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true, reasoning_effort: 'xhigh' } as never,
    new AbortController().signal,
    () => {},
    (c) => (out += c),
    { kind: 'chat', conversationId: 'm2-conv-sr', explicit: true },
  );
  assert.equal(out, 'hi');
  assert.equal(attempt, 2);

  // Second distinct streamRound in the same conversation hits burstPerMinute=1 (proving first round counted as 1 burst, not 2).
  grantAllowOnce(paid.id);
  await assert.rejects(
    streamRound(
      paid,
      { model: 'm', messages: [{ role: 'user', content: 'hi again' }], stream: true } as never,
      new AbortController().signal,
      () => {},
      () => {},
      { kind: 'chat', conversationId: 'm2-conv-sr', explicit: true },
    ),
    (e: unknown) => e instanceof HttpError && e.status === 429 && e.extra?.code === 'PAID_BURST_GUARD',
  );
});

test('M2.3: embedPatiently and summaries stop immediately without retry sleep on non-transient PAID_DAILY_QUOTA', async (t) => {
  const paid = insertPaidProvider('m2-fastfail', { manualOnly: true, dailyTokenLimit: 100 });
  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', Date.now(), paid.id, 'text-embedding-3-small', 'chat', 200, 0, 0);
  const fetchSpy = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('upstream should never be called');
  });

  // 1) embedPatiently via queueEmbedding
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'm2-att-1', 'a.txt', 'text/plain', 20, 'hello world passage', Date.now());
  await ensureIndexed(['m2-att-1']);
  setEmbedChoice({ providerId: paid.id, model: 'text-embedding-3-small' });
  const t0 = Date.now();
  queueEmbedding(['m2-att-1'], true);
  while (embedJob.running) await new Promise((r) => setTimeout(r, 10));
  assert.ok(Date.now() - t0 < 1000, 'embedPatiently must fail fast on PAID_DAILY_QUOTA');
  assert.match(embedJob.error, /Daily token limit reached/);
  assert.equal(fetchSpy.mock.callCount(), 0);

  // 2) summaries.ts with SUMMARY_RETRY_MS=5000 must fail immediately on PAID_DAILY_QUOTA instead of waiting 15s+
  run('INSERT INTO notebooks VALUES (?, ?, ?, ?, ?)', 'm2-nb-1', 'NB', '📚', 1, 1);
  const longText = 'word '.repeat(12_000);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'm2-att-2', 'big.txt', 'text/plain', longText.length, longText, Date.now());
  run('INSERT INTO notebook_sources (notebook_id, attachment_id, added_at, selected, note) VALUES (?, ?, ?, 1, 0)', 'm2-nb-1', 'm2-att-2', Date.now());
  const t1 = Date.now();
  await queueSummaries(notebookSources('m2-nb-1'), paid, 'gpt-5');
  for (let i = 0; i < 100; i++) {
    const st = summaryStates('m2-nb-1', [{ id: 'm2-att-2', text: longText }]).get('m2-att-2');
    if (st && st.status !== 'queued' && st.status !== 'running') {
      assert.equal(st.status, 'error');
      assert.match(st.error ?? '', /Daily token limit reached/);
      break;
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(Date.now() - t1 < 1000, 'summarise must fail fast on PAID_DAILY_QUOTA without sleeping SUMMARY_RETRY_MS');
  assert.equal(fetchSpy.mock.callCount(), 0);
});

test('M2.5: loadHeygenVoices refuses outbound call when local-only mode is on', async (t) => {
  const fetchSpy = t.mock.method(globalThis, 'fetch', async () => Response.json({ voices: [] }));
  const heygen = {
    id: 'custom',
    name: 'HeyGen',
    kind: 'openai' as const,
    base_url: 'https://api.heygen.com',
    api_key: 'k',
    location: 'cloud' as const,
    icon: '',
  };
  setLocalOnlyMode(true);
  await assert.rejects(loadHeygenVoices(heygen), /Local only mode is on/);
  assert.equal(fetchSpy.mock.callCount(), 0);
});
