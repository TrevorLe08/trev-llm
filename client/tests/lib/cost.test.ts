import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fmtUsd, replyCost, studioItemCost } from '../../src/lib/cost.ts';

const prices = [{ providerId: 'c', model: 'claude-haiku-5-5', input: 0.1, cached: 0.01, output: 0.5 }];

test('a reply costs its billed input (cached part at the cache price) and output at the model price', () => {
  const stats = { billed: { prompt: 20_000, cached: 15_000, provider: 'c' }, completionTokens: 1_000 };
  // 5k × 0.10 + 15k × 0.01 + 1k × 0.50, per million
  assert.equal(replyCost(stats, 'claude-haiku-5-5', prices)?.toFixed(6), (0.0005 + 0.00015 + 0.0005).toFixed(6));
  assert.equal(replyCost({ ...stats, billed: { ...stats.billed, cached: 0 } }, 'claude-haiku-5-5', [{ ...prices[0], cached: null }])?.toFixed(6), '0.002500');
  assert.equal(replyCost(stats, 'other', prices), undefined); // no price
  assert.equal(replyCost({ completionTokens: 5 }, 'claude-haiku-5-5', prices), undefined); // no counts
  // the server's sum, each request at its own model's price (a subagent's tokens are not the run model's)
  assert.equal(replyCost({ ...stats, usd: 0.42 }, 'claude-haiku-5-5', prices), 0.42);
});

test('USD amounts keep the digits that matter', () => {
  assert.deepEqual([fmtUsd(0), fmtUsd(0.00116), fmtUsd(0.0345), fmtUsd(1.23456), fmtUsd(12.345)], ['$0', '$0.0012', '$0.035', '$1.235', '$12.35']);
});

test('studioItemCost uses exact input/cached/output counts when available, falls back to 75/25 estimate, and skips unpriced models', () => {
  const exact = studioItemCost(
    { provider_id: 'c', model: 'claude-haiku-5-5', tokens: 21_000, input_tokens: 20_000, cached_tokens: 15_000, output_tokens: 1_000 },
    prices,
  );
  assert.equal(exact?.estimated, false);
  assert.equal(exact?.usd.toFixed(6), (0.0005 + 0.00015 + 0.0005).toFixed(6));

  const legacy = studioItemCost({ provider_id: 'c', model: 'claude-haiku-5-5', tokens: 40_000 }, prices);
  assert.equal(legacy?.estimated, true);
  // 30k input * 0.10 + 10k output * 0.50 per million = 0.003 + 0.005 = 0.008
  assert.equal(legacy?.usd.toFixed(6), '0.008000');

  assert.equal(studioItemCost({ provider_id: 'c', model: 'unknown', tokens: 1000 }, prices), undefined);
  assert.equal(studioItemCost({ model: 'claude-haiku-5-5', tokens: 1000 }, prices), undefined);
  assert.equal(studioItemCost({ provider_id: 'c', model: 'claude-haiku-5-5', tokens: null }, prices), undefined);
});
