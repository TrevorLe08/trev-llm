import OpenAI from 'openai';
import { all, get, type ProviderRow } from '../core/db.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { modelError, type ModelError } from './model-errors.ts';
import { routerApi, routerKey, scanModels } from './llama.ts';
import { canStopThinking, isEmbeddingModel } from './gguf.ts';
import { geminiLimits, isChatModel, modelId, vendorHeaders, vendorOf } from './vendors.ts';
import { claudeClient } from './anthropic.ts';
import { googleClient } from './gemini.ts';

export function getProvider(id: string): ProviderRow {
  const p = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'Provider not found');
  return p;
}

// For llama.cpp the app's own router is started if needed; its address and key are only known at run time.
export async function openaiClient(p: ProviderRow) {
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
  hidden?: boolean; // kept off the model pickers (and Auto); still listed on the Models page
  error?: ModelError; // last error this model answered with
  reasoning?: Effort[]; // reasoning_effort values the model takes; absent = no reasoning control
  price?: { input: number; cached: number | null; output: number }; // USD per million tokens, when the provider lists it (OpenRouter)
  icon?: string; // picked by the user: "lobe:<logo>" or an emoji; absent = guessed from the name in the browser
}

export type Effort = 'none' | 'low' | 'medium' | 'high';
const EFFORTS: Effort[] = ['none', 'low', 'medium', 'high'];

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

export async function listModels(p: ProviderRow): Promise<ModelInfo[]> {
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
  try {
    if (p.kind === 'gemini') {
      // Google SDK: the models that answer generateContent, minus the ones that only draw, speak or transcribe
      const out: ModelInfo[] = [];
      for await (const m of await googleClient(p).models.list({ config: { pageSize: 1000 } })) {
        const id = modelId(m.name ?? '');
        if (!m.supportedActions?.includes('generateContent') || !isChatModel('gemini', id)) continue;
        out.push({ id, name: m.displayName, vision: true, maxContext: m.inputTokenLimit || undefined, loaded: [], reasoning: m.thinking ? EFFORTS.slice(1) : undefined });
      }
      return out;
    }
    const vendor = vendorOf(p);
    // Anthropic's list comes in pages of 20 unless asked for more; an Anthropic-compatible provider is read with Anthropic's SDK
    const list: { data: { id: string }[] } = p.kind === 'anthropic' ? { data: [] } : await (await openaiClient(p)).models.list(vendor === 'anthropic' ? { query: { limit: 1000 } } : undefined);
    if (p.kind === 'anthropic') for await (const m of claudeClient(p).models.list({ limit: 1000 })) list.data.push(m);
    // 9router adds capabilities/context_length to the OpenAI model list; plain OpenAI servers don't.
    // Anthropic names its models in display_name and gives max_input_tokens; its capabilities are shaped differently.
    type Extra = {
      capabilities?: { vision?: boolean; reasoning?: boolean; thinkingCanDisable?: boolean; image_input?: { supported?: boolean } };
      context_length?: number;
      max_input_tokens?: number | null;
      display_name?: string;
      pricing?: { prompt?: string; completion?: string; input_cache_read?: string }; // OpenRouter: USD per token
    };
    const limits = vendor === 'gemini' ? await geminiLimits(p.api_key) : new Map<string, { context: number; chat: boolean }>();
    return list.data
      .filter((m) => isChatModel(vendor, m.id) && limits.get(modelId(m.id))?.chat !== false)
      .map((m) => {
        const x = m as typeof m & Extra;
        const reasoning = x.capabilities?.reasoning ? EFFORTS.slice(x.capabilities.thinkingCanDisable ? 0 : 1) : undefined;
        const vision = x.capabilities?.vision ?? x.capabilities?.image_input?.supported;
        const maxContext = x.context_length ?? x.max_input_tokens ?? limits.get(modelId(m.id))?.context ?? undefined;
        return { id: modelId(m.id), name: x.display_name, vision, maxContext: maxContext || undefined, loaded: [], reasoning, price: priceOf(x.pricing) };
      });
  } catch (err) {
    throw new HttpError(502, friendlyError(err, p.name));
  }
}

// The reasoning picked in the chat box, in the form this model takes. llama.cpp switches thinking off through the
// chat template; others get reasoning_effort, "none" falling back to the lowest level for models that can't stop.
export function effortParams(info: ModelInfo | undefined, effort: Effort | undefined, kind: ProviderRow['kind']): Record<string, unknown> {
  const ok = info?.reasoning;
  if (!effort || !ok?.length) return {};
  if (kind === 'llamacpp') return effort === 'none' ? { chat_template_kwargs: { enable_thinking: false } } : {};
  const value = ok.includes(effort) ? effort : effort === 'none' ? ok[0] : undefined;
  return value ? { reasoning_effort: value } : {};
}

// The model list plus what the app knows about each model: starred by the user, its icon, last error. Models the user
// removed are left out (a router lists hundreds), so the pickers, Auto and the Models page never see them.
export async function listModelsWithState(p: ProviderRow): Promise<ModelInfo[]> {
  const removed = new Set(all<{ model: string }>('SELECT model FROM model_removed WHERE provider_id = ?', p.id).map((r) => r.model));
  const stars = new Set(all<{ model: string }>('SELECT model FROM model_stars WHERE provider_id = ?', p.id).map((r) => r.model));
  const hidden = new Set(all<{ model: string }>('SELECT model FROM model_hidden WHERE provider_id = ?', p.id).map((r) => r.model));
  const icons = new Map(all<{ model: string; icon: string }>('SELECT model, icon FROM model_icons WHERE provider_id = ?', p.id).map((r) => [r.model, r.icon]));
  return (await listModels(p)).filter((m) => !removed.has(m.id)).map((m) => ({ ...m, starred: stars.has(m.id), hidden: hidden.has(m.id), icon: icons.get(m.id), error: modelError(p.id, m.id) }));
}
