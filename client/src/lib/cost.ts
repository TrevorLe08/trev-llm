import type { ModelPrice, Provider, Stats, StudioOutput } from '@/types.ts';

// What a reply cost in USD, from the tokens the provider counted over all its rounds and the price typed in for its
// model; undefined when the price or the counts are unknown. Cached input is charged at its own price, else the input one.
export function replyCost(stats: Stats | null | undefined, model: string | null, prices: ModelPrice[]): number | undefined {
  // the server's, each request at its own model's price: the billed tokens below also hold the subagents' and planning's
  if (stats?.usd) return stats.usd;
  const b = stats?.billed;
  const p = b && prices.find((x) => x.providerId === b.provider && x.model === model);
  return b && p ? tokenCost({ input: b.prompt, cached: b.cached, output: stats.completionTokens ?? 0 }, p) : undefined;
}

/**
 * Computes a Studio output's USD cost from exact input/cached/output counts, or falls back to a 75/25 estimate
 * for older outputs that only recorded total `tokens`. Returns undefined when model pricing or token counts are absent.
 */
export function studioItemCost(
  o: Pick<StudioOutput, 'provider_id' | 'model' | 'tokens' | 'input_tokens' | 'cached_tokens' | 'output_tokens'>,
  prices: ModelPrice[],
): { usd: number; estimated: boolean } | undefined {
  if (!o.provider_id) return undefined;
  const p = prices.find((x) => x.providerId === o.provider_id && x.model === o.model);
  if (!p) return undefined;
  const input = o.input_tokens ?? 0;
  const output = o.output_tokens ?? 0;
  if (input + output > 0) {
    return { usd: tokenCost({ input, cached: o.cached_tokens ?? 0, output }, p), estimated: false };
  }
  if ((o.tokens ?? 0) > 0) {
    const total = o.tokens!;
    const estIn = Math.round(total * 0.75);
    return { usd: tokenCost({ input: estIn, cached: 0, output: total - estIn }, p), estimated: true };
  }
  return undefined;
}

// Tokens at a price (USD per million); `input` includes the cached part.
export function tokenCost(t: { input: number; cached: number; output: number }, p: Pick<ModelPrice, 'input' | 'cached' | 'output'>) {
  const cached = Math.min(t.cached, t.input);
  return ((t.input - cached) * p.input + cached * (p.cached ?? p.input) + t.output * p.output) / 1e6;
}

// $0.0012 under a cent, $0.34 above; enough digits to tell small sums apart.
export const fmtUsd = (usd: number) => (usd === 0 ? '$0' : usd < 0.01 ? `$${usd.toPrecision(2)}` : `$${usd.toFixed(usd < 10 ? 3 : 2)}`);

export const ANTHROPIC_CACHE_TTL_MS = 5 * 60_000;
export const IMPLICIT_WARM_MS = 4 * 60_000;
export const IMPLICIT_COLD_MS = 5 * 60_000;

export function cacheHitRate(prompt: number, cached: number): number | undefined {
  if (prompt <= 0) return undefined;
  return Math.min(1, Math.max(0, cached / prompt));
}

// 100% only when it is all: 99.54% shows as 99.5%
export const fmtPct = (ratio: number) => `${ratio >= 0.995 && ratio < 1 ? Math.floor(ratio * 1000) / 10 : Math.round(ratio * 100)}%`;

// USD saved by cached input tokens; prefers server-computed sum (which accounts for subagents/planning models).
export function replyCacheSaved(stats: Stats | null | undefined, model: string | null, prices: ModelPrice[]): number | undefined {
  if (stats?.savedUsd !== undefined && stats.savedUsd > 0) return stats.savedUsd;
  const b = stats?.billed;
  const p = b && prices.find((x) => x.providerId === b.provider && x.model === model);
  if (!b || b.cached <= 0 || !p || p.cached == null || p.cached >= p.input) return undefined;
  return (Math.min(b.cached, b.prompt) * (p.input - p.cached)) / 1e6;
}

export interface CacheWarmth {
  mode: 'exact' | 'estimated';
  state: 'warm' | 'cooling' | 'cold';
  label: string;
  title: string;
  remainingMs?: number;
}

export function cacheWarmth({
  providerKind,
  lastAt,
  hasCached,
  now,
}: {
  providerKind?: Provider['kind'];
  lastAt?: number;
  hasCached: boolean;
  now: number;
}): CacheWarmth | null {
  if (!providerKind || providerKind === 'llamacpp' || !lastAt) return null;
  const elapsed = Math.max(0, now - lastAt);
  if (providerKind === 'anthropic') {
    const remainingMs = Math.max(0, ANTHROPIC_CACHE_TTL_MS - elapsed);
    if (remainingMs === 0) {
      return {
        mode: 'exact',
        state: 'cold',
        label: 'Cache cold',
        title: 'Anthropic 5-minute ephemeral cache expired; the next request will rebuild the prefix cache.',
        remainingMs: 0,
      };
    }
    const totalSec = Math.ceil(remainingMs / 1000);
    const m = Math.floor(totalSec / 60);
    const s = String(totalSec % 60).padStart(2, '0');
    return {
      mode: 'exact',
      state: remainingMs <= 60_000 ? 'cooling' : 'warm',
      label: `Cache ${m}:${s}`,
      title: 'Anthropic ephemeral prompt cache (5-minute TTL, refreshed on each hit).',
      remainingMs,
    };
  }
  if (!hasCached) return null;
  if (elapsed < IMPLICIT_WARM_MS) {
    const mins = Math.floor(elapsed / 60_000);
    return {
      mode: 'estimated',
      state: 'warm',
      label: mins < 1 ? 'Warm · <1m ago' : `Warm · ${mins}m ago`,
      title: 'Estimated implicit cache warmth (~3–5 min, provider/gateway managed; actual eviction is not reported by the API).',
    };
  }
  if (elapsed <= IMPLICIT_COLD_MS) {
    const mins = Math.floor(elapsed / 60_000);
    return {
      mode: 'estimated',
      state: 'cooling',
      label: `Cooling · ${mins}m ago`,
      title: 'Estimated implicit cache may expire soon (~3–5 min, provider/gateway managed).',
    };
  }
  return {
    mode: 'estimated',
    state: 'cold',
    label: 'Likely cold',
    title: 'Estimated implicit cache has likely expired (>5 min since last request; provider/gateway managed).',
  };
}
