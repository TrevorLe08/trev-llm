import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import { all, get, run, type ProviderRow } from '../core/db.ts';
import { HttpError, friendlyError, transient } from '../core/http.ts';
import { settingsFor } from '../models/model-settings.ts';
import { getProvider } from '../models/providers.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { pageStarts } from '../routes/uploads.ts';
import { estTokens } from './context.ts';
import type { Source } from './notebooks.ts';
import { assertMayUse } from './privacy.ts';
import { Params, apiParams } from './schema.ts';
import { cutOff, streamRound } from './stream.ts';

// A source too big to send whole is summarised once, by a model, and the summaries are kept: its text is cut into
// sections (level 0), up to FAN_IN summaries are summarised again, and so on until one summary covers the whole source.
// Passages answer narrow questions; these answer "what is this about" (notebook chats in Overview mode, and Studio).
const SECTION = 6000; // tokens of a section
const SECTION_PAGES = 10; // pages of a section, at most
const FAN_IN = 15; // summaries one summary is made from, at most
export const MIN_SOURCE = 8000; // tokens: a smaller source fits whole and needs none
const OUT_TOKENS = 300; // a summary, for the estimate
const RETRIES = 2;
const RETRY_MS = Number(process.env.SUMMARY_RETRY_MS ?? 1500); // wait before trying again after an error, times the try

export interface Section {
  start: number; // in the source's text, end excluded
  end: number;
  pageFrom: number | null;
  pageTo: number | null;
}
export interface SummaryRow {
  attachment_id: string;
  level: number;
  idx: number;
  start: number;
  end: number;
  page_from: number | null;
  page_to: number | null;
  text: string;
}
interface JobRow {
  attachment_id: string;
  status: 'queued' | 'running' | 'done' | 'error';
  provider_id: string;
  model: string;
  text_len: number;
  tokens: number;
  error: string | null;
}

// The text cut into sections of about `target` tokens: at page boundaries when the source has pages (and never more than
// `maxPages` of them), else at line ends. A page or line bigger than a section is alone in one (a line is cut by
// characters). Sections with nothing but blanks are left out.
export function planSections(text: string, starts: number[] | null, target = SECTION, maxPages = SECTION_PAGES): Section[] {
  const out: Section[] = [];
  const add = (start: number, end: number, pageFrom: number | null = null, pageTo: number | null = null) => {
    if (text.slice(start, end).trim()) out.push({ start, end, pageFrom, pageTo });
  };
  let tokens = 0;
  if (starts?.length) {
    let first = 0;
    starts.forEach((at, i) => {
      const t = estTokens(text.slice(at, starts[i + 1] ?? text.length));
      if (i > first && (tokens + t > target || i - first >= maxPages)) {
        add(starts[first], at, first + 1, i);
        first = i;
        tokens = 0;
      }
      tokens += t;
    });
    add(starts[first], text.length, first + 1, starts.length);
    return out;
  }
  let start = 0;
  for (const m of text.matchAll(/[^\n]*\n|[^\n]+$/g)) {
    const at = m.index!;
    const t = estTokens(m[0]);
    if (t > target) {
      add(start, at);
      const step = Math.floor((m[0].length * target) / t);
      for (let p = at; p < at + m[0].length; p += step) add(p, Math.min(p + step, at + m[0].length));
      start = at + m[0].length;
      tokens = 0;
      continue;
    }
    if (at > start && tokens + t > target) {
      add(start, at);
      start = at;
      tokens = 0;
    }
    tokens += t;
  }
  add(start, text.length);
  return out;
}

// n summaries in groups of at most FAN_IN, as even as possible, as lists of positions.
export function groupsOf(n: number, size = FAN_IN) {
  const g = Math.ceil(n / size);
  let at = 0;
  return Array.from({ length: g }, (_, i) => {
    const k = Math.floor(n / g) + (i < n % g ? 1 : 0);
    const group = Array.from({ length: k }, (_, j) => at + j);
    at += k;
    return group;
  });
}

export const pagesLabel = (from: number | null, to: number | null) => (from === null ? '' : from === to ? `page ${from}` : `pages ${from}–${to}`);

const savedStarts = (id: string): number[] | null => {
  const r = get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', id);
  return r ? JSON.parse(r.starts) : null;
};
// The page view asks every few seconds while a job runs; cutting a multi-megabyte text each time would add up.
const plans = new Map<string, Section[]>();
const plan = (id: string, text: string) => {
  const key = `${id}:${text.length}`;
  return plans.get(key) ?? plans.set(key, planSections(text, savedStarts(id))).get(key)!;
};

