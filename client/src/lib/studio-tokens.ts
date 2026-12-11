import type { ModelPrice, StudioMedia, StudioOutput } from '@/types.ts';
import { studioItemCost, tokenCost } from '@/lib/cost.ts';

// What Studio spent, by the chat it was made in (null: not in a chat). Only outputs with tokens count; a deleted
// output takes its tokens with it.
export type StudioSpend = { tokens: number; items: number; cost?: number; estimated?: boolean };

export type StudioOutputForSpend = Pick<StudioOutput, 'tokens' | 'conversation_id'> &
  Partial<Pick<StudioOutput, 'provider_id' | 'model' | 'input_tokens' | 'cached_tokens' | 'output_tokens' | 'media'>>;

// What an item's pictures and voices cost, priced like the Usage page; undefined: no price known for any of them
function mediaCost(media: StudioMedia[], prices: ModelPrice[]) {
  let usd: number | undefined;
  for (const m of media) {
    const p = prices.find((x) => x.providerId === m.provider_id && x.model === m.model);
    const priced = p ? tokenCost(m, p) + (m.picture * (p.picture ?? 0)) / 1e6 + m.requests * (p.perCall ?? 0) : 0;
    if (p || m.usd) usd = (usd ?? 0) + priced + (m.usd ?? 0);
  }
  return usd;
}

export function studioSpend(outputs: StudioOutputForSpend[], chatId: string | null, prices?: ModelPrice[]): StudioSpend {
  const mine = outputs.filter((o) => o.tokens && o.conversation_id === chatId);
  const tokens = mine.reduce((n, o) => n + (o.tokens ?? 0), 0);
  if (!prices?.length) return { tokens, items: mine.length };
  let usd = 0;
  let hasPriced = false;
  let estimated = false;
  for (const o of mine) {
    const m = o.media?.length ? mediaCost(o.media, prices) : undefined;
    if (m !== undefined) ((usd += m), (hasPriced = true));
    if (!o.model) continue;
    const c = studioItemCost({ provider_id: o.provider_id, model: o.model, tokens: o.tokens, input_tokens: o.input_tokens, cached_tokens: o.cached_tokens, output_tokens: o.output_tokens }, prices);
    if (!c) continue;
    usd += c.usd;
    hasPriced = true;
    if (c.estimated) estimated = true;
  }
  return hasPriced ? { tokens, items: mine.length, cost: usd, ...(estimated && { estimated: true }) } : { tokens, items: mine.length };
}

// Every chat that has some, in the order they first appear (the newest output first), and the total.
export function studioByChat(outputs: StudioOutputForSpend[], prices?: ModelPrice[]) {
  const ids = [...new Set(outputs.filter((o) => o.tokens).map((o) => o.conversation_id))];
  return {
    chats: ids.map((id) => ({ id, ...studioSpend(outputs, id, prices) })),
    total: studioSpend(outputs.map((o) => ({ ...o, conversation_id: null })), null, prices),
  };
}
