import { randomUUID } from 'node:crypto';
import type { ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { all, run, type ProviderRow, type StudioOutputRow } from '../core/db.ts';
import { friendlyError } from '../core/http.ts';
import { settingsFor } from '../models/model-settings.ts';
import { listModels } from '../models/providers.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { estTokens } from './context.ts';
import { readable, type Source } from './notebooks.ts';
import { fileBudget } from './projects.ts';
import { Params, apiParams } from './schema.ts';
import { cutOff, streamRound } from './stream.ts';

// Studio: things made from a notebook's ticked sources in one model call (key points now; flashcards, quizzes,
// reports later). Every kind is a request plus the JSON shape the answer must have; the pipeline is shared: the
// sources (cut to the model's budget) → one call → check the shape → up to two more tries, told what was wrong → save.
const MAX_TRIES = 3;
const RETRY_MS = Number(process.env.STUDIO_RETRY_MS ?? 1500); // wait before trying again after an error, times the try
const MIN_ROOM = 200; // tokens: less room left than this and a source is left out rather than sent as a scrap

interface Kind {
  label: string;
  ask: string;
  shape: z.ZodType<{ title: string }>;
  example: string;
}
export const KINDS: Record<string, Kind> = {
  keypoints: {
    label: 'Key points',
    ask: 'List the key points of these sources: what a student must remember, most important first, 5 to 12 points of one or two sentences each.',
    shape: z.object({ title: z.string().trim().min(1).max(200), points: z.array(z.string().trim().min(1)).min(1).max(30) }),
    example: '{"title": "a short title for these sources", "points": ["first point", "second point"]}',
  },
};

// The sources as one text: whole while they fit `budget` tokens, then the next one cut short, then none. `used`
// says which went in and how much, for the output to show.
export function studioInput(docs: Source[], budget: number) {
  let left = budget;
  const parts: string[] = [];
  const used: { id: string; name: string; part: 'all' | 'part' | 'none' }[] = [];
  for (const s of docs) {
    const text = s.text ?? '';
    const t = estTokens(text);
    if (left < MIN_ROOM) {
      used.push({ id: s.id, name: s.name, part: 'none' });
      continue;
    }
    const cut = t > left ? text.slice(0, Math.floor((text.length * left) / t)) : text;
    parts.push(`--- Source: ${s.name} ---\n${cut}`);
    used.push({ id: s.id, name: s.name, part: cut === text ? 'all' : 'part' });
    left -= estTokens(cut);
  }
  return { text: parts.join('\n\n'), used };
}

// The model's answer as the kind's JSON: fences and words around the object are ignored; anything else is an error
// the next try is told about.
export function parseShape<T>(raw: string, shape: z.ZodType<T>): { ok: true; value: T } | { ok: false; error: string } {
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a < 0 || b < a) return { ok: false, error: 'there is no JSON object in it' };
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(a, b + 1));
  } catch (err) {
    return { ok: false, error: `it is not valid JSON (${(err as Error).message})` };
  }
  const r = shape.safeParse(data);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, error: `it does not have the right shape: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'the object'}: ${i.message}`).join('; ')}` };
}

const running = new Map<string, AbortController>();
export const stopStudio = (id: string) => running.get(id)?.abort();

// A server stopped mid-way leaves rows marked running that nothing will finish.
run("UPDATE studio_outputs SET status = 'error', error = 'Stopped: the app was restarted while this was being made.' WHERE status = 'running'");

export type StudioView = ReturnType<typeof studioOutputs>[number];
export const studioOutputs = (notebookId: string) =>
  all<StudioOutputRow>('SELECT * FROM studio_outputs WHERE notebook_id = ? ORDER BY created_at DESC', notebookId).map(({ content, sources, ...o }) => ({
    ...o,
    content: content ? JSON.parse(content) : null,
    sources: JSON.parse(sources) as ReturnType<typeof studioInput>['used'],
  }));

// Starts making one output in the background; the row says how it went (running → done or error).
export function startStudio(notebookId: string, kind: string, provider: ProviderRow, model: string) {
  const id = randomUUID();
  const now = Date.now();
  run(
    "INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, created_at, updated_at) VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?)",
    id, notebookId, kind, KINDS[kind].label, provider.id, model, now, now,
  );
  const ac = new AbortController();
  running.set(id, ac);
  void make(id, notebookId, KINDS[kind], provider, model, ac.signal).finally(() => running.delete(id));
  return id;
}

async function make(id: string, notebookId: string, kind: Kind, provider: ProviderRow, model: string, signal: AbortSignal) {
  const fail = (error: string) => run("UPDATE studio_outputs SET status = 'error', error = ?, updated_at = ? WHERE id = ?", error, Date.now(), id);
  const docs = readable(notebookId);
  if (!docs.length) return fail('No source is ticked: tick the sources to use, then try again.');
  const info = (await listModels(provider).catch(() => [])).find((i) => i.id === model);
  const input = studioInput(docs, fileBudget(info));
  run('UPDATE studio_outputs SET sources = ? WHERE id = ?', JSON.stringify(input.used), id);
  const base: ChatCompletionMessageParam[] = [
    {
      role: 'system',
      content: `You make study material from the user's documents. Use only what the sources say, in the language of the sources. Reply with one JSON object and nothing else, in this shape:\n${kind.example}`,
    },
    { role: 'user', content: `${kind.ask}\n\n${input.text}` },
  ];
  const params = apiParams(Params.parse(settingsFor(provider.id, model).params), provider);
  let messages = base;
  let tokens = 0;
  let error = '';
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    run('UPDATE studio_outputs SET tries = ?, updated_at = ? WHERE id = ?', tries, Date.now(), id);
    const splitter = new ThinkSplitter();
    let text = '';
    try {
      const body = { model, messages, stream: true, stream_options: { include_usage: true }, ...params } as ChatCompletionCreateParamsStreaming;
      const r = await streamRound(provider, body, signal, () => {}, (c) => (text += splitter.push(c).content));
      text += splitter.flush().content;
      tokens += (r.usage?.prompt_tokens ?? 0) + (r.usage?.completion_tokens ?? 0);
      run('UPDATE studio_outputs SET tokens = ? WHERE id = ?', tokens || null, id);
      const cut = cutOff(r);
      if (cut) {
        // half a JSON object is no use: ask again from the start rather than to carry on
        error = cut === 'length' ? 'the answer was cut off at the output limit' : cut === 'dropped' ? `${provider.name} closed the connection mid-answer` : 'the answer was blocked by a content filter';
        messages = base;
        continue;
      }
      const p = parseShape(text, kind.shape);
      if (p.ok) {
        run("UPDATE studio_outputs SET status = 'done', title = ?, content = ?, error = NULL, updated_at = ? WHERE id = ?", p.value.title, JSON.stringify(p.value), Date.now(), id);
        return;
      }
      error = `the answer could not be used: ${p.error}`;
      messages = [...base, { role: 'assistant', content: text.slice(0, 4000) }, { role: 'user', content: `That answer cannot be used: ${p.error}. Reply again with only the JSON object, in this shape:\n${kind.example}` }];
    } catch (err) {
      if (signal.aborted) return; // deleted while being made
      error = friendlyError(err, provider.name);
      messages = base;
      if (tries < MAX_TRIES) await new Promise((r) => setTimeout(r, RETRY_MS * tries)); // a busy model (503) may answer a little later
    }
  }
  fail(`Failed after ${MAX_TRIES} tries: ${error}.`);
}
