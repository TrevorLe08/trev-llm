import type { ModelPrice, Stats, StudioOutput } from '@/types.ts';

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
