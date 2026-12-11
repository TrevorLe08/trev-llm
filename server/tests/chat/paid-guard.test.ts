import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { ProviderRow } from '../../src/core/db.ts';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, run } = await import('../../src/core/db.ts');
const { HttpError, transient } = await import('../../src/core/http.ts');
const { checkPaidRequest, DEFAULT_PAID_GUARD, grantAllowOnce, guardOf, resetPaidGuardState } = await import('../../src/chat/paid-guard.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  resetPaidGuardState();
  run('DELETE FROM usage_log');
});

const mkProvider = (over: Partial<ProviderRow> = {}): ProviderRow => ({
  id: 'paid-1',
  name: 'OpenAI Paid',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  api_key: 'sk-test',
  location: 'cloud',
  category: 'paid',
  icon: '',
  guard_json: '{}',
  ...over,
});

test('guardOf returns null for local/cloud, defaults for paid, and merges partial JSON safely', () => {
  assert.equal(guardOf(mkProvider({ category: 'local', location: 'local', base_url: 'http://localhost:11434/v1' })), null);
  assert.equal(guardOf(mkProvider({ category: 'cloud', base_url: 'http://localhost:20128/v1' })), null);
  assert.deepEqual(guardOf(mkProvider()), DEFAULT_PAID_GUARD);
  assert.deepEqual(guardOf(mkProvider({ guard_json: '{"dailyTokenLimit":1000,"unrestricted":true}' })), {
    ...DEFAULT_PAID_GUARD,
    dailyTokenLimit: 1000,
    unrestricted: true,
  });
  assert.deepEqual(guardOf(mkProvider({ guard_json: '{bad json' })), DEFAULT_PAID_GUARD);
});

test('manualOnly blocks Auto and implicit background tasks, while allowing explicit chats and manualOnly=false', () => {
  const p = mkProvider();
  assert.throws(
    () => checkPaidRequest(p, { kind: 'chat', isAuto: true, isExplicit: true }),
    (err: unknown) => err instanceof HttpError && err.status === 400 && err.extra?.code === 'PAID_MANUAL_ONLY',
  );
  for (const kind of ['title', 'summary', 'search', 'compact', 'embed', 'decision'] as const) {
    assert.throws(
      () => checkPaidRequest(p, { kind, isExplicit: false }),
      (err: unknown) => err instanceof HttpError && err.status === 400 && err.extra?.code === 'PAID_MANUAL_ONLY',
    );
    assert.deepEqual(checkPaidRequest(p, { kind, isExplicit: true }), {});
  }
  assert.deepEqual(checkPaidRequest(p, { kind: 'chat', isExplicit: true }), {});

  const bgAllowed = mkProvider({ guard_json: JSON.stringify({ manualOnly: false }) });
  assert.deepEqual(checkPaidRequest(bgAllowed, { kind: 'chat', isAuto: true, isExplicit: true }), {});
  assert.deepEqual(checkPaidRequest(bgAllowed, { kind: 'title', isExplicit: false }), {});
});

test('dailyTokenLimit counts billable tokens since local midnight, warns at 80%, blocks at 100%, supports allow-once and unrestricted', () => {
  const now = new Date();
  const p = mkProvider({ guard_json: JSON.stringify({ dailyTokenLimit: 1000 }) });

  // Cached tokens don't count toward uncached billable quota; yesterday's rows don't count toward today.
  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', now.getTime() - 2 * 86_400_000, p.id, 'gpt-5', 'chat', 5000, 0, 5000);
  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', now.getTime(), p.id, 'gpt-5', 'chat', 1500, 1000, 350); // billable: 500 + 350 = 850 (85%)

  const warnRes = checkPaidRequest(p, { kind: 'chat', isExplicit: true, now });
  assert.match(warnRes.warning ?? '', /85%/);

  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', now.getTime(), p.id, 'gpt-5', 'chat', 200, 0, 0); // billable total = 1050 (>= 1000)
  assert.throws(
    () => checkPaidRequest(p, { kind: 'chat', isExplicit: true, now }),
    (err: unknown) => err instanceof HttpError && err.status === 429 && err.extra?.code === 'PAID_DAILY_QUOTA' && !transient(err),
  );

  // grantAllowOnce permits peek + 1 consume, then blocks the following call again.
  grantAllowOnce(p.id);
  assert.deepEqual(checkPaidRequest(p, { kind: 'chat', isExplicit: true, peekBypass: true, now }), {});
  const bypassRes = checkPaidRequest(p, { kind: 'chat', isExplicit: true, consumeBypass: true, now });
  assert.match(bypassRes.warning ?? '', /Allowed once/);
  assert.throws(() => checkPaidRequest(p, { kind: 'chat', isExplicit: true, consumeBypass: true, now }), /Daily token limit reached/);

  // dailyTokenLimit: 0 disables quota; unrestricted: true disables everything.
  const noQuota = mkProvider({ guard_json: JSON.stringify({ dailyTokenLimit: 0 }) });
  assert.deepEqual(checkPaidRequest(noQuota, { kind: 'chat', isExplicit: true, now }), {});

  const unrestricted = mkProvider({ guard_json: JSON.stringify({ unrestricted: true }) });
  assert.deepEqual(checkPaidRequest(unrestricted, { kind: 'title', isAuto: true, isExplicit: false, now }), {});
});

