import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cacheHitRate, cacheWarmth, fmtPct, fmtUsd, replyCacheSaved, replyCost, studioItemCost } from '../../src/lib/cost.ts';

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

test('cacheHitRate and fmtPct handle zero, normal, and clamped ratios', () => {
  assert.equal(cacheHitRate(0, 100), undefined);
  assert.equal(cacheHitRate(1000, 0), 0);
  assert.equal(cacheHitRate(1000, 842), 0.842);
  assert.equal(cacheHitRate(1000, 1200), 1);
  assert.equal(fmtPct(0.846), '85%');
  assert.deepEqual([0.994, 7467776 / 7502659, 0.99999, 1].map(fmtPct), ['99%', '99.5%', '99.9%', '100%']); // all of it, or nearly
});

test('replyCacheSaved prefers server savedUsd and falls back to model prices when cached < input', () => {
  assert.equal(replyCacheSaved({ savedUsd: 0.123 }, 'claude-haiku-5-5', prices), 0.123);
  const stats = { billed: { prompt: 20_000, cached: 15_000, provider: 'c' } };
  // 15k × (0.10 - 0.01) / 1e6 = 0.00135
  assert.equal(replyCacheSaved(stats, 'claude-haiku-5-5', prices)?.toFixed(6), '0.001350');
  assert.equal(replyCacheSaved({ billed: { prompt: 20_000, cached: 0, provider: 'c' } }, 'claude-haiku-5-5', prices), undefined);
  assert.equal(replyCacheSaved(stats, 'claude-haiku-5-5', [{ ...prices[0], cached: null }]), undefined);
  assert.equal(replyCacheSaved(stats, 'claude-haiku-5-5', [{ ...prices[0], cached: 0.1 }]), undefined);
});

test('cacheWarmth separates exact Anthropic TTL countdown from implicit gateway estimates', () => {
  const now = 1_000_000;
  assert.equal(cacheWarmth({ providerKind: 'llamacpp', lastAt: now, hasCached: true, now }), null);
  assert.equal(cacheWarmth({ providerKind: 'anthropic', lastAt: undefined, hasCached: false, now }), null);

  // Anthropic exact 5-minute TTL
  assert.deepEqual(cacheWarmth({ providerKind: 'anthropic', lastAt: now, hasCached: false, now }), {
    mode: 'exact',
    state: 'warm',
    label: 'Cache 5:00',
    title: 'Anthropic ephemeral prompt cache (5-minute TTL, refreshed on each hit).',
    remainingMs: 300_000,
  });
  assert.equal(cacheWarmth({ providerKind: 'anthropic', lastAt: now - 210_000, hasCached: true, now })?.label, 'Cache 1:30');
  const anthropicCooling = cacheWarmth({ providerKind: 'anthropic', lastAt: now - 260_000, hasCached: true, now });
  assert.equal(anthropicCooling?.state, 'cooling');
  assert.equal(anthropicCooling?.label, 'Cache 0:40');
  const anthropicCold = cacheWarmth({ providerKind: 'anthropic', lastAt: now - 301_000, hasCached: true, now });
  assert.equal(anthropicCold?.state, 'cold');
  assert.equal(anthropicCold?.label, 'Cache cold');

  // Gemini / OpenAI gateways (implicit cache: hidden if nothing cached, estimated labels otherwise)
  assert.equal(cacheWarmth({ providerKind: 'openai', lastAt: now - 30_000, hasCached: false, now }), null);
  assert.equal(cacheWarmth({ providerKind: 'gemini', lastAt: now - 30_000, hasCached: true, now })?.label, 'Warm · <1m ago');
  const implicitWarm = cacheWarmth({ providerKind: 'openai', lastAt: now - 150_000, hasCached: true, now });
  assert.equal(implicitWarm?.mode, 'estimated');
  assert.equal(implicitWarm?.state, 'warm');
  assert.equal(implicitWarm?.label, 'Warm · 2m ago');
  const implicitCooling = cacheWarmth({ providerKind: 'openai', lastAt: now - 255_000, hasCached: true, now });
  assert.equal(implicitCooling?.state, 'cooling');
  assert.equal(implicitCooling?.label, 'Cooling · 4m ago');
  const implicitCold = cacheWarmth({ providerKind: 'gemini', lastAt: now - 310_000, hasCached: true, now });
  assert.equal(implicitCold?.state, 'cold');
  assert.equal(implicitCold?.label, 'Likely cold');
});
