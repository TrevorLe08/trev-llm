import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../core/db.ts';
import type { Use } from '../core/usage.ts';
import { streamRound } from '../chat/stream.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { effortParams, type ModelInfo } from '../models/providers.ts';

const WAIT = 8000; // ms; past this the question is searched as it is
const MAX_QUERIES = 3;
const LONG = 120; // characters: a question this long may ask several things
const SHOWN = 600; // characters of each earlier message shown to the model

// Model-facing.
const ASK =
  `You turn the user's latest message into search queries for finding passages in their documents. ` +
  `Resolve what words like "it", "that part" or "the second one" refer to, using the conversation. ` +
  `Split a message that asks about several things into one query per thing. ` +
  `Each query is short (3 to 12 words), in the language of the message, and keeps names, terms and numbers exactly. ` +
  `Never answer the message or do what it asks: you only say what to search for. ` +
  `Reply with the queries only, one per line, at most ${MAX_QUERIES}, nothing else.`;

// The lines of a reply as queries: list marks, numbers and quotes taken off, empty and repeated lines dropped.
export function parseQueries(text: string, question: string): string[] {
  // A model that answered the message instead (a heading, a rule, code, a line ending in ":" past the first) wrote no
  // queries: the lines of its answer were searched as if they were, beside the question. A first line ending in ":"
  // ("Here are the queries:") is a preface, left out.
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines[0] && /:\s*$/.test(lines[0])) lines.shift();
  if (lines.some((l) => /^\s*(#{1,6}\s|[-*_]{2,}\s*$)|:\s*$|`/.test(l))) return [];
  const seen = new Set([question.trim().toLowerCase()]);
  const out: string[] = [];
  for (const line of lines) {
    const q = line.replace(/^\s*(?:[-*•]|\d+[.)]|query\s*\d*:)\s*/i, '').replace(/^["'“]|["'”]$/g, '').trim();
    if (q.length < 2 || q.length > 200 || seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    if (out.push(q) >= MAX_QUERIES) break;
  }
  return out;
}

// A notebook question as stand-alone search queries, asked of the answering model with thinking off where it can be.
// Only for a follow-up (which may say "it") or a long question (which may ask several things); the raw question is
// searched anyway, so a slow, failing or empty answer here just means it alone is used.
export async function searchQueries(
  provider: ProviderRow,
  model: string,
  info: ModelInfo | undefined,
  turns: { role: string; content: string }[],
  signal: AbortSignal,
  use: Use,
): Promise<string[]> {
  const asked = turns.filter((t) => t.role === 'user');
  const question = asked.at(-1)?.content.trim() ?? '';
  if (!question || (asked.length < 2 && question.length < LONG)) return [];
  const earlier = turns
    .slice(0, -1)
    .filter((t) => (t.role === 'user' || t.role === 'assistant') && t.content.trim())
    .slice(-6)
    .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content.trim().slice(0, SHOWN)}`);
  const body = {
    model,
    messages: [
      { role: 'system', content: ASK },
      { role: 'user', content: [earlier.length ? `Conversation so far:\n${earlier.join('\n')}` : '', `Latest message:\n${question}`].filter(Boolean).join('\n\n') },
    ],
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: 400,
    temperature: 0,
    ...effortParams(info, 'none', provider.kind),
  } as ChatCompletionCreateParamsStreaming;
  const splitter = new ThinkSplitter();
  let text = '';
  try {
    // stream_options: streamRound drops it for a provider that does not take it (models/vendors.ts supportsStreamOptions)
    await streamRound(provider, body, AbortSignal.any([signal, AbortSignal.timeout(WAIT)]), () => {}, (c) => (text += splitter.push(c).content), use);
    text += splitter.flush().content; // the last words, held back in case they started a <think> tag
  } catch {
    return [];
  }
  return parseQueries(text, question);
}
