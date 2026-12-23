import OpenAI from 'openai';
import { all, get, type ProviderRow } from '../core/db.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { modelError, type ModelError } from './model-errors.ts';
import { routerApi, routerKey, scanModels } from './llama.ts';
import { canStopThinking, isEmbeddingModel } from './gguf.ts';
import { geminiLimits, isChatModel, isChatModelFor, modelId, vendorHeaders, vendorOf } from './vendors.ts';
import { claudeClient } from './anthropic.ts';
import { googleClient } from './gemini.ts';
import { geminiEffort } from './gemini-effort.ts';

export function getProvider(id: string): ProviderRow {
  const p = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'Provider not found');
  return p;
}

// For llama.cpp the app's own router is started if needed; its address and key are only known at run time.
export async function openaiClient(p: ProviderRow) {
  if (p.kind === 'sdcpp') throw new HttpError(400, 'stable-diffusion.cpp only makes pictures and videos: pick it under Roles → Image or Video');
  const { baseURL, apiKey } = p.kind === 'llamacpp' ? await routerKey() : { baseURL: p.base_url, apiKey: p.api_key || 'none' };
  return new OpenAI({ baseURL, apiKey, maxRetries: 0, defaultHeaders: vendorHeaders(vendorOf(p), p.api_key) });
}

export interface ModelInfo {
  id: string;
  type?: string;
  name?: string;
  params?: string | null;
  quant?: string | null;
  sizeBytes?: number;
  format?: string | null;
  vision?: boolean;
  maxContext?: number | null;
  loaded: { id: string; contextLength?: number }[];
  state?: string; // llama.cpp: unloaded | loading | loaded | sleeping | downloading | incomplete
  starred?: boolean; // the user's favourites; Auto picks these first
  hidden?: boolean; // kept off the model pickers (and Auto); still listed on the Models tab of the provider
  error?: ModelError; // last error this model answered with
  reasoning?: Effort[]; // reasoning_effort values the model takes; absent = no reasoning control
  price?: { input: number; cached: number | null; output: number }; // USD per million tokens, when the provider lists it (OpenRouter)
  icon?: string; // picked by the user: "lobe:<logo>" or an emoji; absent = guessed from the name in the browser
  custom?: boolean; // added manually by the user for proxies lacking /models
}

// Lowest to highest. 'ultra' is the agent's level above max: sent as the model's highest (capEffort).
export const EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const;
export type Effort = (typeof EFFORTS)[number];
// A model that only says it reasons (9router's "reasoning: true"): every level is offered, as the list does not say
// which it takes; one it refuses is asked again lower and the level it took is kept for it (chat/stream.ts)
const ROUTED: Effort[] = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];

interface RouterModel {
  id: string;
  context_length?: number;
  status: { value: string; args?: string[]; failed?: boolean };
  architecture?: { input_modalities?: string[] };
}

// A model list's per-token prices (OpenRouter's shape) per million tokens; none when missing or not a fixed price (-1).
export function priceOf(p?: { prompt?: string; completion?: string; input_cache_read?: string }): ModelInfo['price'] {
  const per = (v?: string) => (v === undefined || v === '' || !(Number(v) >= 0) ? null : +(Number(v) * 1e6).toPrecision(12)); // 2e-7 × 1e6 = 0.2, not 0.19999999999999998
  const input = per(p?.prompt);
  const output = per(p?.completion);
  return input === null || output === null ? undefined : { input, cached: per(p?.input_cache_read), output };
}

const MODEL_LIST_TTL_MS = 3 * 60_000;
const modelListCache = new Map<string, { items: ModelInfo[]; exp: number }>();
const modelListInFlight = new Map<string, Promise<ModelInfo[]>>();

const modelListKey = (p: ProviderRow) => `${p.id}\0${p.kind}\0${p.base_url}\0${p.api_key}`;
const cloneModels = (items: ModelInfo[]): ModelInfo[] => items.map((m) => ({ ...m, loaded: [...m.loaded] }));

/** Clears cached upstream model lists (for one provider, or all providers when omitted). */
export function clearModelListCache(providerId?: string): void {
  if (!providerId) {
    modelListCache.clear();
    modelListInFlight.clear();
    return;
  }
  const prefix = `${providerId}\0`;
  for (const k of modelListCache.keys()) if (k.startsWith(prefix)) modelListCache.delete(k);
  for (const k of modelListInFlight.keys()) if (k.startsWith(prefix)) modelListInFlight.delete(k);
}