test('burstPerMinute blocks rapid loops and marks error non-transient', () => {
  const now = new Date();
  const p = mkProvider({ guard_json: JSON.stringify({ burstPerMinute: 3 }) });
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(checkPaidRequest(p, { kind: 'chat', conversationId: 'conv-burst', isExplicit: true, recordBurst: true, now }), {});
  }
  assert.throws(
    () => checkPaidRequest(p, { kind: 'chat', conversationId: 'conv-burst', isExplicit: true, recordBurst: true, now }),
    (err: unknown) => err instanceof HttpError && err.status === 429 && err.extra?.code === 'PAID_BURST_GUARD' && !transient(err),
  );
  // Separate conversation still passes cleanly.
  assert.deepEqual(checkPaidRequest(p, { kind: 'chat', conversationId: 'conv-other', isExplicit: true, recordBurst: true, now }), {});

  // Non-conversation calls (e.g. embed/summary/speech without conversationId) are also throttled by kind and pruned after 60s.
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(checkPaidRequest(p, { kind: 'embed', isExplicit: true, recordBurst: true, now }), {});
  }
  assert.throws(
    () => checkPaidRequest(p, { kind: 'embed', isExplicit: true, recordBurst: true, now }),
    (err: unknown) => err instanceof HttpError && err.status === 429 && err.extra?.code === 'PAID_BURST_GUARD',
  );
  const later = new Date(now.getTime() + 61_000);
  assert.deepEqual(checkPaidRequest(p, { kind: 'embed', isExplicit: true, recordBurst: true, now: later }), {});
});

test('largePromptThreshold blocks unconfirmed oversized prompts and allows explicit confirmation', () => {
  const p = mkProvider({ guard_json: JSON.stringify({ largePromptThreshold: 5000 }) });
  assert.deepEqual(checkPaidRequest(p, { kind: 'chat', isExplicit: true, estimatedTokens: 4000 }), {});
  assert.throws(
    () => checkPaidRequest(p, { kind: 'chat', isExplicit: true, estimatedTokens: 5001 }),
    (err: unknown) => err instanceof HttpError && err.status === 400 && err.extra?.code === 'PAID_LARGE_PROMPT' && !transient(err),
  );
  assert.deepEqual(checkPaidRequest(p, { kind: 'chat', isExplicit: true, estimatedTokens: 5001, confirmLargePrompt: true }), {});
});

test('bypassScope shares a single allow-once across multi-step calls in one logical job', () => {
  const now = new Date();
  const p = mkProvider({ guard_json: JSON.stringify({ manualOnly: false, dailyTokenLimit: 100 }) });
  run('INSERT INTO usage_log (at, kind, provider_id, model, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', now.getTime(), 'chat', p.id, 'm', 100, 0, 0);

  grantAllowOnce(p.id);
  // First step consumes allow-once and binds it to bypassScope='job-1'
  const first = checkPaidRequest(p, { kind: 'search', isExplicit: false, consumeBypass: true, bypassScope: 'job-1', now });
  assert.match(first.warning ?? '', /Allowed once past daily quota/);
  // Subsequent steps in the same job pass without re-consuming
  assert.deepEqual(checkPaidRequest(p, { kind: 'chat', isExplicit: true, consumeBypass: true, bypassScope: 'job-1', now }), {});
  assert.deepEqual(checkPaidRequest(p, { kind: 'studio', isExplicit: true, peekBypass: true, bypassScope: 'job-1', now }), {});

  // A different logical job or un-scoped call is still blocked by daily quota
  assert.throws(
    () => checkPaidRequest(p, { kind: 'chat', isExplicit: true, consumeBypass: true, bypassScope: 'job-2', now }),
    (err: unknown) => err instanceof HttpError && err.status === 429 && err.extra?.code === 'PAID_DAILY_QUOTA',
  );
  assert.throws(
    () => checkPaidRequest(p, { kind: 'chat', isExplicit: true, consumeBypass: true, now }),
    (err: unknown) => err instanceof HttpError && err.status === 429 && err.extra?.code === 'PAID_DAILY_QUOTA',
  );
});

test('a daily limit raised while a run goes on is used at its next request, not the one the run loaded', () => {
  const now = new Date();
  const p = mkProvider({ id: 'paid-raise', guard_json: JSON.stringify({ dailyTokenLimit: 1000 }) });
  run('INSERT INTO providers (id, name, kind, base_url, api_key, location, category, guard_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', p.id, p.name, p.kind, p.base_url, '', p.location, 'paid', p.guard_json ?? '{}');
  run('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, ?, ?, ?, ?, ?, ?)', now.getTime(), p.id, 'gpt-5', 'chat', 1200, 0, 0);
  assert.throws(() => checkPaidRequest(p, { kind: 'chat', isExplicit: true, now }), /Daily token limit reached/);
  run('UPDATE providers SET guard_json = ? WHERE id = ?', JSON.stringify({ dailyTokenLimit: 2000 }), p.id);
  assert.doesNotThrow(() => checkPaidRequest(p, { kind: 'chat', isExplicit: true, now })); // `p` still holds the old 1000
  run('DELETE FROM providers WHERE id = ?', p.id);
});
