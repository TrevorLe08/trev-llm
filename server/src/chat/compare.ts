import { randomUUID } from 'node:crypto';
import type { ChatCompletionContentPart, ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { all, get, run, type ProviderRow, type StudioOutputRow } from '../core/db.ts';
import { friendlyError, HttpError, transient } from '../core/http.ts';
import { settingsFor } from '../models/model-settings.ts';
import { effortParams, getProvider, listModels } from '../models/providers.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { ensureIndexed, sourceChunks, type Passage } from '../rag/chunks.ts';
import { hybridSearch } from '../rag/embed.ts';
import { estTokens } from './context.ts';
import { figurePages, pagePictures } from './figure-pages.ts';
import { addNote, notebookSources, readable, type Source } from './notebooks.ts';
import { checkPaidRequest } from './paid-guard.ts';
import { assertMayUse } from './privacy.ts';
import { Params, apiParams } from './schema.ts';
import { cutOff, streamRound } from './stream.ts';
import { convOf, parseShape, running, STUDIO_SYSTEM, verifyCites } from './studio.ts';
import { freshSummaries } from './summaries.ts';
import { PLAIN_WORDS } from './ui-blocks.ts';

// Compare table (Studio kind "compare", in the style of Elicit): one row per source, one column per question the person
// writes. Each source is read in a call of its own (about ROW_ROOM tokens: its passages nearest each question), so a
// small local model can do it and one failed row spoils nothing else. Every value carries a quote checked against its
// source. A few rows are made first (TRIAL); the rest when asked (Run all). A new or changed column is asked only of the
// rows already done, a new source only for its row.
export const MAX_ROWS = 20;
const TRIAL = 3;
const ROW_ROOM = 4000; // tokens of one source sent with its questions
const SUGGEST_ROOM = 6000; // tokens of all the sources read to suggest columns
const MAX_TRIES = 3; // as studio.ts: an outage costs nothing
const MAX_PAID = 2; // answers the model wrote that could not be used
const RETRY_MS = Number(process.env.STUDIO_RETRY_MS ?? 1500);
const MAX_VALUE = 1500; // characters of one cell

export interface CompareCell {
  value: string; // '' = the source does not say
  source: string;
  quote: string;
  verified: boolean;
  page: number | null;
  picture?: boolean; // read off the picture of `page` (a table, a chart), its words not in the text: for the person to check
  attachment_id?: string;
  start?: number;
  length?: number;
}
export interface CompareRow {
  sourceId: string;
  name: string;
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
  cells: Record<string, CompareCell>; // by column id
}
// N2: one column's checked answers sorted into groups by the model; each group names its rows, never new quotes.
export type GroupKind = 'agree' | 'differ' | 'scope' | 'single';
export interface Reconciled {
  groups: { kind: GroupKind; rows: string[]; reason: string }[]; // rows: source ids
}
export interface Compare {
  title: string;
  question: string;
  columns: { id: string; name: string }[];
  rows: CompareRow[];
  reconcile?: Record<string, Reconciled>; // by column id; dropped when an answer in that column changes
}

const ColumnName = z.string().trim().min(1).max(300);
export const CompareStart = z.object({
  question: z.string().trim().max(2000).default(''),
  columns: z.array(ColumnName).min(2).max(8),
  sources: z.array(z.string().min(1)).max(500).optional(),
  language: z.string().trim().min(1).max(40).optional(),
  thinking: z.enum(['none', 'low', 'medium', 'high']).optional(),
});
export const CompareAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('all') }), // the rows not made yet, and the ones that failed
  z.object({ action: z.literal('row'), sourceId: z.string().min(1) }), // one row again, every column
  z.object({ action: z.literal('columns'), columns: z.array(z.object({ id: z.string().max(40).optional(), name: ColumnName })).min(2).max(8) }),
  z.object({ action: z.literal('add'), sources: z.array(z.string().min(1)).min(1).max(MAX_ROWS) }),
]);
type Options = { topic?: string; sources?: string[]; language?: string; thinking?: 'none' | 'low' | 'medium' | 'high' };
type Job = { sourceId: string; cols?: string[] }; // cols: only these columns (a row already done); none = all
export type Usage = { prompt_tokens?: number; cached?: number; completion_tokens?: number };

