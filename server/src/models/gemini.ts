import { FinishReason, FunctionCallingConfigMode, GoogleGenAI, ThinkingLevel, type Content, type GenerateContentParameters, type GenerateContentResponse, type Part } from '@google/genai';
import { randomUUID } from 'node:crypto';
import type { ChatCompletionContentPart, ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../core/db.ts';
import { modelId } from './vendors.ts';

// Gemini through Google's own API with its Gen AI SDK (@google/genai), not its OpenAI-compatible layer: the provider type
// "Google SDK". The chat code builds OpenAI-style requests (one shape for every provider); toGemini turns one into a
// generateContent request, and GeminiTurn reads the streamed answer back into the same result (chat/stream.ts).

// The API's root: the SDK adds the version itself, so an address typed with "/v1beta" or the OpenAI-style one
// (".../v1beta/openai") works as well as the bare host.
export const googleBase = (base: string) => base.trim().replace(/\/+$/, '').replace(/\/v1(alpha|beta)?(\/openai)?$/, '');

// No retries in the SDK (it would try 5 times): the app says what failed, and the callers that should wait do.
export const googleClient = (p: Pick<ProviderRow, 'api_key' | 'base_url'>) =>
  new GoogleGenAI({ apiKey: p.api_key || 'none', httpOptions: { ...(p.base_url && { baseUrl: googleBase(p.base_url) }), retryOptions: { attempts: 1 } } });

// Gemini's own parts of a model turn (thoughts and calls with their signatures), kept on the turn's first tool call (its
// `extra`, which goes back with the history) so the turn is sent back unchanged: Gemini 3 refuses tool calls of the
// turn in progress without their thought signature.
export type GeminiExtra = { gemini: Part[] };
// What Google's OpenAI-compatible layer left on a call (chats from before the Google SDK type)
type CompatExtra = { google?: { thought_signature?: string } };
// Google's documented stand-in for a call written elsewhere (another model, or before signatures were kept)
const NO_SIGNATURE = 'skip_thought_signature_validator';

// XHIGH is not in the SDK yet; the models that take it are listed in gemini-effort.ts (others answer 400: chat/stream.ts then asks one level lower)
const LEVEL: Record<string, ThinkingLevel> = { none: ThinkingLevel.MINIMAL, minimal: ThinkingLevel.MINIMAL, low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH, xhigh: 'XHIGH' as ThinkingLevel };
const BUDGET: Record<string, number> = { none: 0, minimal: 512, low: 1024, medium: 8192, high: 24_576 }; // Gemini 2.5 counts thinking in tokens

const text = (c: unknown) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p: { text?: string }) => p.text ?? '').join('') : '');
const args = (s: string) => {
  try {
    const v = JSON.parse(s || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {}; // a cut-off call: its result already says so
  }
};
function parts(content: string | ChatCompletionContentPart[] | null | undefined): Part[] {
  if (!content) return [];
  if (typeof content === 'string') return [{ text: content }];
  return content.flatMap((p): Part[] => {
    if (p.type === 'text') return p.text ? [{ text: p.text }] : [];
    if (p.type !== 'image_url') return [];
    const m = /^data:([\w/+.-]+);base64,(.*)$/s.exec(p.image_url.url);
    return [m ? { inlineData: { mimeType: m[1], data: m[2] } } : { text: `[picture: ${p.image_url.url}]` }];
  });
}

// One OpenAI-style chat request as a generateContent request. The system messages at the start become the system
// instruction; tool results become functionResponse parts, the ones of one round in one user turn; a model turn Gemini
// wrote is sent back as its own parts.
export function toGemini(body: ChatCompletionCreateParamsStreaming): GenerateContentParameters {
  const all = body.messages as ChatCompletionMessageParam[];
  const lead = all.findIndex((m) => m.role !== 'system');
  const system = (lead < 0 ? all : all.slice(0, lead)).map((m) => text(m.content)).filter(Boolean).join('\n\n');
  const contents: Content[] = [];
  const names = new Map<string, string>(); // tool call id → its function's name (a functionResponse names it)
  const ownIds = new Set<string>(); // ids Gemini gave its calls: sent back on their results
  const push = (role: 'user' | 'model', ps: Part[]) => {
    if (!ps.length) return;
    const last = contents.at(-1);
    if (last?.role === role) last.parts!.push(...ps);
    else contents.push({ role, parts: ps });
  };
  for (const m of lead < 0 ? [] : all.slice(lead)) {
    if (m.role === 'assistant') {
      const calls = (m.tool_calls ?? []) as { id: string; function: { name: string; arguments: string }; extra_content?: Partial<GeminiExtra> & CompatExtra }[];
      for (const c of calls) names.set(c.id, c.function.name);
      const own = calls[0]?.extra_content?.gemini;
      for (const p of own ?? []) if (p.functionCall?.id) ownIds.add(p.functionCall.id);
      push(
        'model',
        own ? [...own] : [
          ...parts(m.content as string),
          ...calls.map((c, i): Part => ({
            functionCall: { name: c.function.name, args: args(c.function.arguments) },
            ...(i === 0 && { thoughtSignature: c.extra_content?.google?.thought_signature ?? NO_SIGNATURE }), // the first call of a turn carries it
          })),
        ],
      );
    } else if (m.role === 'tool') {
      const id = m.tool_call_id;
      push('user', [{ functionResponse: { ...(ownIds.has(id) && { id }), name: names.get(id) ?? 'tool', response: { result: text(m.content) || '(empty)' } } }]);
    } else if (m.role === 'user') push('user', parts(m.content));
    else push('user', [{ text: text(m.content) }]); // a system note later in the chat
  }
  const b = body as ChatCompletionCreateParamsStreaming & { reasoning_effort?: string; max_completion_tokens?: number; top_k?: number };
  const model = modelId(body.model);
  const effort = b.reasoning_effort;
  const schema = body.response_format?.type === 'json_schema' ? body.response_format.json_schema.schema : undefined;
  return {
    model,
    contents,
    config: {
      ...(system && { systemInstruction: system }),
      ...((b.max_tokens ?? b.max_completion_tokens) && { maxOutputTokens: b.max_tokens ?? b.max_completion_tokens! }),
      ...(body.temperature != null && { temperature: body.temperature }),
      ...(body.top_p != null && { topP: body.top_p }),
      ...(b.top_k != null && { topK: b.top_k }),
      ...(body.seed != null && { seed: body.seed }),
      ...(body.presence_penalty != null && { presencePenalty: body.presence_penalty }),
      ...(body.frequency_penalty != null && { frequencyPenalty: body.frequency_penalty }),
      ...(body.stop && { stopSequences: typeof body.stop === 'string' ? [body.stop] : body.stop }),
      ...(schema && { responseMimeType: 'application/json', responseJsonSchema: schema }),
      ...(body.tools?.length && {
        tools: [{ functionDeclarations: body.tools.flatMap((t) => (t.type === 'function' ? [{ name: t.function.name, description: t.function.description, parametersJsonSchema: t.function.parameters ?? { type: 'object', properties: {} } }] : [])) }],
        ...((body.tool_choice === 'required' || body.tool_choice === 'none') && { toolConfig: { functionCallingConfig: { mode: body.tool_choice === 'required' ? FunctionCallingConfigMode.ANY : FunctionCallingConfigMode.NONE } } }),
      }),
      // reasoning picked for a model that thinks (models/providers.ts lists them): shown as it thinks, at that level
      ...(effort && { thinkingConfig: { includeThoughts: true, ...(/gemini-2\.5/i.test(model) ? { thinkingBudget: BUDGET[effort] ?? -1 } : /gemini/i.test(model) && LEVEL[effort] ? { thinkingLevel: LEVEL[effort] } : {}) } }),
    },
  };
}

const FILTERED = new Set<string>([FinishReason.SAFETY, FinishReason.RECITATION, FinishReason.BLOCKLIST, FinishReason.PROHIBITED_CONTENT, FinishReason.SPII, FinishReason.IMAGE_SAFETY, FinishReason.IMAGE_PROHIBITED_CONTENT]);

// One streamed model turn read chunk by chunk: what each chunk says (shown as it comes), then the whole turn. Text
// pieces are joined into one part (a thought signature, which may come on a last empty piece, kept on it).
export class GeminiTurn {
  parts: Part[] = [];
  calls: { id: string; name: string; args: string }[] = [];
  usage?: { prompt_tokens: number; completion_tokens: number; cached?: number };
  reason?: string;
  message = '';

  add(r: GenerateContentResponse): { text: string; thought: string } {
    const out = { text: '', thought: '' };
    const c = r.candidates?.[0];
    for (const p of c?.content?.parts ?? []) {
      if (p.functionCall) {
        this.parts.push(p);
        this.calls.push({ id: p.functionCall.id || `gen_${randomUUID().slice(0, 8)}`, name: p.functionCall.name ?? '', args: JSON.stringify(p.functionCall.args ?? {}) });
        continue;
      }
      if (p.text !== undefined) {
        if (p.thought) out.thought += p.text;
        else out.text += p.text;
        const last = this.parts.at(-1);
        if (last?.text !== undefined && !last.functionCall && !!last.thought === !!p.thought && !last.thoughtSignature) {
          last.text += p.text;
          if (p.thoughtSignature) last.thoughtSignature = p.thoughtSignature;
          continue;
        }
      }
      this.parts.push({ ...p });
    }
    if (c?.finishReason) this.reason = c.finishReason;
    if (c?.finishMessage) this.message = c.finishMessage;
    if (r.promptFeedback?.blockReason) this.reason = FinishReason.SAFETY;
    const u = r.usageMetadata;
    if (u) {
      const prompt = (u.promptTokenCount ?? 0) + (u.toolUsePromptTokenCount ?? 0);
      const completion = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
      const cached = u.cachedContentTokenCount ?? 0;
      const nextPrompt = Math.max(this.usage?.prompt_tokens ?? 0, prompt);
      const nextCompletion = Math.max(this.usage?.completion_tokens ?? 0, completion);
      const nextCached = Math.min(nextPrompt, Math.max(this.usage?.cached ?? 0, cached));
      if (nextPrompt || nextCompletion || nextCached) {
        this.usage = { prompt_tokens: nextPrompt, completion_tokens: nextCompletion, cached: nextCached || undefined };
      }
    }
    return out;
  }

  // Gemini's reason in OpenAI's words (chat/stream.ts: cutOff reads them)
  get finish() {
    const r = this.reason;
    return !r ? null : r === FinishReason.MAX_TOKENS ? 'length' : FILTERED.has(r) ? 'content_filter' : this.calls.length ? 'tool_calls' : 'stop';
  }

  // An ending with nothing to show and no word for it (a tool call Gemini could not write, say) is an error, not an empty reply.
  get failure() {
    const r = this.reason;
    const said = this.parts.some((p) => (p.text && !p.thought) || p.functionCall);
    return !said && r && r !== FinishReason.STOP && this.finish === 'stop' ? `Gemini stopped with ${r}${this.message ? `: ${this.message}` : ''}` : null;
  }
}
