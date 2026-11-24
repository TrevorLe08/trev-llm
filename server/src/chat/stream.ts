import type Anthropic from '@anthropic-ai/sdk';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../core/db.ts';
import { claudeClient, finishOf, ownBlocks, toClaude, type ClaudeExtra } from '../models/anthropic.ts';
import { GeminiTurn, googleClient, toGemini, type GeminiExtra } from '../models/gemini.ts';
import { EFFORTS, effortRefused, lowerEffort, openaiClient, type Effort } from '../models/providers.ts';
import { vendorOf } from '../models/vendors.ts';
import { logUsage, type Use } from '../core/usage.ts';

const IDLE_MS = Number(process.env.STREAM_IDLE_MS ?? 90_000); // silence mid-answer treated as a dropped stream (before its first words the model may be thinking)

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
}

// How a round ended when that was not a normal stop: 'length' (output limit hit or context full), 'content_filter',
// or 'dropped' (the connection closed with no finish reason and no usage report, so the answer is probably cut short).
export const cutOff = (r: StreamedRound) => (r.finish === 'length' || r.finish === 'content_filter' ? r.finish : !r.finish && !r.usage && !r.calls.length ? ('dropped' as const) : undefined);

// Reads one model turn. `onChunk` fires on every chunk (the first one means the model is answering);
// `onDelta` gets the raw text / reasoning pieces as they arrive. Claude and Gemini go through their own APIs
// (models/anthropic.ts, models/gemini.ts).
// `use`: what the call is for, logged with its tokens for the Usage page (core/usage.ts).
// A provider that refuses the effort level before answering is asked again one level lower, down to none (lowerEffort),
// so a level never fails a request; the level it took is kept for that model (until the app restarts), so the next
// request starts there instead of being refused again.
const tookEffort = new Map<string, Effort | null>(); // provider and model -> the highest level it took (null: none at all)
export async function streamRound(
  provider: ProviderRow,
  body: ChatCompletionCreateParamsStreaming,
  signal: AbortSignal,
  onChunk: () => void,
  onDelta: (content: string, reasoning: string) => void,
  use: Use,
): Promise<StreamedRound> {
  const at = `${provider.id}:${body.model}`;
  const level = (b: { reasoning_effort?: unknown }) => (b.reasoning_effort as Effort | undefined) ?? null;
  // a level above what this model took before starts at that one
  let b = body;
  const took = tookEffort.get(at);
  if (took !== undefined && level(b) && (took === null || EFFORTS.indexOf(level(b)!) > EFFORTS.indexOf(took))) {
    const { reasoning_effort: _drop, ...rest } = b;
    b = (took === null ? rest : { ...b, reasoning_effort: took }) as typeof b;
  }
  for (let answered = false, lowered = false; ; ) {
    try {
      const round = await streamOnce(provider, b, signal, () => ((answered = true), onChunk()), onDelta, use);
      if (lowered) tookEffort.set(at, level(b));
      return round;
    } catch (err) {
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
): Promise<StreamedRound> {
  const pending: PendingCall[] = [];
  let usage: StreamedRound['usage'];
  let finish: string | null = null;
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
  const tick = (done: boolean, output = true) => {
    onChunk();
    if (done) ended = true;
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
  try {
    if (vendorOf(provider) === 'anthropic') claude = claudeClient(provider).messages.stream(toClaude(body), { signal: cut.signal });
    if (gemini) {
      const req = toGemini(body);
      for await (const chunk of await googleClient(provider).models.generateContentStream({ ...req, config: { ...req.config, abortSignal: cut.signal } })) {
        const said = gemini.add(chunk);
        tick(!!gemini.reason, !!(said.text || said.thought || gemini.calls.length || gemini.usage));
        onDelta(said.text, said.thought);
      }
      usage = gemini.usage;
      finish = gemini.finish;
      if (gemini.failure) throw new Error(gemini.failure);
    } else if (claude)
      for await (const e of claude) {
        tick(e.type === 'message_delta' && !!e.delta.stop_reason);
        turn = claude.currentMessage?.content ?? turn;
        if (e.type === 'content_block_delta')
          if (e.delta.type === 'text_delta') onDelta(e.delta.text, '');
          else if (e.delta.type === 'thinking_delta') onDelta('', e.delta.thinking);
        if (e.type === 'message_delta') {
          finish = finishOf(e.delta.stop_reason) ?? finish;
          const u = claude.currentMessage!.usage; // input counts come with message_start, the output count here
          const cached = u.cache_read_input_tokens ?? 0;
          usage = { prompt_tokens: u.input_tokens + cached + (u.cache_creation_input_tokens ?? 0), completion_tokens: e.usage.output_tokens, cached };
        }
      }
    else {
      // DeepSeek thinks unless told not to, and refuses a forced tool call while thinking (400): a gateway passing it on
      // anyway gets made-up calls such as web_search("..."). Asked freely, a reply without a call is nudged (generate.ts).
      // shortcut: told apart by model name, so a DeepSeek model renamed by a gateway is still forced.
      const free = body.tool_choice === 'required' && /deepseek/i.test(body.model) ? { ...body, tool_choice: 'auto' as const } : body;
      const stream = await (await openaiClient(provider)).chat.completions.create(free, { signal: cut.signal });
      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        const d = choice?.delta as
          | {
              content?: string | null;
              reasoning_content?: string;
              reasoning?: string;
              tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string }; extra_content?: unknown }[];
            }
          | undefined;
        tick(!!choice?.finish_reason, !!(d?.content || d?.reasoning_content || d?.reasoning || d?.tool_calls?.length || choice?.finish_reason || chunk.usage));
        if (chunk.usage) usage = { prompt_tokens: chunk.usage.prompt_tokens, completion_tokens: chunk.usage.completion_tokens, cached: chunk.usage.prompt_tokens_details?.cached_tokens || undefined };
        finish = choice?.finish_reason ?? finish;
        if (!d) continue;
        // Tool calls arrive in pieces keyed by index; some providers send each call whole.
        for (const tc of d.tool_calls ?? []) {
          const p = (pending[tc.index ?? pending.length] ??= { id: '', name: '', args: '' });
          if (tc.id) p.id = tc.id;
          if (tc.function?.name) p.name += tc.function.name;
          if (tc.function?.arguments) p.args += tc.function.arguments;
          if (tc.extra_content) p.extra = tc.extra_content;
        }
        onDelta(d.content ?? '', d.reasoning_content ?? d.reasoning ?? '');
      }
    }
  } catch (err) {
    if (silent !== '' || signal.aborted) throw silent ? new Error(silent) : err; // '' = answer done, just closed late
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', relay);
    // counted even when it failed or was stopped: a provider may still charge for it (0 when it reported nothing)
    logUsage(use, provider.id, body.model, { input: usage?.prompt_tokens ?? 0, cached: usage?.cached, output: usage?.completion_tokens ?? 0 });
  }
  for (const b of turn) if (b.type === 'tool_use') pending.push({ id: b.id, name: b.name, args: JSON.stringify(b.input ?? {}) });
  if (pending[0] && claude) pending[0].extra = { anthropic: ownBlocks(turn) } satisfies ClaudeExtra; // sent back unchanged (models/anthropic.ts)
  if (gemini) pending.push(...gemini.calls);
  if (pending[0] && gemini) pending[0].extra = { gemini: gemini.parts } satisfies GeminiExtra; // sent back unchanged (models/gemini.ts)
  return { calls: pending.filter((p) => p?.name), usage, finish };
}