export async function listModels(p: ProviderRow, opts?: { refresh?: boolean }): Promise<ModelInfo[]> {
  if (p.kind === 'sdcpp') return []; // none to chat with; the Image and Video roles list its own (models/sd.ts)
  if (p.kind === 'llamacpp') {
    const files = new Map(scanModels().map((m) => [m.id, m]));
    const { data } = await routerApi<{ data: RouterModel[] }>('/models');
    return data.map((m) => {
      const args = m.status.args ?? [];
      const ctx = args.includes('--ctx-size') ? Number(args[args.indexOf('--ctx-size') + 1]) || undefined : undefined;
      const on = m.status.value === 'loaded' || m.status.value === 'sleeping';
      const file = files.get(m.id);
      return {
        id: m.id,
        // in the same folders as the chat models; one runs apart, for notebook search (rag/embed.ts)
        type: file && isEmbeddingModel(file.path) ? 'embedding' : undefined,
        quant: /(?:^|[-_.])((?:I?Q\d[A-Z0-9_]*)|BF16|F16|F32)$/i.exec(m.id)?.[1] ?? null,
        sizeBytes: files.get(m.id)?.sizeBytes,
        format: 'gguf',
        vision: m.architecture?.input_modalities?.includes('image') ?? false,
        maxContext: m.context_length ?? null,
        loaded: on ? [{ id: m.id, contextLength: ctx }] : [],
        state: m.status.failed ? 'failed' : m.status.value,
        reasoning: files.has(m.id) && canStopThinking(files.get(m.id)!.path) ? (['none'] as Effort[]) : undefined, // on/off via the chat template
      };
    });
  }
  const key = modelListKey(p);
  if (!opts?.refresh) {
    const cached = modelListCache.get(key);
    if (cached && Date.now() < cached.exp) return cloneModels(cached.items);
    const pending = modelListInFlight.get(key);
    if (pending) return cloneModels(await pending);
  }
  const fetchList = (async (): Promise<ModelInfo[]> => {
    try {
      if (p.kind === 'gemini') {
        // Google SDK: the models that answer generateContent, minus the ones that only draw, speak or transcribe
        const out: ModelInfo[] = [];
        for await (const m of await googleClient(p).models.list({ config: { pageSize: 1000 } })) {
          const id = modelId(m.name ?? '');
          if (!m.supportedActions?.includes('generateContent') || !isChatModel('gemini', id)) continue;
          out.push({ id, name: m.displayName, vision: true, maxContext: m.inputTokenLimit || undefined, loaded: [], reasoning: m.thinking ? geminiEffort(id) : undefined });
        }
        return out;
      }
      const vendor = vendorOf(p);
      // Anthropic's list comes in pages of 20 unless asked for more; an Anthropic-compatible provider is read with Anthropic's SDK
      const list: { data: { id: string }[] } = p.kind === 'anthropic' ? { data: [] } : await (await openaiClient(p)).models.list(vendor === 'anthropic' ? { query: { limit: 1000 } } : undefined);
      if (p.kind === 'anthropic') for await (const m of claudeClient(p).models.list({ limit: 1000 })) list.data.push(m);
      // 9router adds capabilities/context_length to the OpenAI model list; plain OpenAI servers don't.
      // Anthropic names its models in display_name and gives max_input_tokens; its capabilities are shaped differently.
      // OpenRouter adds architecture, supported_parameters, reasoning, and name; Groq adds active and context_window; Mistral adds max_context_length and capabilities.completion_chat.
      type Extra = {
        name?: string;
        active?: boolean;
        context_window?: number;
        max_context_length?: number;
        architecture?: { input_modalities?: string[]; output_modalities?: string[] };
        supported_parameters?: string[];
        reasoning?: { supported_efforts?: string[]; mandatory?: boolean } | null;
        thinking_levels?: string[];
        capabilities?: {
          vision?: boolean;
          reasoning?: boolean;
          thinkingCanDisable?: boolean;
          completion_chat?: boolean;
          image_input?: { supported?: boolean };
          effort?: Record<string, { supported?: boolean } | null>;
        };
        context_length?: number;
        max_input_tokens?: number | null;
        display_name?: string;
        pricing?: { prompt?: string; completion?: string; input_cache_read?: string }; // OpenRouter: USD per token
      };
      const limits = vendor === 'gemini' ? await geminiLimits(p.api_key) : new Map<string, { context: number; chat: boolean }>();
      return list.data
        .filter((m) => isChatModelFor(p, m.id, m as Extra) && limits.get(modelId(m.id))?.chat !== false)
        .map((m) => {
          const x = m as typeof m & Extra;
          // Claude lists each effort level it takes; OpenRouter lists supported_efforts; 9router lists thinking_levels or capabilities.reasoning
          const own = vendorOf(p) === 'anthropic' ? EFFORTS.filter((e) => x.capabilities?.effort?.[e]?.supported) : [];
          const orEfforts = Array.isArray(x.reasoning?.supported_efforts) ? EFFORTS.filter((e) => x.reasoning!.supported_efforts!.includes(e)) : [];
          const tlEfforts = Array.isArray(x.thinking_levels) ? EFFORTS.filter((e) => x.thinking_levels!.includes(e)) : [];
          const reasoning = own.length
            ? own
            : orEfforts.length
              ? orEfforts
              : tlEfforts.length
                ? tlEfforts
                : x.capabilities?.reasoning
                  ? ROUTED.slice(x.capabilities.thinkingCanDisable ? 0 : 1)
                  : x.supported_parameters?.includes('reasoning')
                    ? ROUTED.slice(1)
                    : undefined;
          const vision = x.capabilities?.vision ?? x.capabilities?.image_input?.supported ?? (x.architecture?.input_modalities ? x.architecture.input_modalities.includes('image') : undefined);
          const maxContext = x.context_length ?? x.context_window ?? x.max_context_length ?? x.max_input_tokens ?? limits.get(modelId(m.id))?.context ?? undefined;
          return { id: modelId(m.id), name: x.display_name ?? x.name, vision, maxContext: maxContext || undefined, loaded: [], reasoning, price: priceOf(x.pricing) };
        });
    } catch (err) {
      throw new HttpError(502, friendlyError(err, p.name));
    }
  })();
  modelListInFlight.set(key, fetchList);
  try {
    const items = await fetchList;
    modelListCache.set(key, { items, exp: Date.now() + MODEL_LIST_TTL_MS });
    return cloneModels(items);
  } finally {
    if (modelListInFlight.get(key) === fetchList) modelListInFlight.delete(key);
  }
}

