import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fmtUsd, replyCost } from '../../src/lib/cost.ts';

const prices = [{ providerId: 'c', model: 'claude-haiku-5-5', input: 0.1, cached: 0.01, output: 0.5 }];

test('a reply costs its billed input (cached part at the cache price) and output at the model price', () => {
  const stats = { billed: { prompt: 20_000, cached: 15_000, provider: 'c' }, completionTokens: 1_000 };
  // 5k × 0.10 + 15k × 0.01 + 1k × 0.50, per million
  assert.equal(replyCost(stats, 'claude-haiku-5-5', prices)?.toFixed(6), (0.0005 + 0.00015 + 0.0005).toFixed(6));
  assert.equal(replyCost({ ...stats, billed: { ...stats.billed, cached: 0 } }, 'claude-haiku-5-5', [{ ...prices[0], cached: null }])?.toFixed(6), '0.002500');
  assert.equal(replyCost(stats, 'other', prices), undefined); // no price
  assert.equal(replyCost({ completionTokens: 5 }, 'claude-haiku-5-5', prices), undefined); // no counts
});

test('USD amounts keep the digits that matter', () => {
  assert.deepEqual([fmtUsd(0), fmtUsd(0.00116), fmtUsd(0.0345), fmtUsd(1.23456), fmtUsd(12.345)], ['$0', '$0.0012', '$0.035', '$1.235', '$12.35']);
});
