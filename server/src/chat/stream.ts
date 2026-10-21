import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../core/db.ts';
import { openaiClient } from '../models/providers.ts';

const IDLE_MS = 90_000; // silence mid-answer treated as a dropped stream (before the first chunk the model may be thinking)

export interface PendingCall {
  id: string;
  name: string;
  args: string;
  extra?: unknown;
}

export interface StreamedRound {
  calls: PendingCall[]; // tool calls the model asked for (named ones only)
  usage?: { prompt_tokens: number; completion_tokens: number };
  finish: string | null; // last finish_reason seen in this round
}

// How a round ended when that was not a normal stop: 'length' (output limit hit or context full), 'content_filter',
// or 'dropped' (the connection closed with no finish reason and no usage report, so the answer is probably cut short).
export const cutOff = (r: StreamedRound) => (r.finish === 'length' || r.finish === 'content_filter' ? r.finish : !r.finish && !r.usage && !r.calls.length ? ('dropped' as const) : undefined);

// Reads one model turn. `onChunk` fires on every chunk (the first one means the model is answering);
// `onDelta` gets the raw text / reasoning pieces as they arrive.
export async function streamRound(
  provider: ProviderRow,
  body: ChatCompletionCreateParamsStreaming,
  signal: AbortSignal,
  onChunk: () => void,
  onDelta: (content: string, reasoning: string) => void,
): Promise<StreamedRound> {
  const pending: PendingCall[] = [];
  let usage: StreamedRound['usage'];
  let finish: string | null = null;
  // Watchdog: some upstreams keep the connection open after the answer ends, or go silent mid-answer.
  // Once a chunk has arrived, silence ends the read: briefly after finish_reason (only usage may follow), else as an error.
  const cut = new AbortController();
  const relay = () => cut.abort();
  signal.addEventListener('abort', relay, { once: true });
  let ended = false;
  let silent: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    const stream = await (await openaiClient(provider)).chat.completions.create(body, { signal: cut.signal });
    for await (const chunk of stream) {
      onChunk();
      if (chunk.choices[0]?.finish_reason) ended = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        silent = ended ? '' : `${provider.name} stopped sending data for over ${IDLE_MS / 1000} seconds mid-answer`;
        cut.abort();
      }, ended ? 3000 : IDLE_MS);
      if (chunk.usage) usage = chunk.usage;
      const choice = chunk.choices[0];
      if (!choice) continue;
      finish = choice.finish_reason ?? finish;
      const d = choice.delta as {
        content?: string | null;
        reasoning_content?: string;
        reasoning?: string;
        tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string }; extra_content?: unknown }[];
      };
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
  } catch (err) {
    if (silent !== '' || signal.aborted) throw silent ? new Error(silent) : err; // '' = answer done, just closed late
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', relay);
  }
  return { calls: pending.filter((p) => p?.name), usage, finish };
}