// The level a model gets for the one picked: that level, else the highest it takes below it (else its lowest), so a
// provider never sees a level it refuses. "none" is only chosen when asked for: a model that is merely on/off thinks.
export function capEffort(ok: readonly Effort[] | undefined, effort: Effort | undefined): Effort | undefined {
  if (!effort || !ok?.length) return undefined;
  if (effort === 'none') return ok.includes('none') ? 'none' : ok.find((e) => e !== 'none');
  const levels = EFFORTS.filter((e) => e !== 'none' && ok.includes(e));
  return levels.findLast((e) => EFFORTS.indexOf(e) <= EFFORTS.indexOf(effort)) ?? levels[0];
}

// A provider that refused the effort level sent (its model list may be wrong or missing): the same request one level
// lower, max → xhigh → high → medium → low, then without any (off); null when there is no level left to drop.
export function lowerEffort<T extends { reasoning_effort?: unknown }>(body: T): T | null {
  const at = EFFORTS.indexOf(body.reasoning_effort as Effort);
  if (at < 0) return null;
  const { reasoning_effort: _drop, ...rest } = body;
  return at > EFFORTS.indexOf('low') ? { ...body, reasoning_effort: EFFORTS[at - 1] } : (rest as T);
}

// A 400 that is about the effort or thinking level (OpenAI: "Unsupported value: 'reasoning_effort' does not support
// 'xhigh'", Gemini: "Thinking level XHIGH is not supported"), not another fault of the request.
export const effortRefused = (err: unknown) =>
  [400, 422].includes((err as { status?: number })?.status ?? 0) &&
  /(reasoning|effort|thinking).{0,80}(not supported|unsupported|invalid|not allowed|does not support|not available|must be one of|expected one of|is not one of)|(not supported|unsupported|invalid value|does not support).{0,80}(reasoning|effort|thinking)/i.test(String((err as Error)?.message ?? err));

