import type { ProviderRow } from '../core/db.ts';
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

export function needOf(lastUser: string, opts: { images: boolean; promptTokens: number; maxTokens?: number; reasoningEffort?: string }): Need {
  const code = CODE.test(lastUser);
  const reasoning = opts.reasoningEffort === 'high' || HARD.test(lastUser);
  return {
    images: opts.images,
    promptTokens: opts.promptTokens,
    maxTokens: opts.maxTokens ?? 2048,
    code,
    reasoning,
    quick: !code && !reasoning && lastUser.length < 160,
  };
}

const PREFER = {
  code: /cod(e|er|estral)|devstral|starcoder/i,
  reasoning: /reason|think|\br1\b|gpt-oss|qwq|magistral|\bo\d\b|nemotron.*ultra/i,
  quick: /\b(flash|lite|mini|small|fast|instant|haiku|nano|[138]b)\b/i, // word-bounded: "gemini" is not "mini"
};

// Models that just failed are skipped for a minute so the next reply does not hit them again.
const cooling = new Map<string, number>();
export const coolDown = (providerId: string, model: string, ms = 60_000) => cooling.set(`${providerId}:${model}`, Date.now() + ms);
const isCooling = (providerId: string, model: string, now: number) => (cooling.get(`${providerId}:${model}`) ?? 0) > now;

/**
 * Candidate models for one reply, best first. Hard requirements filter (and models whose last answer was an error
 * are left out until they work again, and so are hidden ones); starred models come before the rest; the task type reorders within those;
 * otherwise the provider's own list order wins. `sticky` (the model auto used last in this chat) stays first
 * while it still qualifies, so a conversation keeps one voice and format.
 */
export function rankModels(models: ModelInfo[], need: Need, provider: Pick<ProviderRow, 'id' | 'kind'>, sticky?: string | null, now = Date.now()) {
  const eligible = models.filter((m) => {
    if (m.type === 'embedding' || m.id === AUTO || m.error || m.hidden) return false;
    if (provider.kind !== 'openai' && !m.loaded.length) return false; // local: never trigger a surprise multi-GB load
    if (need.images && m.vision !== true) return false;
    const ctx = m.loaded[0]?.contextLength ?? m.maxContext;
    if (ctx && need.promptTokens + need.maxTokens > ctx) return false;
    return !isCooling(provider.id, m.id, now);
  });
  const score = (m: ModelInfo, i: number) =>
    i +
    (m.id === sticky ? -1e6 : 0) +
    (m.starred ? -1e5 : 0) +
    (need.code && PREFER.code.test(m.id) ? -1e4 : 0) +
    (need.reasoning && PREFER.reasoning.test(m.id) ? -1e4 : 0) +
    (need.quick && PREFER.quick.test(m.id) ? -5e3 : 0);
  return eligible
    .map((m, i) => ({ id: m.id, s: score(m, i) }))
    .sort((a, b) => a.s - b.s)
    .map((x) => x.id);
}
