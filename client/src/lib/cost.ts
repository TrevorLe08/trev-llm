import type { ModelPrice, Stats } from '@/types.ts';

// What a reply cost in USD, from the tokens the provider counted over all its rounds and the price typed in for its
// model; undefined when the price or the counts are unknown. Cached input is charged at its own price, else the input one.
export function replyCost(stats: Stats | null | undefined, model: string | null, prices: ModelPrice[]): number | undefined {
  const b = stats?.billed;
  const p = b && prices.find((x) => x.providerId === b.provider && x.model === model);
  return b && p ? tokenCost({ input: b.prompt, cached: b.cached, output: stats.completionTokens ?? 0 }, p) : undefined;
}

// Tokens at a price (USD per million); `input` includes the cached part.
export function tokenCost(t: { input: number; cached: number; output: number }, p: Pick<ModelPrice, 'input' | 'cached' | 'output'>) {
  const cached = Math.min(t.cached, t.input);
  return ((t.input - cached) * p.input + cached * (p.cached ?? p.input) + t.output * p.output) / 1e6;
}

// $0.0012 under a cent, $0.34 above; enough digits to tell small sums apart.
export const fmtUsd = (usd: number) => (usd === 0 ? '$0' : usd < 0.01 ? `$${usd.toPrecision(2)}` : `$${usd.toFixed(usd < 10 ? 3 : 2)}`);