// The reasoning picked in the chat box, in the form this model takes. llama.cpp switches thinking off through the
// chat template; others get reasoning_effort, capped to the levels the model lists.
// One level below the one `effort` comes to on this model (capEffort), among the levels it takes; its lowest stays its
// lowest. A model that takes none, or 'none' picked: as it was.
export function oneLower(ok: readonly Effort[] | undefined, effort: Effort | undefined): Effort | undefined {
  const at = effort === 'none' ? undefined : capEffort(ok, effort);
  if (!at || at === 'none') return effort;
  const levels = EFFORTS.filter((e) => e !== 'none' && ok!.includes(e));
  return levels[Math.max(0, levels.indexOf(at) - 1)];
}

const LIKELY_REASONING = /(?:^|\/)(?:gemini-(?:2\.5|3|4)|claude-(?:3\.7|4)|o[134](?:\b|-)|deepseek-(?:r|v[34])|qwen3|glm-4\.[56]|kimi-k2)/i;

export function effortParams(info: ModelInfo | undefined, effort: Effort | undefined, kind: ProviderRow['kind']): Record<string, unknown> {
  if (kind === 'llamacpp') return effort === 'none' && info?.reasoning?.length ? { chat_template_kwargs: { enable_thinking: false } } : {};
  const value = capEffort(info?.reasoning, effort);
  if (value) return { reasoning_effort: value };
  if (!info?.reasoning?.length && effort && effort !== 'none' && (!info || info.custom || LIKELY_REASONING.test(info.id))) {
    return { reasoning_effort: effort === 'ultra' ? 'high' : effort };
  }
  return {};
}

export function effectiveEffort(info: ModelInfo | undefined, effort: Effort | undefined, kind: ProviderRow['kind']): Effort | undefined {
  if (effort === 'ultra') return 'ultra';
  const p = effortParams(info, effort, kind);
  if (typeof p.reasoning_effort === 'string') return p.reasoning_effort as Effort;
  return capEffort(info?.reasoning, effort);
}

// The model list plus what the app knows about each model: starred by the user, its icon, last error. Models the user
// removed are left out (a router lists hundreds), so the pickers, Auto and the Models tab of the provider never see them.
export async function listModelsWithState(p: ProviderRow, opts?: { refresh?: boolean }): Promise<ModelInfo[]> {
  const customRows = all<{ model: string; name: string }>('SELECT model, name FROM model_custom WHERE provider_id = ? ORDER BY model', p.id);
  const customMap = new Map(customRows.map((c) => [c.model, c.name]));
  let upstream: ModelInfo[];
  try {
    upstream = await listModels(p, opts);
  } catch (err) {
    if (!customRows.length) throw err;
    upstream = [];
  }
  const seen = new Set(upstream.map((m) => m.id));
  const merged: ModelInfo[] = [
    ...upstream.map((m) => (customMap.has(m.id) ? { ...m, custom: true, ...(customMap.get(m.id) && { name: customMap.get(m.id) }) } : m)),
    ...customRows.filter((c) => !seen.has(c.model)).map((c): ModelInfo => ({ id: c.model, ...(c.name && { name: c.name }), loaded: [], custom: true })),
  ];
  const removed = new Set(all<{ model: string }>('SELECT model FROM model_removed WHERE provider_id = ?', p.id).map((r) => r.model));
  const stars = new Set(all<{ model: string }>('SELECT model FROM model_stars WHERE provider_id = ?', p.id).map((r) => r.model));
  const hidden = new Set(all<{ model: string }>('SELECT model FROM model_hidden WHERE provider_id = ?', p.id).map((r) => r.model));
  const icons = new Map(all<{ model: string; icon: string }>('SELECT model, icon FROM model_icons WHERE provider_id = ?', p.id).map((r) => [r.model, r.icon]));
  return merged
    .filter((m) => !removed.has(m.id))
    .map((m) => ({ ...m, starred: stars.has(m.id), hidden: hidden.has(m.id), icon: icons.get(m.id), error: modelError(p.id, m.id) }));
}
