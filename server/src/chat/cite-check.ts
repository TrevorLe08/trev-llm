import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { get, run, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { askJson, paramsFor } from './compare.ts';
import { CITE, type Cite, type SourcesSent } from './notebooks.ts';
import { STUDIO_SYSTEM } from './studio.ts';

// "Check citations" under a notebook answer: each sentence that cites [n] is read with the passages it cites, and one that
// they do not back is labelled, never removed. Studio already checks its quotes (studio.ts verifyCites); a chat answer
// was only checked by shared words (notebooks.ts flagSuspectCites), which misses a sentence that cites the right page but
// says what it does not. Run by a click, as it costs one more request.

const MAX_SENTENCES = 40;
const PASSAGE = 1500; // characters of each cited passage sent
export interface CheckedSentence {
  text: string;
  cites: number[];
  ok: boolean;
  why?: string;
}
export interface CiteCheck {
  at: number;
  model: string;
  sentences: CheckedSentence[];
}

// The answer's sentences that cite a passage it was given, in order, each once; code and a ```ui block's JSON are not prose.
export function citedSentences(text: string, cites: Record<number, Cite>) {
  const prose = text
    .replace(/```ui[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, json: string) => `\n${(json.match(/"(?:[^"\\]|\\.)*"/g) ?? []).map((s) => s.slice(1, -1)).join('\n')}\n`)
    .replace(/```[\s\S]*?```|`[^`\n]*`/g, '');
  const out: { text: string; cites: number[] }[] = [];
  for (const seg of prose.split(/\n+|(?<=[.!?])\s+(?=\S)/)) {
    const nums = [...new Set([...seg.matchAll(CITE)].flatMap((m) => m[1].split(',').map(Number)).filter((n) => cites[n]))];
    const clean = seg.replace(/^[\s>*#-]+|\*\*/g, '').trim();
    if (nums.length && clean && !out.some((o) => o.text === clean)) out.push({ text: clean, cites: nums });
  }
  return out.slice(0, MAX_SENTENCES);
}

const passageText = (c: Cite) => (get<{ text: string | null }>('SELECT text FROM attachments WHERE id = ?', c.attachment_id)?.text ?? '').slice(c.start, c.start + Math.min(c.length || PASSAGE, PASSAGE));

const EXAMPLE = '{"results": [{"s": 1, "supported": true}, {"s": 2, "supported": false, "why": "the passage gives 2019, not 2021"}]}';
const Results = z.object({
  results: z.array(z.object({ s: z.coerce.number().int(), supported: z.preprocess((x) => (x === 'true' ? true : x === 'false' ? false : x), z.boolean()), why: z.string().trim().max(300).optional() })),
});

// Checks the citations of a notebook chat's answer with the model picked in the top bar and keeps the result with the
// answer (stats.sources.checked), so it shows again when the chat is opened.
export async function checkCitations(notebookId: string, messageId: string, provider: ProviderRow, model: string, signal: AbortSignal): Promise<CiteCheck> {
  const m = get<{ content: string; stats_json: string | null }>(
    `SELECT m.content, m.stats_json FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ? AND m.role = 'assistant' AND c.notebook_id = ?`,
    messageId,
    notebookId,
  );
  if (!m) throw new HttpError(404, 'Answer not found in this notebook');
  const stats = JSON.parse(m.stats_json ?? '{}') as { sources?: SourcesSent & { checked?: CiteCheck } };
  const cites = stats.sources?.cites ?? {};
  const sentences = citedSentences(m.content, cites);
  if (!sentences.length) throw new HttpError(400, 'This answer cites no passage to check.');
  const used = [...new Set(sentences.flatMap((s) => s.cites))].sort((a, b) => a - b);
  const base: ChatCompletionMessageParam[] = [
    { role: 'system', content: STUDIO_SYSTEM },
    {
      role: 'user',
      content:
        `Passages from the user's sources:\n\n${used.map((n) => `[${n}] ${cites[n].name}${cites[n].page ? `, page ${cites[n].page}` : ''}\n${passageText(cites[n])}`).join('\n\n')}\n\n---\n\n` +
        `Sentences of an answer, each with the passages it cites:\n${sentences.map((s, i) => `S${i + 1} (cites ${s.cites.map((n) => `[${n}]`).join(' ')}): ${s.text}`).join('\n')}\n\n---\n\n` +
        'For each sentence, say whether the passages it cites back what it says. supported: true when they state it or it follows plainly from them (other words are fine, so is a summary). ' +
        'supported: false when it adds a fact, a number, a name or a claim they do not have, or says something they contradict; then give why in one short sentence, in the language of the sentences. ' +
        `Judge only by these passages, not by what you know. Reply with one JSON object and nothing else, one result per sentence, in this shape:\n${EXAMPLE}`,
    },
  ];
  let v: z.infer<typeof Results>;
  try {
    v = await askJson(provider, model, await paramsFor(provider, model, 'low'), base, Results, EXAMPLE, signal, { kind: 'studio', notebookId, explicit: true }, () => {});
  } catch (err) {
    throw new HttpError(signal.aborted ? 499 : 502, signal.aborted ? 'Stopped' : (err as Error).message);
  }
  const by = new Map(v.results.map((r) => [r.s, r]));
  // a sentence the model gave no result for is not labelled: only what it found unsupported is
  const checked: CiteCheck = {
    at: Date.now(),
    model,
    sentences: sentences.map((s, i) => {
      const r = by.get(i + 1);
      return { ...s, ok: r?.supported !== false, ...(r?.supported === false && r.why && { why: r.why }) };
    }),
  };
  if (stats.sources) stats.sources.checked = checked;
  run('UPDATE messages SET stats_json = ? WHERE id = ?', JSON.stringify(stats), messageId);
  return checked;
}