// Summaries made from the text as it is now, and complete; the rows by level then position (the last is the whole
// source's). null: none, still being made, or stale.
export function freshSummaries(id: string, textLength: number): SummaryRow[] | null {
  if (!get("SELECT 1 FROM summary_jobs WHERE attachment_id = ? AND status = 'done' AND text_len = ?", id, textLength)) return null;
  return all<SummaryRow>('SELECT * FROM source_summaries WHERE attachment_id = ? ORDER BY level, idx', id);
}

export const ocrBusy = (id: string) => !!get("SELECT 1 FROM ocr_jobs WHERE attachment_id = ? AND status IN ('queued', 'running')", id);

// The sources that need summaries now: big, not a note, and no job that is running or has made fresh ones. A stale or
// failed job is made again.
export function needing(sources: Source[]) {
  return sources.filter((s) => {
    if (s.note || s.text === null || estTokens(s.text) <= MIN_SOURCE) return false;
    const j = get<JobRow>('SELECT * FROM summary_jobs WHERE attachment_id = ?', s.id);
    return !j || j.status === 'error' || (j.status === 'done' && j.text_len !== s.text.length);
  });
}

// What making the summaries of these sources would cost, roughly: every section goes in once, every summary goes in again
// at the level above.
export async function estimateSummaries(sources: Source[]) {
  const todo = needing(sources);
  let calls = 0;
  let inputTokens = 0;
  for (const s of todo) {
    await pageStarts(s.id); // for the pages
    let n = plan(s.id, s.text!).length;
    calls += n;
    inputTokens += estTokens(s.text!);
    while (n > 1) {
      inputTokens += n * OUT_TOKENS;
      n = groupsOf(n).length;
      calls += n;
    }
  }
  return { sources: todo.length, calls, inputTokens: Math.round(inputTokens), outputTokens: calls * OUT_TOKENS };
}

// Queues the sources that need summaries (a stale one starts over, a failed one goes on). Returns how many.
export async function queueSummaries(sources: Source[], provider: ProviderRow, model: string) {
  const busy = sources.find((s) => ocrBusy(s.id));
  if (busy) throw new HttpError(400, `${busy.name} is still being read (OCR): summarise it when that is done.`);
  const todo = needing(sources);
  for (const s of todo) {
    await pageStarts(s.id); // a PDF from before pages were kept gets its text rewritten here, before its length is noted
    const length = get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', s.id)?.text.length;
    if (length === undefined) continue;
    // a job that failed on the same text goes on from what it made (those calls were paid for); a changed text starts over
    if (get<{ text_len: number }>('SELECT text_len FROM summary_jobs WHERE attachment_id = ?', s.id)?.text_len !== length) run('DELETE FROM source_summaries WHERE attachment_id = ?', s.id);
    run("INSERT OR REPLACE INTO summary_jobs (attachment_id, status, provider_id, model, text_len, created_at, updated_at) VALUES (?, 'queued', ?, ?, ?, ?, ?)", s.id, provider.id, model, length, Date.now(), Date.now());
  }
  startSummaries();
  return todo.length;
}

// Where each source with a job stands, for the notebook page.
export function summaryStates(notebookId: string, sources: { id: string; text: string | null }[]) {
  const text = new Map(sources.map((s) => [s.id, s.text ?? '']));
  return new Map(
    all<JobRow & { done: number }>(
      `SELECT j.*, (SELECT count(*) FROM source_summaries s WHERE s.attachment_id = j.attachment_id AND s.level = 0) AS done
       FROM summary_jobs j WHERE j.attachment_id IN (SELECT attachment_id FROM notebook_sources WHERE notebook_id = ?)`,
      notebookId,
    ).map((j) => [j.attachment_id, { status: j.status, done: j.done, total: plan(j.attachment_id, text.get(j.attachment_id) ?? '').length, tokens: j.tokens, error: j.error, stale: j.text_len !== text.get(j.attachment_id)?.length }]),
  );
}

let running = false;

// Starts the queue if it is not running; call it after adding a job, and once at startup to resume the unfinished ones.
export function startSummaries() {
  if (running) return;
  running = true;
  void drain().catch((err) => console.error('Summary queue stopped:', err)); // a database error must not crash the server
}

async function drain() {
  try {
    for (;;) {
      const job = get<JobRow>("SELECT * FROM summary_jobs WHERE status IN ('queued', 'running') ORDER BY created_at LIMIT 1");
      if (!job) break;
      await runJob(job);
    }
  } finally {
    running = false; // no await since the last look at the queue, so a job added meanwhile starts a new drain; an error never leaves it stuck
  }
}

const LEVEL0 =
  'You summarise one section of a long document, so that the whole document can later be understood and compared without reading it. ' +
  'Write a faithful summary of 120 to 250 words in the language of the section. Say only what the section says: no outside knowledge, no opinions. ' +
  'Keep its key terms, definitions, numbers and names. Plain text, no headings, no preface.';
