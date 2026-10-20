import OpenAI from 'openai';
import { all, get, type ProviderRow } from '../core/db.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { modelError, type ModelError } from './model-errors.ts';
import { routerApi, routerKey, scanModels } from './llama.ts';
import { canStopThinking } from './gguf.ts';

export function getProvider(id: string): ProviderRow {
  const p = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'Provider not found');
  return p;
}

// For llama.cpp the app's own router is started if needed; its address and key are only known at run time.
export async function openaiClient(p: ProviderRow) {
  const { baseURL, apiKey } = p.kind === 'llamacpp' ? await routerKey() : { baseURL: p.base_url, apiKey: p.api_key || 'none' };
  return new OpenAI({ baseURL, apiKey, maxRetries: 0 });
}

// LM Studio native REST API lives at the server root, not under /v1.
export async function lmstudio<T>(p: ProviderRow, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(new URL(path, new URL(p.base_url).origin), {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(p.api_key && { Authorization: `Bearer ${p.api_key}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new HttpError(502, friendlyError(err, p.name));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status, data?.error?.message ?? data?.error ?? `${p.name} returned ${res.status}`);
  return data as T;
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
  error?: ModelError; // last error this model answered with
  reasoning?: Effort[]; // reasoning_effort values the model takes; absent = no reasoning control
}

export type Effort = 'none' | 'low' | 'medium' | 'high';
const EFFORTS: Effort[] = ['none', 'low', 'medium', 'high'];

// LM Studio lists off/on/low/medium/high. "on" has no reasoning_effort equivalent, so it is left to the model's default.
export function lmsEfforts(allowed?: string[]): Effort[] | undefined {
  const list = EFFORTS.filter((e) => allowed?.includes(e === 'none' ? 'off' : e));
  return list.length ? list : undefined;
}

interface LmsModel {
  type: string;
  key: string;
  display_name: string;
  params_string: string | null;
  quantization: { name: string | null } | null;
  size_bytes: number;
  format: string | null;
  max_context_length: number | null;
  capabilities?: { vision?: boolean; reasoning?: { allowed_options?: string[] } };
  loaded_instances: { id: string; config?: { context_length?: number } }[];
}

interface RouterModel {
  id: string;
  context_length?: number;
  status: { value: string; args?: string[]; failed?: boolean };
  architecture?: { input_modalities?: string[] };
}

export async function listModels(p: ProviderRow): Promise<ModelInfo[]> {
  if (p.kind === 'llamacpp') {
    const files = new Map(scanModels().map((m) => [m.id, m]));
    const { data } = await routerApi<{ data: RouterModel[] }>('/models');
    return data.map((m) => {
      const args = m.status.args ?? [];
      const ctx = args.includes('--ctx-size') ? Number(args[args.indexOf('--ctx-size') + 1]) || undefined : undefined;
      const on = m.status.value === 'loaded' || m.status.value === 'sleeping';
      return {
        id: m.id,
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
  if (p.kind === 'lmstudio') {
    try {
      const { models } = await lmstudio<{ models: LmsModel[] }>(p, '/api/v1/models');
      return models.map((m) => ({
        id: m.key,
        type: m.type,
        name: m.display_name,
        params: m.params_string,
        quant: m.quantization?.name,
        sizeBytes: m.size_bytes,
        format: m.format,
        vision: m.capabilities?.vision ?? false,
        maxContext: m.max_context_length,
        loaded: m.loaded_instances.map((i) => ({ id: i.id, contextLength: i.config?.context_length })),
        reasoning: lmsEfforts(m.capabilities?.reasoning?.allowed_options),
      }));
    } catch {
      // Older LM Studio (< 0.4) has no /api/v1; fall back to the OpenAI-compatible list.
    }
  }
  try {
    const list = await (await openaiClient(p)).models.list();
    // 9router adds capabilities/context_length to the OpenAI model list; plain OpenAI servers don't.
    type Extra = { capabilities?: { vision?: boolean; reasoning?: boolean; thinkingCanDisable?: boolean }; context_length?: number };
    return list.data.map((m) => {
      const x = m as typeof m & Extra;
      const reasoning = x.capabilities?.reasoning ? EFFORTS.slice(x.capabilities.thinkingCanDisable ? 0 : 1) : undefined;
      return { id: m.id, vision: x.capabilities?.vision, maxContext: x.context_length, loaded: [], reasoning };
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

// The model list plus what the app knows about each model: starred by the user, last error.
export async function listModelsWithState(p: ProviderRow): Promise<ModelInfo[]> {
  const stars = new Set(all<{ model: string }>('SELECT model FROM model_stars WHERE provider_id = ?', p.id).map((r) => r.model));
  return (await listModels(p)).map((m) => ({ ...m, starred: stars.has(m.id), error: modelError(p.id, m.id) }));
}
