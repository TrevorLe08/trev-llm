import Anthropic from '@anthropic-ai/sdk';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../core/db.ts';
import { BINDING_BETA, bindsThinking, claudeClient, finishOf, ownBlocks, toClaude, type ClaudeExtra } from '../models/anthropic.ts';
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
// `onCall` gets a tool call's name and its arguments so far while the model is still writing them (a whole file can take
// minutes on a slow GPU, with nothing else to show). Gemini sends each call whole, so it is never called for Gemini.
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
  onCall?: (name: string, args: string) => void,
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
      const round = await streamOnce(provider, b, signal, () => ((answered = true), onChunk()), onDelta, use, onCall);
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
  onCall?: (name: string, args: string) => void,
): Promise<StreamedRound> {
  const pending: PendingCall[] = [];
  let claudeCall = { name: '', args: '' }; // the tool call Claude is writing now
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
  // safe: the request without thinking blocks and without the beta (models/anthropic.ts toClaude)
  const openClaude = (safe: boolean) =>
    claudeClient(provider).messages.stream(toClaude(body, safe), { signal: cut.signal, ...(!safe && bindsThinking(body.model) && { headers: { 'anthropic-beta': BINDING_BETA } }) });
  try {
    if (vendorOf(provider) === 'anthropic') claude = openClaude(false);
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
      for (let safe = false; ; ) {
        try {
          for await (const e of claude) {
            tick(e.type === 'message_delta' && !!e.delta.stop_reason);
            turn = claude.currentMessage?.content ?? turn;
            if (e.type === 'content_block_start' && e.content_block.type === 'tool_use') claudeCall = { name: e.content_block.name, args: '' };
            if (e.type === 'content_block_delta')
              if (e.delta.type === 'text_delta') onDelta(e.delta.text, '');
              else if (e.delta.type === 'thinking_delta') onDelta('', e.delta.thinking);
              else if (e.delta.type === 'input_json_delta') onCall?.(claudeCall.name, (claudeCall.args += e.delta.partial_json));
            if (e.type === 'message_delta') {
              finish = finishOf(e.delta.stop_reason) ?? finish;
              const u = claude.currentMessage!.usage; // input counts come with message_start, the output count here
              const cached = u.cache_read_input_tokens ?? 0;
              usage = { prompt_tokens: u.input_tokens + cached + (u.cache_creation_input_tokens ?? 0), completion_tokens: e.usage.output_tokens, cached };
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
          claude = openClaude(true);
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
          if (tc.function?.arguments) onCall?.(p.name, p.args);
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