const REDUCE =
  'You are given summaries of consecutive parts of a long document. Write one summary of the whole of them, of 150 to 300 words, in the language of the summaries: ' +
  'the main ideas, in the order they come. Say only what the summaries say: no outside knowledge. Keep their key terms, definitions, numbers and names. Plain text, no headings, no preface.';

// One model call, tried again after an error up to RETRIES times; the tokens it used are added to the job.
async function summarise(job: JobRow, provider: ProviderRow, system: string, user: string) {
  const params = apiParams({ ...Params.parse(settingsFor(provider.id, job.model).params), json_schema: undefined }, provider);
  const body = { model: job.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], stream: true, stream_options: { include_usage: true }, ...params } as ChatCompletionCreateParamsStreaming;
  let error = '';
  for (let tries = 0; tries <= RETRIES; tries++) {
    if (tries) await new Promise((r) => setTimeout(r, RETRY_MS * tries)); // a busy model (503) may answer a little later
    assertMayUse(provider); // local-only mode may have been turned on since the job started: no further section goes out
    const splitter = new ThinkSplitter();
    let text = '';
    try {
      const r = await streamRound(provider, body, new AbortController().signal, () => {}, (c) => (text += splitter.push(c).content), { kind: 'summary', explicit: true });
      text += splitter.flush().content;
      run('UPDATE summary_jobs SET tokens = tokens + ? WHERE attachment_id = ?', (r.usage?.prompt_tokens ?? 0) + (r.usage?.completion_tokens ?? 0), job.attachment_id);
      const cut = cutOff(r);
      if (cut) error = cut === 'length' ? 'the answer was cut off at the output limit' : cut === 'dropped' ? `${provider.name} stopped sending the answer midway` : 'the answer was blocked by a content filter';
      else if (!text.trim()) error = 'the model answered nothing';
      else return text.trim();
    } catch (err) {
      error = friendlyError(err, provider.name);
      if (!transient(err)) throw err instanceof HttpError ? err : new Error(error);
    }
  }
  throw new Error(`Failed after ${RETRIES + 1} tries: ${error}.`);
}

async function runJob(job: JobRow) {
  const id = job.attachment_id;
  const set = (status: string, error: string | null = null) => run('UPDATE summary_jobs SET status = ?, error = ?, updated_at = ? WHERE attachment_id = ?', status, error, Date.now(), id);
  const store = (level: number, idx: number, start: number, end: number, from: number | null, to: number | null, text: string) =>
    run('INSERT OR REPLACE INTO source_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, level, idx, start, end, from, to, text);
  const stored = (level: number, idx: number) => !!get('SELECT 1 FROM source_summaries WHERE attachment_id = ? AND level = ? AND idx = ?', id, level, idx);
  // the text as the job started with it; undefined: the source is gone (the job went with it)
  const current = () => get<{ name: string; text: string }>('SELECT name, text FROM attachments WHERE id = ?', id);
  set('running');
  try {
    const provider = getProvider(job.provider_id);
    const check = () => {
      const a = current();
      if (a && a.text.length !== job.text_len) throw new Error('The source changed while it was being summarised.');
      return a;
    };
    const a = check();
    if (!a) return;
    const sections = plan(id, a.text);
    for (const [i, s] of sections.entries()) {
      if (stored(0, i)) continue;
      const now = check();
      if (!now) return;
      const pages = pagesLabel(s.pageFrom, s.pageTo);
      store(0, i, s.start, s.end, s.pageFrom, s.pageTo, await summarise(job, provider, LEVEL0, `Document: ${now.name}${pages ? `, ${pages}` : ''}\n\n${now.text.slice(s.start, s.end)}`));
    }
    let level = 0;
    let rows = all<SummaryRow>('SELECT * FROM source_summaries WHERE attachment_id = ? AND level = 0 ORDER BY idx', id);
    while (rows.length > 1) {
      for (const [j, g] of groupsOf(rows.length).entries()) {
        if (stored(level + 1, j)) continue;
        if (!check()) return;
        const part = g.map((i) => rows[i]);
        const text = await summarise(job, provider, REDUCE, part.map((r, k) => `Part ${k + 1}${r.page_from === null ? '' : ` (${pagesLabel(r.page_from, r.page_to)})`}:\n${r.text}`).join('\n\n'));
        store(level + 1, j, part[0].start, part.at(-1)!.end, part[0].page_from, part.at(-1)!.page_to, text);
      }
      level++;
      rows = all<SummaryRow>('SELECT * FROM source_summaries WHERE attachment_id = ? AND level = ? ORDER BY idx', id, level);
    }
    set('done');
  } catch (err) {
    set('error', (err instanceof Error ? err.message : String(err)).slice(0, 300));
  }
}
