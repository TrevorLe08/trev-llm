import type { ProviderRow } from '../core/db.ts';
import type { NeedLabel } from './decision.ts';
import type { ModelInfo } from './providers.ts';

// "auto" as the model: the server picks a real model of the conversation's provider for each reply.
export const AUTO = 'auto';
export const MAX_AUTO_TRIES = 3;

export interface Need {
  images: boolean; // history has images -> vision model only
  promptTokens: number; // estimated prompt size
  maxTokens: number; // room the answer needs
  code: boolean;
  reasoning: boolean;
  quick: boolean; // short, simple question
}

const CODE = /```|\b(code|coding|function|regex|sql|python|javascript|typescript|java|c\+\+|bug|debug|compile|lập trình|viết hàm|sửa code)\b/i;
const HARD = /chứng minh|giải (bài|phương trình|hệ)|tính toán|suy luận|step by step|\bprove\b|phân tích sâu/i;

// `label`: what the decision model (models/decision.ts) said the message needs; without one, the regexes above guess.
export function needOf(lastUser: string, opts: { images: boolean; promptTokens: number; maxTokens?: number; reasoningEffort?: string; label?: NeedLabel | null }): Need {
  const l = opts.label;
  const code = l ? l === 'code' : CODE.test(lastUser);
  const reasoning = opts.reasoningEffort === 'high' || (l ? l === 'reasoning' : HARD.test(lastUser));
  return {
    images: opts.images,
    promptTokens: opts.promptTokens,
    maxTokens: opts.maxTokens ?? 2048,
    code,
    reasoning,
    quick: !code && !reasoning && (l ? l === 'quick' : lastUser.length < 160),
  };
}

const PREFER = {
  code: /cod(e|er|estral)|devstral|starcoder/i,
  reasoning: /reason|think|\br1\b|gpt-oss|qwq|magistral|\bo\d\b|nemotron.*ultra/i,
  quick: /\b(flash|lite|mini|small|fast|instant|haiku|nano|[138]b)\b/i, // word-bounded: "gemini" is not "mini"
};

const STRONG = /\b(pro|opus|sonnet|ultra|large|max|plus)\b/i; // a provider's bigger models

// How well a model suits a hard task (code or reasoning): made for that kind of task, takes a thinking setting, has a
// big model's name; a small model's name counts against it.
const power = (m: ModelInfo, need: Need) =>
  (need.code && PREFER.code.test(m.id) ? 2 : 0) +
  (need.reasoning && PREFER.reasoning.test(m.id) ? 2 : 0) +
  (m.reasoning?.some((e) => e !== 'none') ? 1 : 0) +
  (STRONG.test(m.id) ? 1 : 0) -
  (PREFER.quick.test(m.id) ? 1 : 0);

// Models that just failed are skipped for a minute so the next reply does not hit them again.
const cooling = new Map<string, number>();
export const coolDown = (providerId: string, model: string, ms = 60_000) => cooling.set(`${providerId}:${model}`, Date.now() + ms);
const isCooling = (providerId: string, model: string, now: number) => (cooling.get(`${providerId}:${model}`) ?? 0) > now;

/**
 * Candidate models for one reply, best first. Hard requirements filter (and models whose last answer was an error
 * are left out until they work again, and so are hidden ones); starred models come before the rest. Within those a hard
 * task (code, reasoning) takes the most capable model first, then the cheapest; anything else the cheapest first, and
 * for a short question a small fast one; otherwise the provider's own list order wins. Price is input + output per
 * million tokens (`price`: typed on the Models tab of the provider or listed by the provider); a model without one counts as the middle
 * of the known prices, so pricing a few models does not push the rest to either end. `sticky` (the model auto used last
 * in this chat) stays first while it still qualifies, so a conversation keeps one voice and format.
 */
export function rankModels(models: ModelInfo[], need: Need, provider: Pick<ProviderRow, 'id' | 'kind'>, sticky?: string | null, now = Date.now()) {
  const eligible = models.filter((m) => {
    if (m.type === 'embedding' || m.id === AUTO || m.error || m.hidden) return false;
    if (provider.kind === 'llamacpp' && !m.loaded.length) return false; // local: never trigger a surprise multi-GB load
    if (need.images && m.vision !== true) return false;
    const ctx = m.loaded[0]?.contextLength ?? m.maxContext;
    if (ctx && need.promptTokens + need.maxTokens > ctx) return false;
    return !isCooling(provider.id, m.id, now);
  });
  const known = eligible.flatMap((m) => (m.price ? [m.price.input + m.price.output] : [])).sort((a, b) => a - b);
  const middle = known[Math.floor(known.length / 2)] ?? 0;
  const hard = need.code || need.reasoning;
  const key = (m: ModelInfo, i: number) => [
    m.id === sticky ? 0 : 1,
    m.starred ? 0 : 1,
    hard ? -power(m, need) : 0,
    m.price ? m.price.input + m.price.output : middle,
    need.quick && PREFER.quick.test(m.id) ? 0 : 1,
    i,
  ];
  return eligible
    .map((m, i) => ({ id: m.id, k: key(m, i) }))
    .sort((a, b) => a.k.reduce((d, v, j) => d || v - b.k[j], 0))
    .map((x) => x.id);
}