const newId = () => randomUUID().slice(0, 8);
const tryContentOf = (id: string) => {
  const row = get<{ content: string | null }>('SELECT content FROM studio_outputs WHERE id = ?', id);
  return row?.content ? (JSON.parse(row.content) as Compare) : null;
};
const contentOf = (id: string) => tryContentOf(id)!;
const save = (id: string, c: Compare) => run('UPDATE studio_outputs SET content = ?, updated_at = ? WHERE id = ?', JSON.stringify(c), Date.now(), id);
// stale: the columns whose answers changed, so their groups no longer hold
function saveRow(id: string, r: CompareRow, stale: string[] = []) {
  const c = tryContentOf(id);
  if (!c) return;
  const i = c.rows.findIndex((x) => x.sourceId === r.sourceId);
  if (i < 0) return; // taken out meanwhile
  c.rows[i] = r;
  for (const col of stale) delete c.reconcile?.[col];
  save(id, c);
}
export const addUsage = (id: string, u?: Usage) =>
  run(
    'UPDATE studio_outputs SET tokens = COALESCE(tokens, 0) + ?, input_tokens = COALESCE(input_tokens, 0) + ?, cached_tokens = COALESCE(cached_tokens, 0) + ?, output_tokens = COALESCE(output_tokens, 0) + ? WHERE id = ?',
    (u?.prompt_tokens ?? 0) + (u?.completion_tokens ?? 0),
    u?.prompt_tokens ?? 0,
    u?.cached ?? 0,
    u?.completion_tokens ?? 0,
    id,
  );

export async function paramsFor(provider: ProviderRow, model: string, thinking: Options['thinking']) {
  const info = (await listModels(provider).catch(() => [])).find((i) => i.id === model);
  return { ...apiParams({ ...Params.parse(settingsFor(provider.id, model).params), json_schema: undefined }, provider), ...effortParams(info, thinking ?? 'low', provider.kind) };
}

// One request whose answer must have `shape`, tried again as studio.ts make() does: an outage up to MAX_TRIES times, an
// answer that cannot be used MAX_PAID times (told what was wrong). Throws the last error.
export async function askJson<T>(
  provider: ProviderRow,
  model: string,
  params: object,
  base: ChatCompletionMessageParam[],
  shape: z.ZodType<T>,
  example: string,
  signal: AbortSignal,
  use: Parameters<typeof streamRound>[5],
  onUsage: (u?: Usage) => void,
): Promise<T> {
  let messages = base;
  let error = '';
  let paid = 0;
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const splitter = new ThinkSplitter();
    let text = '';
    try {
      const body = { model, messages, stream: true, stream_options: { include_usage: true }, ...params } as ChatCompletionCreateParamsStreaming;
      const r = await streamRound(provider, body, signal, () => {}, (c) => (text += splitter.push(c).content), use);
      text += splitter.flush().content;
      onUsage(r.usage);
      const cut = cutOff(r);
      if (cut) {
        error = cut === 'length' ? 'the answer was cut off at the output limit' : cut === 'dropped' ? `${provider.name} stopped sending the answer midway` : 'the answer was blocked by a content filter';
        messages = base;
        if (++paid >= MAX_PAID) break;
        continue;
      }
      const p = parseShape(text, shape);
      if (p.ok) return p.value;
      error = `the answer could not be used: ${p.error}`;
      messages = [...base, { role: 'assistant', content: text.slice(0, 4000) }, { role: 'user', content: `That answer cannot be used: ${p.error}. Reply again with only the JSON object, in this shape:\n${example}` }];
      if (++paid >= MAX_PAID) break;
    } catch (err) {
      if (signal.aborted) throw err;
      error = friendlyError(err, provider.name);
      messages = base;
      if (!transient(err)) break;
      if (tries < MAX_TRIES) await new Promise((r) => setTimeout(r, RETRY_MS * tries));
    }
  }
  throw new Error(error);
}

