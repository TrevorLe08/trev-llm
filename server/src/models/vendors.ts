import type { ProviderRow } from '../core/db.ts';
import { isBuiltIn } from '../core/location.ts';

// AI companies used directly with their own API key, through their OpenAI-compatible endpoints. They are told apart by
// address (no setting to get wrong), and their small differences from OpenAI are smoothed over here.
export type Vendor = 'openai' | 'gemini' | 'anthropic';
const HOSTS: Record<string, Vendor> = {
  'api.openai.com': 'openai',
  'generativelanguage.googleapis.com': 'gemini',
  'api.anthropic.com': 'anthropic',
};

export function vendorOf(p: Pick<ProviderRow, 'kind' | 'base_url'>): Vendor | null {
  if (p.kind === 'anthropic' || p.kind === 'gemini') return p.kind; // Anthropic-compatible, Google SDK: picked as the type
  if (p.kind !== 'openai') return null;
  try {
    return HOSTS[new URL(p.base_url).hostname] ?? null;
  } catch {
    return null;
  }
}

export function apiHostOf(p: Pick<ProviderRow, 'kind' | 'base_url'>): string | null {
  if (isBuiltIn(p.kind)) return null;
  try {
    return new URL(p.base_url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

const STRICT_HISTORY_HOSTS = new Set(['api.groq.com', 'api.mistral.ai', 'api.x.ai', 'integrate.api.nvidia.com']);

// Groq, Mistral, xAI, and strict NVIDIA NIM endpoints reject reasoning_content in historical assistant messages (400/422).
export function sendAssistantThoughts(p: Pick<ProviderRow, 'kind' | 'base_url'>): boolean {
  if (vendorOf(p) !== null) return false;
  return !STRICT_HISTORY_HOSTS.has(apiHostOf(p) ?? '');
}

// Mistral rejects stream_options with 422 extra_forbidden.
export function supportsStreamOptions(p: Pick<ProviderRow, 'kind' | 'base_url'>): boolean {
  return apiHostOf(p) !== 'api.mistral.ai';
}

export interface ProviderCapabilities {
  vendor: Vendor | null;
  host: string | null;
  isLocal: boolean;
  isCloud: boolean;
  firstTokenTimeout: boolean;
  sendAssistantThoughts: boolean;
  supportsStreamOptions: boolean;
  supportsForcedToolChoice: boolean;
  supportsAgentNotes: boolean;
}

/** Resolves normalized vendor, locality, streaming, and tool/thought capabilities for a provider and model. */
export function providerCapabilities(
  p: Pick<ProviderRow, 'kind' | 'base_url'> & { location?: ProviderRow['location'] },
  model = '',
): ProviderCapabilities {
  const vendor = vendorOf(p);
  const host = apiHostOf(p);
  const isLocal = p.kind === 'llamacpp' || p.location === 'local';
  const isCloud = !isLocal;
  return {
    vendor,
    host,
    isLocal,
    isCloud,
    firstTokenTimeout: !isLocal,
    sendAssistantThoughts: sendAssistantThoughts(p),
    supportsStreamOptions: supportsStreamOptions(p),
    supportsForcedToolChoice: !/deepseek/i.test(model),
    supportsAgentNotes: isCloud,
  };
}

// Anthropic's model list is its native API, which reads the key from x-api-key (chat completions take the Bearer one).
export const vendorHeaders = (v: Vendor | null, apiKey: string): Record<string, string> | undefined =>
  v === 'anthropic' && apiKey ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : undefined;

// Request fields a vendor rejects, in the form it takes instead.
export function vendorParams<T extends Record<string, unknown>>(v: Vendor | null, params: T): Record<string, unknown> {
  if (v === 'anthropic') {
    // shortcut: Claude 4.7 and later refuse any temperature below 1 and any top_p, so both are dropped for every Claude
    // model; older Claude models then use their defaults. Keep them per model if someone needs old models tuned.
    const { temperature: _t, top_p: _p, ...rest } = params;
    return rest;
  }
  if (v === 'openai' && params.max_tokens !== undefined) {
    // OpenAI's reasoning models refuse max_tokens; max_completion_tokens works for all its chat models.
    const { max_tokens, ...rest } = params;
    return { ...rest, max_completion_tokens: max_tokens };
  }
  return params;
}

// The lists of OpenAI and Google also hold models that can't chat (embeddings, speech, images, video).
const NOT_CHAT = /embed|tts|whisper|transcribe|dall-e|imagen|veo|gemini-omni|genie|lyria|image|banana|audio|realtime|moderation|aqa/i;
export const isChatModel = (v: Vendor | null, id: string) => !v || !NOT_CHAT.test(id);

const HOST_NOT_CHAT =
  /embed|rerank|whisper|transcribe|tts|orpheus|dall-e|imagen|imagine|veo|lyria|diffusion|\bflux\b|image|banana|video|audio|realtime|moderation|prompt-guard|llama-guard|nemoguard|safeguard|content-safety|reward|\bocr\b|nemoretriever|\bbge-|\baqa\b/i;

export interface RawModelMeta {
  active?: boolean;
  capabilities?: { completion_chat?: boolean };
  architecture?: { output_modalities?: string[] };
}

export function isChatModelFor(p: Pick<ProviderRow, 'kind' | 'base_url'>, id: string, raw?: RawModelMeta): boolean {
  if (raw?.active === false) return false;
  if (raw?.capabilities?.completion_chat === false) return false;
  if (Array.isArray(raw?.architecture?.output_modalities) && raw.architecture.output_modalities.length > 0 && !raw.architecture.output_modalities.includes('text')) return false;
  if (!isChatModel(vendorOf(p), id)) return false;
  if (STRICT_HISTORY_HOSTS.has(apiHostOf(p) ?? '') && HOST_NOT_CHAT.test(id)) return false;
  return true;
}

// Google lists "models/gemini-…"; chat requests take the bare name.
export const modelId = (id: string) => id.replace(/^models\//, '');

// Google's OpenAI-style list has no context size; its own list does (inputTokenLimit). Best effort: without it the
// chat just shows tokens used, without the limit.
export async function geminiLimits(apiKey: string): Promise<Map<string, { context: number; chat: boolean }>> {
  const out = new Map<string, { context: number; chat: boolean }>();
  try {
    let token = '';
    for (let page = 0; page < 5; page++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000${token}`, { headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) break;
      const j = (await res.json()) as { models?: { name: string; inputTokenLimit?: number; supportedGenerationMethods?: string[] }[]; nextPageToken?: string };
      for (const m of j.models ?? []) out.set(modelId(m.name), { context: m.inputTokenLimit ?? 0, chat: !!m.supportedGenerationMethods?.includes('generateContent') });
      if (!j.nextPageToken) break;
      token = `&pageToken=${encodeURIComponent(j.nextPageToken)}`;
    }
  } catch {
    // offline or refused: no limits
  }
  return out;
}
