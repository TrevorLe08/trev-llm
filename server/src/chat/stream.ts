import Anthropic from '@anthropic-ai/sdk';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import { get, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { BINDING_BETA, bindsThinking, claudeClient, finishOf, ownBlocks, toClaude, type ClaudeExtra } from '../models/anthropic.ts';
import { GeminiTurn, googleClient, toGemini, type GeminiExtra } from '../models/gemini.ts';
import { EFFORTS, effortRefused, lowerEffort, openaiClient, type Effort } from '../models/providers.ts';
import { providerCapabilities } from '../models/vendors.ts';
import { logUsage, snapshotUse, type Use } from '../core/usage.ts';
import { estMessages, estTokens } from './context.ts';
import { checkPaidRequest } from './paid-guard.ts';
import { assertMayUse } from './privacy.ts';

const IDLE_MS = Number(process.env.STREAM_IDLE_MS ?? 90_000); // silence mid-answer treated as a dropped stream (before its first words the model may be thinking)
// Before the first words, thinking or tool call: a model may think unseen for minutes, so the limit is long. A gateway
// that took the request and then sent nothing held a run 18 minutes. Not for a model on this computer: a long prompt on
// a slow machine may take that long to read, and the user sees it working.
const FIRST_MS = Number(process.env.STREAM_FIRST_MS ?? 10 * 60_000);

export interface RawUsage {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  prompt_cache_hit_tokens?: number | null;
  prompt_cache_miss_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  prompt_tokens_details?: { cached_tokens?: number | null; cache_creation_tokens?: number | null } | null;
  input_tokens_details?: { cached_tokens?: number | null } | null;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

/**
 * Merges a streamed OpenAI-compatible/gateway `usage` chunk monotonically with prior usage,
 * normalizing OpenAI, DeepSeek, Anthropic-over-OpenAI, and Responses-style field variants without double-counting.
 */
export function mergeOpenAiUsage(prev: StreamedRound['usage'], raw: RawUsage | null | undefined): StreamedRound['usage'] {
  if (!raw || typeof raw !== 'object') return prev;
  const promptRaw = num(raw.prompt_tokens);
  const inputRaw = num(raw.input_tokens);
  const cachedRaw =
    num(raw.prompt_tokens_details?.cached_tokens) ??
    num(raw.input_tokens_details?.cached_tokens) ??
    num(raw.prompt_cache_hit_tokens) ??
    num(raw.cache_read_input_tokens);
  const cacheCreateRaw = num(raw.prompt_tokens_details?.cache_creation_tokens) ?? num(raw.cache_creation_input_tokens) ?? 0;
  const missRaw = num(raw.prompt_cache_miss_tokens);
  const outputRaw = num(raw.completion_tokens) ?? num(raw.output_tokens);
  const reasoningRaw = num(raw.completion_tokens_details?.reasoning_tokens);

  let parsedPrompt = 0;
  if (promptRaw !== undefined) {
    if (promptRaw === 0 && missRaw !== undefined) parsedPrompt = (cachedRaw ?? 0) + missRaw;
    else if (cachedRaw !== undefined && promptRaw < cachedRaw) parsedPrompt = promptRaw + cachedRaw + cacheCreateRaw;
    else if (cacheCreateRaw > 0 && promptRaw < (cachedRaw ?? 0) + cacheCreateRaw) parsedPrompt = promptRaw + cacheCreateRaw;
    else parsedPrompt = promptRaw;
  } else if (inputRaw !== undefined) {
    if (raw.cache_read_input_tokens !== undefined || raw.cache_creation_input_tokens !== undefined) {
      parsedPrompt = inputRaw + (cachedRaw ?? 0) + cacheCreateRaw;
    } else {
      parsedPrompt = Math.max(inputRaw, cachedRaw ?? 0);
    }
  } else if (cachedRaw !== undefined || missRaw !== undefined) {
    parsedPrompt = (cachedRaw ?? 0) + (missRaw ?? 0);
  }

  const parsedOutput = Math.max(outputRaw ?? 0, reasoningRaw ?? 0);
  const prompt_tokens = Math.max(prev?.prompt_tokens ?? 0, parsedPrompt);
  const completion_tokens = Math.max(prev?.completion_tokens ?? 0, parsedOutput);
  const cached = Math.min(prompt_tokens, Math.max(prev?.cached ?? 0, cachedRaw ?? 0));
  if (prompt_tokens === 0 && completion_tokens === 0 && cached === 0) return prev;
  return { prompt_tokens, completion_tokens, cached: cached || undefined };
}

const estBodyInput = (body: ChatCompletionCreateParamsStreaming) =>
  estMessages(body.messages) + (body.tools?.length ? estTokens(JSON.stringify(body.tools)) : 0);

export interface PendingCall {
  id: string;
  name: string;
  args: string;
  extra?: unknown;
}

export interface StreamedRound {
  calls: PendingCall[]; // tool calls the model asked for (named ones only)
  usage?: { prompt_tokens: number; completion_tokens: number; cached?: number }; // cached: prompt tokens read from the provider's cache
  finish: string | null; // last finish_reason seen in this round
  loweredEffort?: { requested: Effort; applied: Effort | null };
}

// Extracts text and thinking parts from OpenAI-style delta.content (plain string or Mistral Magistral structured array).
export function extractDeltaParts(content: unknown): { text: string; reasoning: string } {
  if (typeof content === 'string') return { text: content, reasoning: '' };
  if (!Array.isArray(content)) return { text: '', reasoning: '' };
  let text = '';
  let reasoning = '';
  for (const part of content as { type?: string; text?: string; thinking?: unknown }[]) {
    if (!part || typeof part !== 'object') continue;
    if (part.type === 'thinking') {
      if (typeof part.thinking === 'string') reasoning += part.thinking;
      else if (Array.isArray(part.thinking)) {
        for (const t of part.thinking as { text?: string }[]) if (typeof t?.text === 'string') reasoning += t.text;
      }
    } else if (typeof part.text === 'string') {
      text += part.text;
    }
  }
  return { text, reasoning };
}

// How a round ended when that was not a normal stop: 'length' (output limit hit or context full), 'content_filter',
// or 'dropped' (the connection closed with no finish reason and no usage report, so the answer is probably cut short).
export const cutOff = (r: StreamedRound) => (r.finish === 'length' || r.finish === 'content_filter' ? r.finish : !r.finish && !r.usage && !r.calls.length ? ('dropped' as const) : undefined);

// Reads one model turn. `onChunk` fires on every chunk (the first one means the model is answering);
// `onDelta` gets the raw text / reasoning pieces as they arrive. Claude and Gemini go through their own APIs
// (models/anthropic.ts, models/gemini.ts).
// `onCall` gets a tool call's name and its arguments so far while the model is still writing them (a whole file can take
// minutes on a slow GPU, with nothing else to show). Gemini sends each call whole, so it is never called for Gemini.
// `use`: what the call is for, logged with its tokens for the Usage page (core/usage.ts).
// A provider that refuses the effort level before answering is asked again one level lower, down to none (lowerEffort),
// so a level never fails a request; the level it took is kept for that model (until the app restarts), so the next
// request starts there instead of being refused again.
const tookEffort = new Map<string, Effort | null>(); // provider and model -> the highest level it took (null: none at all)
const autoOnlyToolChoice = new Set<string>(); // `${providerId}:${model}` where upstream refused non-'auto' tool_choice

/** Returns true when a provider rejected `tool_choice` (e.g. Meta upstream only accepting `'auto'`). */
export function toolChoiceRefused(err: unknown): boolean {
  const e = err as { status?: unknown; message?: string } | null;
  const status = typeof e?.status === 'number' ? e.status : undefined;
  const msg = e?.message ?? (err instanceof Error ? err.message : String(err ?? ''));
  return (status === 400 || status === 422 || status === undefined) && /tool_choice/i.test(msg) && /(only.*auto|not[\w\s]*supported|unsupported|invalid|must be|cannot be)/i.test(msg);
}

/** Clears cached tool_choice restrictions (used by unit tests). */
export const clearToolChoiceCache = () => autoOnlyToolChoice.clear();

export async function streamRound(
  provider: ProviderRow,
  body: ChatCompletionCreateParamsStreaming,
  signal: AbortSignal,
  onChunk: () => void,
  onDelta: (content: string, reasoning: string) => void,
  use: Use,
  onCall?: (name: string, args: string) => void,
): Promise<StreamedRound> {
  const conv = use.conversationId ? get<Pick<ConversationRow, 'project_id'>>('SELECT project_id FROM conversations WHERE id = ?', use.conversationId) : undefined;
  assertMayUse(provider, conv);
  if (use.kind !== 'test') {
    checkPaidRequest(provider, {
      kind: use.kind,
      conversationId: use.conversationId,
      isExplicit: use.explicit ?? (use.kind !== 'title' && use.kind !== 'summary' && use.kind !== 'search' && use.kind !== 'decision'),
      estimatedTokens: estBodyInput(body),
      confirmLargePrompt: use.confirmLargePrompt,
      consumeBypass: true,
      bypassScope: use.bypassScope,
      recordBurst: true,
    });
  }
  const at = `${provider.id}:${body.model}`;
  const level = (b: { reasoning_effort?: unknown }) => (b.reasoning_effort as Effort | undefined) ?? null;
  const requested = level(body);
  // a level above what this model took before starts at that one
  let b = body;
  let clamped = false;
  const took = tookEffort.get(at);
  if (took !== undefined && level(b) && (took === null || EFFORTS.indexOf(level(b)!) > EFFORTS.indexOf(took))) {
    const { reasoning_effort: _drop, ...rest } = b;
    b = (took === null ? rest : { ...b, reasoning_effort: took }) as typeof b;
    clamped = true;
  }
  if (autoOnlyToolChoice.has(at) && b.tool_choice && b.tool_choice !== 'auto') {
    b = { ...b, tool_choice: 'auto' };
  }
  for (let answered = false, lowered = false; ; ) {
    try {
      const round = await streamOnce(provider, b, signal, () => ((answered = true), onChunk()), onDelta, use, onCall);
      if (lowered) tookEffort.set(at, level(b));
      if ((lowered || clamped) && requested && level(b) !== requested) {
        round.loweredEffort = { requested, applied: level(b) };
      }
      return round;
    } catch (err) {
      if (!answered && !signal.aborted && toolChoiceRefused(err) && b.tool_choice && b.tool_choice !== 'auto') {
        b = { ...b, tool_choice: 'auto' };
        autoOnlyToolChoice.add(at);
        continue;
      }
      const lower = !answered && !signal.aborted && effortRefused(err) ? lowerEffort(b) : null;
      if (!lower) throw err;
      b = lower;
      lowered = true;
    }
  }
}

async function streamOnce(
  provider: ProviderRow,
  body: ChatCompletionCreateParamsStreaming,
  signal: AbortSignal,
  onChunk: () => void,
  onDelta: (content: string, reasoning: string) => void,
  use: Use,
  onCall?: (name: string, args: string) => void,
): Promise<StreamedRound> {
  const pending: PendingCall[] = [];
  let claudeCall = { name: '', args: '' }; // the tool call Claude is writing now
  let usage: StreamedRound['usage'];
  let finish: string | null = null;
  // Snapshot chat mode & provider name before any async work or deletion can race with logging.
  const loggedUse = snapshotUse(use, provider.id, provider.name);
  const abortedBeforeStart = signal.aborted;
  let httpStreamOpened = false;
  let gotOutput = false;
  let estOutTokens = 0;
  // Watchdog: some upstreams keep the connection open after the answer ends, or go silent mid-answer.
  // Once a chunk has arrived, silence ends the read: briefly after finish_reason (only usage may follow), else as an error.
  const cut = new AbortController();
  const relay = () => cut.abort();
  signal.addEventListener('abort', relay, { once: true });
  // Stop pressed before this call (while sources were searched or the model was being picked): the listener above never
  // fires for it, and the model wrote its whole answer unseen, the GPU busy all along.
  if (signal.aborted) cut.abort();
  let ended = false;
  let silent: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let quiet = ''; // the first-words limit passed: an error even where the SDK ends the read quietly (nothing is lost)
  const caps = providerCapabilities(provider, body.model);
  const first =
    !caps.firstTokenTimeout
      ? undefined
      : setTimeout(() => {
          silent = quiet = `${provider.name} sent nothing for ${Math.round(FIRST_MS / 60_000)} minutes after the request`;
          cut.abort();
        }, FIRST_MS);
  const tick = (done: boolean, output = true) => {
    onChunk();
    if (done) ended = true;
    if (output) clearTimeout(first);
    if (!output && !timer) return; // a gateway's empty first chunk: the model may yet think for minutes
    clearTimeout(timer);
    timer = setTimeout(() => {
      silent = ended ? '' : `${provider.name} stopped sending data for over ${IDLE_MS / 1000} seconds mid-answer`;
      cut.abort();
    }, ended ? 3000 : IDLE_MS);
  };
  let claude: ReturnType<Anthropic['messages']['stream']> | null = null;
  let turn: Anthropic.ContentBlock[] = []; // Claude's turn as built so far (the SDK clears it at message_stop)
  const gemini = provider.kind === 'gemini' ? new GeminiTurn() : null;
  // safe: the request without thinking blocks and without the beta (models/anthropic.ts toClaude)
  const openClaude = (safe: boolean) =>
    claudeClient(provider).messages.stream(toClaude(body, safe), { signal: cut.signal, ...(!safe && bindsThinking(body.model) && { headers: { 'anthropic-beta': BINDING_BETA } }) });
  try {
    if (caps.vendor === 'anthropic') claude = openClaude(false);
    if (gemini) {
      const req = toGemini(body);
      const stream = await googleClient(provider).models.generateContentStream({ ...req, config: { ...req.config, abortSignal: cut.signal } });
      httpStreamOpened = true;
      for await (const chunk of stream) {
        const said = gemini.add(chunk);
        if (gemini.usage) usage = gemini.usage;
        if (said.text || said.thought || gemini.calls.length || gemini.reason) gotOutput = true;
        if (said.text) estOutTokens += estTokens(said.text);
        if (said.thought) estOutTokens += estTokens(said.thought);
        tick(!!gemini.reason, !!(said.text || said.thought || gemini.calls.length || gemini.usage));
        onDelta(said.text, said.thought);
      }
      usage = gemini.usage ?? usage;
      finish = gemini.finish;
      if (gemini.failure) throw new Error(gemini.failure);
    } else if (claude)
      for (let safe = false; ; ) {
        try {
          for await (const e of claude) {
            tick(e.type === 'message_delta' && !!e.delta.stop_reason);
            turn = claude.currentMessage?.content ?? turn;
            if (e.type === 'message_start') {
              httpStreamOpened = true;
              const u = e.message?.usage;
              if (u) {
                const cached = u.cache_read_input_tokens ?? 0;
                const prompt = (u.input_tokens ?? 0) + cached + (u.cache_creation_input_tokens ?? 0);
                const output = u.output_tokens ?? 0;
                if (prompt || output || cached) usage = { prompt_tokens: prompt, completion_tokens: output, cached: cached || undefined };
              }
            }
            if (e.type === 'content_block_start' && e.content_block.type === 'tool_use') {
              claudeCall = { name: e.content_block.name, args: '' };
              gotOutput = true;
              estOutTokens += estTokens(e.content_block.name);
            }
            if (e.type === 'content_block_delta') {
              gotOutput = true;
              if (e.delta.type === 'text_delta') {
                estOutTokens += estTokens(e.delta.text);
                onDelta(e.delta.text, '');
              } else if (e.delta.type === 'thinking_delta') {
                estOutTokens += estTokens(e.delta.thinking);
                onDelta('', e.delta.thinking);
              } else if (e.delta.type === 'input_json_delta') {
                estOutTokens += estTokens(e.delta.partial_json);
                onCall?.(claudeCall.name, (claudeCall.args += e.delta.partial_json));
              }
            }
            if (e.type === 'message_delta') {
              finish = finishOf(e.delta.stop_reason) ?? finish;
              const u = claude.currentMessage?.usage; // input counts come with message_start, the output count here
              const cached = Math.max(usage?.cached ?? 0, u?.cache_read_input_tokens ?? 0);
              const msgPrompt = u ? (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) : 0;
              const prompt = Math.max(usage?.prompt_tokens ?? 0, msgPrompt);
              const output = Math.max(usage?.completion_tokens ?? 0, e.usage?.output_tokens ?? 0);
              if (prompt || output || cached) usage = { prompt_tokens: prompt, completion_tokens: output, cached: cached || undefined };
            }
          }
          break;
        } catch (err) {
          // refused before a word over its thinking blocks (an edit the drop did not cover) or the beta (an
          // Anthropic-compatible gateway that lacks it): sent once more without either; the reasoning of the earlier
          // rounds is lost for this one
          const overThinking = err instanceof Anthropic.BadRequestError && /thinking|signature|block_binding|beta/i.test(err.message);
          if (safe || turn.length || !overThinking) throw err;
          safe = true;
          usage = undefined;
          httpStreamOpened = false;
          gotOutput = false;
          estOutTokens = 0;
          claude = openClaude(true);
        }
      }
    else {
      // DeepSeek thinks unless told not to, and refuses a forced tool call while thinking (400): a gateway passing it on
      // anyway gets made-up calls such as web_search("..."). Asked freely, a reply without a call is nudged (generate.ts).
      // shortcut: told apart by model name, so a DeepSeek model renamed by a gateway is still forced.
      const free = body.tool_choice === 'required' && !caps.supportsForcedToolChoice ? { ...body, tool_choice: 'auto' as const } : body;
      let reqBody: ChatCompletionCreateParamsStreaming = free;
      if (!caps.supportsStreamOptions && 'stream_options' in reqBody) {
        const { stream_options: _drop, ...rest } = reqBody;
        reqBody = rest as ChatCompletionCreateParamsStreaming;
      }
      const client = await openaiClient(provider);
      let stream;
      try {
        stream = await client.chat.completions.create(reqBody, { signal: cut.signal });
      } catch (err) {
        const status = (err as { status?: number })?.status ?? 0;
        const msg = String((err as Error)?.message ?? err);
        if (!cut.signal.aborted && (status === 400 || status === 422) && 'stream_options' in reqBody && /stream_options|include_usage/i.test(msg)) {
          const { stream_options: _drop, ...rest } = reqBody;
          reqBody = rest as ChatCompletionCreateParamsStreaming;
          stream = await client.chat.completions.create(reqBody, { signal: cut.signal });
        } else {
          throw err;
        }
      }
      httpStreamOpened = true;
      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        const d = choice?.delta as
          | {
              content?: string | unknown[] | null;
              commentary?: string;
              phase?: string;
              reasoning_content?: string;
              reasoning?: string;
              tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string }; extra_content?: unknown; thought_signature?: string }[];
            }
          | undefined;
        const phase = d?.phase ?? (choice as { phase?: string } | undefined)?.phase;
        const parts = extractDeltaParts(d?.content);
        const commentary = typeof d?.commentary === 'string' ? d.commentary : '';
        const rawReasoning = d?.reasoning_content ?? d?.reasoning ?? '';
        const routedCommentary = phase === 'commentary' && !parts.text && rawReasoning;
        const text = parts.text + commentary + (routedCommentary ? rawReasoning : '');
        const reasoning = (routedCommentary ? '' : rawReasoning) + parts.reasoning;
        if (text || reasoning || d?.tool_calls?.length || choice?.finish_reason) gotOutput = true;
        if (text) estOutTokens += estTokens(text);
        if (reasoning) estOutTokens += estTokens(reasoning);
        tick(!!choice?.finish_reason, !!(text || reasoning || d?.tool_calls?.length || choice?.finish_reason || chunk.usage));
        if (chunk.usage) usage = mergeOpenAiUsage(usage, chunk.usage as RawUsage);
        finish = choice?.finish_reason ?? finish;
        if (!d) continue;
        // Tool calls arrive in pieces keyed by index; some providers send each call whole.
        for (const tc of d.tool_calls ?? []) {
          const idx = tc.index ?? (!tc.id && !tc.function?.name && pending.length > 0 ? pending.length - 1 : pending.length);
          const p = (pending[idx] ??= { id: '', name: '', args: '' });
          if (tc.id) p.id = tc.id;
          if (tc.function?.name) {
            p.name += tc.function.name;
            estOutTokens += estTokens(tc.function.name);
          }
          if (tc.function?.arguments) {
            p.args += tc.function.arguments;
            estOutTokens += estTokens(tc.function.arguments);
          }
          if (tc.extra_content) p.extra = tc.extra_content;
          else if (tc.thought_signature) p.extra = { google: { thought_signature: tc.thought_signature } };
          if (tc.function?.arguments) onCall?.(p.name, p.args);
        }
        onDelta(text, reasoning);
      }
    }
  } catch (err) {
    if (silent !== '' || signal.aborted) throw silent ? new Error(silent) : err; // '' = answer done, just closed late
  } finally {
    clearTimeout(timer);
    clearTimeout(first);
    signal.removeEventListener('abort', relay);
    // Log when provider reported tokens, output streamed, or an accepted stream was aborted mid-flight; skip pure pre-answer HTTP errors & retries.
    const hasUsage = !!usage && (usage.prompt_tokens > 0 || usage.completion_tokens > 0 || (usage.cached ?? 0) > 0);
    const shouldLog = hasUsage || gotOutput || (httpStreamOpened && signal.aborted && !abortedBeforeStart);
    if (shouldLog) {
      const input = usage && usage.prompt_tokens > 0 ? usage.prompt_tokens : Math.round(estBodyInput(body));
      const output = usage && usage.completion_tokens > 0 ? usage.completion_tokens : Math.round(estOutTokens);
      const cached = usage?.cached ? Math.min(input, usage.cached) : undefined;
      logUsage(loggedUse, provider.id, body.model, { input, cached, output });
    }
  }
  if (quiet) throw new Error(quiet);
  for (const b of turn) if (b.type === 'tool_use') pending.push({ id: b.id, name: b.name, args: JSON.stringify(b.input ?? {}) });
  if (pending[0] && claude) pending[0].extra = { anthropic: ownBlocks(turn) } satisfies ClaudeExtra; // sent back unchanged (models/anthropic.ts)
  if (gemini) pending.push(...gemini.calls);
  if (pending[0] && gemini) pending[0].extra = { gemini: gemini.parts } satisfies GeminiExtra; // sent back unchanged (models/gemini.ts)
  return { calls: pending.filter((p) => p?.name), usage, finish };
}