// What one row's call reads: the whole source while it fits ROW_ROOM, else for each column its best passages in an equal
// share of it (each passage once), in reading order.
export async function rowText(doc: Source, cols: { name: string }[]) {
  const text = doc.text ?? '';
  if (estTokens(text) <= ROW_ROOM) return `--- Source: ${doc.name} ---\n${text}`;
  await ensureIndexed([doc.id]);
  const room = ROW_ROOM / cols.length;
  const picked = new Map<number, Passage | ReturnType<typeof sourceChunks>[number]>();
  for (const c of cols) {
    let left = room;
    for (const p of await hybridSearch(c.name, [doc.id], 20)) {
      const t = estTokens(p.text);
      if (t > left || picked.has(p.start)) continue;
      picked.set(p.start, p);
      left -= t;
    }
  }
  if (!picked.size) {
    // nothing matched any column: the start of the source, rather than nothing
    let left = ROW_ROOM;
    for (const p of sourceChunks(doc.id)) if ((left -= estTokens(p.text)) >= 0) picked.set(p.start, p);
  }
  const parts = [...picked.values()].sort((a, b) => a.start - b.start).map((p) => `${p.page ? `[page ${p.page}] ` : ''}${p.text}`);
  return `--- Source: ${doc.name} ---\n[Excerpts of this source, in order: the rest is left out.]\n${parts.join('\n\n')}`;
}

const CELLS_EXAMPLE = '{"cells": [{"col": 1, "value": "the answer", "quote": "words copied exactly from the source"}]}';
const Cells = z.object({
  cells: z
    .array(
      z.object({
        col: z.coerce.number().int(),
        value: z.string().nullish().transform((v) => (v ?? '').trim().slice(0, MAX_VALUE)),
        quote: z.string().nullish().transform((v) => (v ?? '').trim()),
        page: z.coerce.number().int().nullish().catch(null), // only asked for with pictures of pages
      }),
    )
    .max(40),
});
// A value is one line of a table cell (also in the note's Markdown table, which cannot hold a code block or $$…$$): the
// app draws its `code` and $…$ maths (client Rich), as in the other Studio views.
const CELL_FORMAT =
  'A value is one line of Markdown: `backticks` around code (a name or keyword from code, a short line of code; never a code block); maths in LaTeX inside $…$, never bare text: ' +
  '$f = 2 \\times 10^{9}\\,\\text{Hz}$, $T_0 = 0.5\\,\\text{ns}$, $2^{n}$, not 2 x 10^9 Hz, T₀ or 2^n (use {,} for decimal commas when writing in a language that uses them); inside the JSON every backslash is doubled. ' +
  PLAIN_WORDS +
  ' "quote" stays plain words copied from the source. ';
export const rowAsk = (question: string, cols: { name: string }[], language?: string) =>
  `${question ? `The research question: ${question}\n` : ''}Answer each question below from this one source only:\n${cols.map((c, i) => `${i + 1}. ${c.name}`).join('\n')}\n` +
  'For each give "col": its number; "value": the answer as the source gives it, in a few words or one or two sentences, with its numbers and conditions ("" when the source does not say it: never guess or add what you know); ' +
  '"quote": 10 to 40 words copied exactly from the source that back the value ("" when the value is ""). ' +
  CELL_FORMAT +
  `Write the values in ${language ?? 'the language of the source'}; the quotes stay in the source's own words. Reply with one JSON object and nothing else, in this shape:\n${CELLS_EXAMPLE}`;

const PICTURES_ASK =
  'The pictures are pages of this source with its tables and figures. Read a number of a table from its picture (the right row and column, with the unit and what the column says), since the text above loses the columns; read a chart only as exactly as its labels or axis allow, and say "about" when it is an estimate. ' +
  'When the answer comes from a picture, also give "page": that page\'s number, as in {"col": 1, "value": "…", "quote": "…", "page": 5}, and as "quote" the caption or the row\'s words as the text has them, or "" when the text has none.';

// One source's answers to `cols`, each quote checked against that source.
async function fillRow(doc: Source, question: string, cols: { id: string; name: string }[], o: Options, provider: ProviderRow, model: string, params: object, signal: AbortSignal, use: Parameters<typeof streamRound>[5], onUsage: (u?: Usage) => void) {
  const text = `${await rowText(doc, cols)}\n\n---\n\n${rowAsk(question, cols, o.language)}`;
  const ask = (content: string | ChatCompletionContentPart[]) =>
    askJson(provider, model, params, [{ role: 'system', content: STUDIO_SYSTEM }, { role: 'user', content }], Cells, CELLS_EXAMPLE, signal, use, onUsage);
  const vision = (await listModels(provider).catch(() => [])).find((i) => i.id === model)?.vision;
  // a page that cannot be drawn: the row is read from the text, as before
  let pages = vision === false ? [] : await figurePages(doc, cols.map((c) => c.name)).catch(() => []);
  const pictures = pages.length ? await pagePictures(doc.id, pages).catch(() => []) : [];
  if (!pictures.length) pages = [];
  let v: z.infer<typeof Cells>;
  try {
    v = await ask(pages.length ? [...pictures.flatMap((p, i) => [{ type: 'text' as const, text: `Page ${pages[i]} of ${doc.name}:` }, p]), { type: 'text', text: `${text}\n\n${PICTURES_ASK}` }] : text);
  } catch (err) {
    if (signal.aborted || !pages.length || vision) throw err;
    pages = []; // not known to see pictures, and it seems it does not
    v = await ask(text);
  }
  const cells: Record<string, CompareCell> = {};
  for (const [i, c] of cols.entries()) {
    const a = v.cells.find((x) => x.col === i + 1); // a number the model made up is left out
    const value = a?.value ?? '';
    const quote = value ? (a?.quote ?? '') : '';
    const [checked] = quote ? await verifyCites([doc], [{ source: doc.name, quote }]) : [{ source: doc.name, quote, verified: false, page: null }];
    const off = value && !checked.verified && a?.page && pages.includes(a.page) ? { page: a.page, picture: true } : null;
    cells[c.id] = { ...checked, ...off, value };
  }
  return cells;
}

// Reads the rows of `jobs` one after another in the background; each is saved as soon as it is read. Deleting the item
// stops it (stopStudio).
function launch(id: string, jobs: Job[]) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id)!;
  if (!jobs.length) return;
  const provider = getProvider(row.provider_id); // gone: 404, and the table stays as it was
  assertMayUse(provider, convOf(row.conversation_id));
  checkPaidRequest(provider, { kind: 'studio', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
  const c = contentOf(id);
  for (const r of c.rows) if (jobs.some((j) => j.sourceId === r.sourceId) && r.status !== 'done') r.status = 'pending';
  save(id, c);
  run("UPDATE studio_outputs SET status = 'running', error = NULL, progress = '', updated_at = ? WHERE id = ?", Date.now(), id);
  const ac = new AbortController();
  running.set(id, ac);
  void work(id, row, provider, jobs, ac.signal)
    .catch((err) => {
      if (!ac.signal.aborted) run("UPDATE studio_outputs SET status = 'error', error = ?, updated_at = ? WHERE id = ?", err instanceof Error ? err.message : String(err), Date.now(), id);
    })
    .finally(() => running.delete(id));
}

async function work(id: string, row: StudioOutputRow, provider: ProviderRow, jobs: Job[], signal: AbortSignal) {
  const o = JSON.parse(row.options) as Options;
  const use = { kind: 'studio' as const, notebookId: row.notebook_id, conversationId: row.conversation_id, explicit: true, bypassScope: id };
  let params: object = {};
  try {
    params = await paramsFor(provider, row.model, o.thinking);
  } catch {
    // its settings could not be read: the defaults
  }
  for (const [i, job] of jobs.entries()) {
    if (signal.aborted) return;
    const c = tryContentOf(id);
    if (!c) return;
    const r = c.rows.find((x) => x.sourceId === job.sourceId);
    if (!r) continue;
    const cols = c.columns.filter((col) => !job.cols || job.cols.includes(col.id));
    run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Reading ${r.name} (${i + 1}/${jobs.length})`, Date.now(), id);
    saveRow(id, { ...r, status: 'running' });
    const doc = notebookSources(row.notebook_id).find((s) => s.id === r.sourceId && s.text !== null);
    try {
      if (!doc) throw new Error('This source is no longer in the notebook.');
      const cells = await fillRow(doc, c.question, cols, o, provider, row.model, params, signal, use, (u) => addUsage(id, u));
      const { error: _e, ...rest } = r;
      // the columns as they are now: one taken out while this row was read is not put back
      const latest = tryContentOf(id);
      if (!latest) return;
      const now = new Set(latest.columns.map((col) => col.id));
      saveRow(id, { ...rest, status: 'done', cells: Object.fromEntries(Object.entries({ ...r.cells, ...cells }).filter(([k]) => now.has(k))) }, cols.map((col) => col.id));
    } catch (err) {
      if (signal.aborted) return;
      saveRow(id, { ...r, status: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }
  run("UPDATE studio_outputs SET status = 'done', progress = '', updated_at = ? WHERE id = ?", Date.now(), id);
}

// A short look at each source, `room` tokens in all: its first summary level when it has one, else its beginning.
export function lookAt(docs: Source[], room: number) {
  const each = Math.floor(room / docs.length);
  return docs.map((s) => {
    const text = s.text ?? '';
    const sums = freshSummaries(s.id, text.length)?.filter((r) => r.level === 0);
    const body = sums?.length ? `[Summary written by AI]\n${sums.map((r) => r.text).join('\n')}` : text;
    const t = estTokens(body);
    return `--- Source: ${s.name} ---\n${t > each ? body.slice(0, Math.floor((body.length * each) / t)) : body}`;
  });
}

export const pickDocs = (notebookId: string, ids?: string[]) => (ids?.length ? notebookSources(notebookId).filter((s) => ids.includes(s.id) && s.text !== null) : readable(notebookId));

// Starts a table: its rows from the sources picked (the ticked ones when none), the first TRIAL of them read now.
export function startCompare(notebookId: string, provider: ProviderRow, model: string, input: z.infer<typeof CompareStart>, conversationId: string | null = null) {
  const docs = pickDocs(notebookId, input.sources);
  if (!docs.length) throw new HttpError(400, input.sources?.length ? 'None of the chosen sources has text to read.' : 'No source is ticked: tick the sources to compare, then try again.');
  if (docs.length > MAX_ROWS) throw new HttpError(400, `A compare table takes at most ${MAX_ROWS} sources: ${docs.length} are picked.`);
  const id = randomUUID();
  const now = Date.now();
  const content: Compare = {
    title: input.question ? input.question.slice(0, 120) : 'Compare table',
    question: input.question,
    columns: input.columns.map((name) => ({ id: newId(), name })),
    rows: docs.map((s) => ({ sourceId: s.id, name: s.name, status: 'pending', cells: {} })),
  };
  const options: Options = { topic: input.question || undefined, sources: docs.map((s) => s.id), language: input.language, thinking: input.thinking };
  const used = docs.map((s) => ({ id: s.id, name: s.name, part: estTokens(s.text ?? '') <= ROW_ROOM ? 'all' : 'part' }));
  run(
    "INSERT INTO studio_outputs (id, notebook_id, kind, title, status, content, provider_id, model, options, sources, conversation_id, created_at, updated_at) VALUES (?, ?, 'compare', ?, 'done', ?, ?, ?, ?, ?, ?, ?, ?)",
    id, notebookId, content.title, JSON.stringify(content), provider.id, model, JSON.stringify(options), JSON.stringify(used), conversationId, now, now,
  );
  launch(id, content.rows.slice(0, TRIAL).map((r) => ({ sourceId: r.sourceId })));
  return id;
}

// Run all, one row again, the columns changed, or sources added.
export function compareAction(id: string, a: z.infer<typeof CompareAction>) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row || row.kind !== 'compare' || !row.content) throw new HttpError(404, 'Compare table not found');
  if (running.has(id)) throw new HttpError(409, 'Rows are being read now: wait for them, or delete the table to stop it.');
  const c = JSON.parse(row.content) as Compare;
  if (a.action === 'all') {
    const jobs = c.rows.filter((r) => r.status !== 'done').map((r) => ({ sourceId: r.sourceId }));
    if (!jobs.length) throw new HttpError(400, 'Every row is read already.');
    return launch(id, jobs);
  }
  if (a.action === 'row') {
    if (!c.rows.some((r) => r.sourceId === a.sourceId)) throw new HttpError(404, 'No such row');
    return launch(id, [{ sourceId: a.sourceId }]);
  }
  if (a.action === 'add') {
    const docs = pickDocs(row.notebook_id, a.sources).filter((s) => !c.rows.some((r) => r.sourceId === s.id));
    if (!docs.length) throw new HttpError(400, 'Those sources are in the table already, or have no text to read.');
    if (c.rows.length + docs.length > MAX_ROWS) throw new HttpError(400, `A compare table takes at most ${MAX_ROWS} sources.`);
    c.rows.push(...docs.map((s): CompareRow => ({ sourceId: s.id, name: s.name, status: 'pending', cells: {} })));
    const used = JSON.parse(row.sources) as { id: string }[];
    run('UPDATE studio_outputs SET sources = ? WHERE id = ?', JSON.stringify([...used, ...docs.map((s) => ({ id: s.id, name: s.name, part: estTokens(s.text ?? '') <= ROW_ROOM ? 'all' : 'part' }))]), id);
    save(id, c);
    return launch(id, docs.map((s) => ({ sourceId: s.id })));
  }
  // columns: one kept as it was keeps its cells; a new one, or one whose words changed, is asked of the rows done
  const old = new Map(c.columns.map((col) => [col.id, col.name]));
  c.columns = a.columns.map((col) => (col.id && old.get(col.id) === col.name ? { id: col.id, name: col.name } : { id: newId(), name: col.name }));
  const fresh = c.columns.filter((col) => !old.has(col.id)).map((col) => col.id);
  const keep = new Set(c.columns.map((col) => col.id));
  for (const r of c.rows) r.cells = Object.fromEntries(Object.entries(r.cells).filter(([k]) => keep.has(k)));
  if (c.reconcile) c.reconcile = Object.fromEntries(Object.entries(c.reconcile).filter(([k]) => keep.has(k)));
  save(id, c);
  if (fresh.length) launch(id, c.rows.filter((r) => r.status === 'done').map((r) => ({ sourceId: r.sourceId, cols: fresh })));
}

// Columns to start from: one cheap call reading the research question and a short look at each source (its first
// summary level when it has one, else its beginning).
export async function suggestColumns(notebookId: string, provider: ProviderRow, model: string, question: string, sources: string[] | undefined, signal: AbortSignal) {
  const docs = pickDocs(notebookId, sources).slice(0, MAX_ROWS);
  if (!docs.length) throw new HttpError(400, 'Pick at least one source with text.');
  const look = lookAt(docs, SUGGEST_ROOM);
  const example = '{"columns": ["a question to ask each source", "..."]}';
  const base: ChatCompletionMessageParam[] = [
    { role: 'system', content: STUDIO_SYSTEM },
    {
      role: 'user',
      content:
        `${look.join('\n\n')}\n\n---\n\n${question ? `The research question: ${question}\n` : ''}These sources will be compared in a table: one row per source, one column per question asked of each. ` +
        'Suggest 4 to 6 columns: short questions (at most 12 words) that most of these sources answer and that show how they agree or differ (for a study: its method, sample, main finding, limits). ' +
        `Write them in the language of the research question, or of the sources when there is none. Reply with one JSON object and nothing else, in this shape:\n${example}`,
    },
  ];
  const shape = z.object({ columns: z.array(ColumnName).min(2).max(8) });
  try {
    const v = await askJson(provider, model, await paramsFor(provider, model, 'low'), base, shape, example, signal, { kind: 'studio', notebookId, explicit: true }, () => {});
    return v.columns;
  } catch (err) {
    throw new HttpError(signal.aborted ? 499 : 502, signal.aborted ? 'Stopped' : (err as Error).message);
  }
}

// Research questions these sources can answer, for the research report dialog: a short look at each (QUESTIONS_ROOM
// tokens in all, half what columns read: a question needs only what the sources are about).
const QUESTIONS_ROOM = 3000;
export async function suggestQuestions(notebookId: string, provider: ProviderRow, model: string, sources: string[] | undefined, signal: AbortSignal) {
  const docs = pickDocs(notebookId, sources).slice(0, MAX_ROWS);
  if (!docs.length) throw new HttpError(400, 'Pick at least one source with text.');
  const example = '{"questions": ["a research question", "..."]}';
  const base: ChatCompletionMessageParam[] = [
    { role: 'system', content: STUDIO_SYSTEM },
    {
      role: 'user',
      content:
        `${lookAt(docs, QUESTIONS_ROOM).join('\n\n')}\n\n---\n\nSuggest 3 research questions a report could answer from these sources: each one sentence (at most 20 words), ` +
        'each about a different side of them (what they explain, how they compare or disagree, what a learner must know first), answerable from what they say. ' +
        `Write them in the language of the sources. Reply with one JSON object and nothing else, in this shape:\n${example}`,
    },
  ];
  const shape = z.object({ questions: z.array(z.string().trim().min(1).max(300)).min(1).max(5) });
  try {
    const v = await askJson(provider, model, await paramsFor(provider, model, 'low'), base, shape, example, signal, { kind: 'studio', notebookId, explicit: true }, () => {});
    return v.questions.slice(0, 3);
  } catch (err) {
    throw new HttpError(signal.aborted ? 499 : 502, signal.aborted ? 'Stopped' : (err as Error).message);
  }
}

// The table as a note (not ticked, so chats do not read it as a source), with [n] after each checked value and the list
// of Sources the note editor links (client lib/note-citations.ts): "- [1] file.pdf, page 3".
// N2: one column's answers sorted into groups (agree, differ, differ in conditions or scope, said by one source only), in
// one call that reads only that column's checked answers and their quotes, never the sources again. The model may only
// point at rows: a row number it made up is dropped. Answered once saved.
const GROUP_KINDS = ['agree', 'differ', 'scope', 'single'] as const;
const GROUPS_EXAMPLE = '{"groups": [{"kind": "agree", "rows": [1, 3], "reason": "one sentence on what they share"}]}';
export async function reconcileColumn(id: string, colId: string, signal: AbortSignal) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row || row.kind !== 'compare' || !row.content) throw new HttpError(404, 'Compare table not found');
  if (running.has(id)) throw new HttpError(409, 'Rows are being read now: wait for them, or delete the table to stop it.');
  const c = JSON.parse(row.content) as Compare;
  const col = c.columns.find((x) => x.id === colId);
  if (!col) throw new HttpError(404, 'No such column');
  // only checked answers: one whose passage was not found proves nothing either way
  const answers = c.rows.flatMap((r) => (r.status === 'done' && r.cells[colId]?.value && r.cells[colId].verified ? [{ r, cell: r.cells[colId] }] : []));
  if (answers.length < 2) throw new HttpError(400, 'This column needs at least 2 checked answers to compare.');
  const provider = getProvider(row.provider_id);
  assertMayUse(provider, convOf(row.conversation_id));
  checkPaidRequest(provider, { kind: 'studio', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
  const o = JSON.parse(row.options) as Options;
  const base: ChatCompletionMessageParam[] = [
    { role: 'system', content: STUDIO_SYSTEM },
    {
      role: 'user',
      content:
        `${c.question ? `The research question: ${c.question}\n` : ''}How sources answered the question "${col.name}", each with the passage it rests on:\n\n` +
        answers.map(({ r, cell }, i) => `Row ${i + 1} (${r.name}): ${cell.value}\nPassage: "${cell.quote}"`).join('\n\n') +
        '\n\n---\n\nSort the rows into groups: "agree" (they say the same), "differ" (they say different or opposite things), "scope" (they seem to differ but answer under different conditions, samples, times or definitions), "single" (said by one row only, nothing to compare with). ' +
        'Every row goes in exactly one group; a group of "agree", "differ" or "scope" has at least 2 rows. Judge only from these answers and passages: do not add facts or quotes. ' +
        `"reason": one sentence saying what they share or how they differ. Write the reasons in ${o.language ?? 'the language of the answers'}. Reply with one JSON object and nothing else, in this shape:\n${GROUPS_EXAMPLE}`,
    },
  ];
  const shape = z.object({ groups: z.array(z.object({ kind: z.enum(GROUP_KINDS), rows: z.array(z.coerce.number().int()).min(1).max(MAX_ROWS), reason: z.string().trim().min(1).max(600) })).min(1).max(MAX_ROWS) });
  const ac = new AbortController();
  signal.addEventListener('abort', () => ac.abort());
  running.set(id, ac); // deleting the table meanwhile stops it (stopStudio)
  try {
    const use = { kind: 'studio' as const, notebookId: row.notebook_id, conversationId: row.conversation_id, explicit: true, bypassScope: id };
    const v = await askJson(provider, row.model, await paramsFor(provider, row.model, o.thinking), base, shape, GROUPS_EXAMPLE, ac.signal, use, (u) => addUsage(id, u));
    const seen = new Set<number>();
    const groups = v.groups
      .map((g) => ({ ...g, rows: g.rows.filter((n) => n >= 1 && n <= answers.length && !seen.has(n) && seen.add(n)) }))
      .filter((g) => g.rows.length)
      .map((g) => ({ kind: g.kind, reason: g.reason, rows: g.rows.map((n) => answers[n - 1].r.sourceId) }));
    const now = contentOf(id); // read again: nothing else changes it while this holds `running`, but the rows' cells are its own
    now.reconcile = { ...now.reconcile, [colId]: { groups } };
    save(id, now);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(ac.signal.aborted ? 499 : 502, ac.signal.aborted ? 'Stopped' : (err as Error).message);
  } finally {
    running.delete(id);
  }
}

// [n] for a checked passage, one number per source and page, and the Sources list of a note (client lib/note-citations.ts).
export function citeRefs() {
  const refs: string[] = [];
  return {
    ref: (c: { source: string; page: number | null }) => {
      const line = `${c.source}${c.page ? `, page ${c.page}` : ''}`;
      return ` [${refs.indexOf(line) + 1 || refs.push(line)}]`;
    },
    list: () => (refs.length ? `\n## Sources\n\n${refs.map((l, i) => `- [${i + 1}] ${l}`).join('\n')}\n` : ''),
  };
}

export function compareMarkdown(c: Compare) {
  const { ref, list } = citeRefs();
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
  const head = `| Source | ${c.columns.map((col) => esc(col.name)).join(' | ')} |\n|---|${c.columns.map(() => '---').join('|')}|`;
  const rows = c.rows.map(
    (r) =>
      `| ${esc(r.name)} | ${c.columns
        .map((col) => {
          const cell = r.cells[col.id];
          if (!cell?.value) return r.status === 'done' ? '—' : '';
          return esc(cell.value) + (cell.verified ? ref(cell) : cell.picture ? ` (read from the picture of page ${cell.page}, not verified)` : ' (not verified)');
        })
        .join(' | ')} |`,
  );
  return `${c.question ? `**Research question:** ${esc(c.question)}\n\n` : ''}${head}\n${rows.join('\n')}\n${list()}`;
}

export function compareNote(id: string) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row || row.kind !== 'compare' || !row.content) throw new HttpError(404, 'Compare table not found');
  return addNote(row.notebook_id, row.title, compareMarkdown(JSON.parse(row.content) as Compare), false);
}

// A server stopped mid-way: studio.ts marked the item failed. A table keeps what it read; the row being read then fails.
for (const r of all<{ id: string; content: string }>("SELECT id, content FROM studio_outputs WHERE kind = 'compare' AND status = 'error' AND content IS NOT NULL")) {
  const c = JSON.parse(r.content) as Compare;
  for (const row of c.rows) if (row.status === 'running') Object.assign(row, { status: 'error', error: 'Stopped: the app was restarted while this was being read.' });
  run("UPDATE studio_outputs SET status = 'done', error = NULL, progress = '', content = ? WHERE id = ?", JSON.stringify(c), r.id);
}
