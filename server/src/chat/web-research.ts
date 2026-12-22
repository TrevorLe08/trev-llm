import { randomUUID } from 'node:crypto';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { all, get, run, tx, type ProviderRow } from '../core/db.ts';
import { pdfText } from '../core/documents.ts';
import { HttpError } from '../core/http.ts';
import type { Entry } from '../tools/index.ts';
import { SEARCH_KINDS, academicEmail, searchLinks, type Found, type SearchKind } from '../tools/search.ts';
import { askJson, paramsFor } from './compare.ts';
import { localOnlyMode } from './privacy.ts';
import { fn } from './projects.ts';
import { STUDIO_SYSTEM } from './studio.ts';
import { MATH_STYLE, PLAIN_WORDS } from './ui-blocks.ts';
import { chromiumState } from './chromium.ts';
import { fetchSource, paperSource, renderSource } from './web-sources.ts';

// A notebook's Search (plan N7), as Gemini Notebook's "find sources on the web":
// - fast: a model writes a few searches from what the person typed, the results of all of them are merged, sites that
//   rarely give a readable page are left out, and the model picks the best ten, saying in a line what each one gives;
//   without a model (Auto), the words typed are searched as they are and the results ranked by their words;
// - deep: five steps, plan (questions to answer), search, read the best pages, search again for what they leave out,
//   write a report citing them; the person then imports the report as a note and the sources they tick.
// Nothing is added to the notebook until the person imports it.
export type Pick = Found & { engine: string; about?: string; cited?: boolean; abstractOnly?: boolean };
export type WebResearch = {
  id: string;
  query: string;
  kind: SearchKind;
  mode: 'fast' | 'deep';
  status: 'running' | 'done' | 'error' | 'asking';
  answers?: string; // what the person said to a deep research's questions ('' to search as typed); then it never asks again
  asks?: string[]; // status 'asking': its questions, for a request too vague to plan a report on
  step: number;
  steps: number;
  label: string;
  summary: string;
  items: Pick[];
  report?: { title: string; text: string };
  searched: string[]; // every search sent to the engines, to see why little was found
  notes: string[]; // what each engine that did not answer said
  error?: string;
};
// Active in-memory AbortControllers + latest jobs; finished/asking/error jobs are persisted in SQLite (`web_research_jobs`).
const jobs = new Map<string, { job: WebResearch; ac: AbortController }>();

function saveJob(notebookId: string, job: WebResearch) {
  run(
    'INSERT INTO web_research_jobs (notebook_id, status, job_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(notebook_id) DO UPDATE SET status = excluded.status, job_json = excluded.job_json, updated_at = excluded.updated_at',
    notebookId,
    job.status,
    JSON.stringify(job),
    Date.now(),
  );
}

function persistIfCurrent(notebookId: string, job: WebResearch) {
  if (jobs.get(notebookId)?.job === job) saveJob(notebookId, job);
}

function deleteJob(notebookId: string) {
  run('DELETE FROM web_research_jobs WHERE notebook_id = ?', notebookId);
}

/** Returns count and UTF-8 byte size of non-running persisted web research jobs. */
export function webResearchStateStats(): { count: number; bytes: number } {
  const rows = all<{ notebook_id: string; bytes: number }>('SELECT notebook_id, LENGTH(CAST(job_json AS BLOB)) AS bytes FROM web_research_jobs');
  let count = 0;
  let bytes = 0;
  for (const r of rows) {
    if (jobs.get(r.notebook_id)?.job.status === 'running') continue;
    count++;
    bytes += Number(r.bytes ?? 0);
  }
  return { count, bytes };
}

/** Deletes all non-running persisted web research jobs and returns bytes freed. */
export function clearWebResearchState(): number {
  const rows = all<{ notebook_id: string; bytes: number }>('SELECT notebook_id, LENGTH(CAST(job_json AS BLOB)) AS bytes FROM web_research_jobs');
  const removable = rows.filter((r) => jobs.get(r.notebook_id)?.job.status !== 'running');
  let freed = 0;
  tx(() => {
    for (const r of removable) {
      deleteJob(r.notebook_id);
      if (jobs.get(r.notebook_id)?.job.status !== 'running') jobs.delete(r.notebook_id);
      suggested.delete(r.notebook_id);
      freed += Number(r.bytes ?? 0);
    }
  });
  return freed;
}

/** Clears in-memory web research caches without modifying SQLite (used by restart-simulation tests). */
export function resetWebResearchMemoryForTest() {
  jobs.clear();
  suggested.clear();
}

export const MAX_SEARCHES = 12; // of one deep research
export const MAX_READS = 14; // pages read by one deep research
const PAGE_ROOM = 4000; // characters of a page the report is written from
const SHOWN = 10; // results of a fast research

// ---------- Which results are worth showing ----------

// The same page whatever way it was linked: no www., no #part, no tracking parameters, no trailing slash.
export function normalUrl(u: string) {
  try {
    const x = new URL(u);
    x.hash = '';
    if (x.protocol === 'http:') x.protocol = 'https:'; // one page under both
    x.hostname = x.hostname.toLowerCase().replace(/^www\./, '');
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|ref$|ref_src$)/i.test(k)) x.searchParams.delete(k);
    return x.href.replace(/\/$/, '');
  } catch {
    return u;
  }
}
// A page that is only a menu, a sign-in form or a shell its scripts fill: few lines read as sentences (12 words or more,
// a link's address not counted). Not for a PDF's text, whose lines are cut short. shortcut: set from one notebook's pages
// in 12/2026 (menus and sign-in pages under 500, the shortest real page 950); tune it if real pages are dropped
const THIN = 600;
export const thin = (text: string) =>
  text.replace(/\]\([^)]*\)/g, ']').split('\n').filter((l) => l.trim().split(/\s+/).length >= 12).join(' ').length < THIN;
// One page copied from another, or the same page at two addresses: most 8-word runs of the shorter are in the longer.
export const runs = (text: string) => {
  const w = text.toLowerCase().replace(/\]\([^)]*\)/g, ']').match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(w.length < 8 ? [w.join(' ')] : w.slice(0, -7).map((_, i) => w.slice(i, i + 8).join(' ')));
};
export const sameText = (a: string, b: string) => sameRuns(runs(a), runs(b));
export function sameRuns(a: Set<string>, b: Set<string>) {
  const [x, y] = [a, b].sort((p, q) => p.size - q.size);
  let shared = 0;
  for (const r of x) if (y.has(r)) shared++;
  return x.size > 0 && shared / x.size >= 0.6;
}
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};
// Sites whose pages cannot be read as a source: behind a paywall or a sign-in (document sharing, social networks), or
// a video. shortcut: a fixed list, from what searches gave in 12/2026; add to it when another site keeps coming up
const JUNK = /(^|\.)(scribd\.com|studocu\.com|coursehero\.com|chegg\.com|quizlet\.com|slideshare\.net|issuu\.com|123doc\.(net|org)|tailieu\.vn|pinterest\.[a-z.]+|facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|youtu\.be|medium\.com|reddit\.com|quora\.com)$/i;
export const junk = (url: string) => JUNK.test(hostOf(url));
// Sites that are usually a good source: universities, governments, encyclopedias, papers, the docs of a project.
const GOOD = /(\.edu|\.gov|\.ac\.[a-z]{2}|\.edu\.[a-z]{2}|\.gov\.[a-z]{2}|(^|\.)(wikipedia\.org|arxiv\.org|nih\.gov|who\.int|readthedocs\.io|mozilla\.org|w3\.org))$|^(docs|developer|developers|learn)\./i;
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

// What a page holds for the questions, in about `max` characters: its start, then its sentences that share the most
// words with them, in page order. Its first 400 characters alone missed what the middle or end of a page answered, so
// the gap check searched again for what was already read.
export function gist(text: string, questions: string, max = 900) {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const terms = new Set(fold(questions).match(/\p{L}{4,}/gu) ?? []);
  const sentences = flat.split(/(?<=[.!?])\s+/);
  const scored = sentences.map((s, i) => ({ i, s, n: (fold(s).match(/\p{L}{4,}/gu) ?? []).filter((w) => terms.has(w)).length }));
  const picked = new Set([0]);
  let size = sentences[0].length;
  for (const x of [...scored].sort((a, b) => b.n - a.n)) {
    if (!x.n || size + x.s.length > max) continue;
    picked.add(x.i);
    size += x.s.length;
  }
  return [...picked].sort((a, b) => a - b).map((i, k, all) => (k && i !== all[k - 1] + 1 ? '… ' : '') + sentences[i]).join(' ').slice(0, max);
}

// The results of several searches as one list: each page once (as first found), none of the junk sites.
export function collect(answers: { engine: string; items: Found[] }[]) {
  const seen = new Set<string>();
  const out: Pick[] = [];
  for (const a of answers)
    for (const f of a.items) {
      const key = normalUrl(f.url);
      if (seen.has(key) || junk(f.url)) continue;
      seen.add(key);
      out.push({ ...f, engine: a.engine });
    }
  return out;
}
// Best first: how many of the question's words its title and lines have, more for a site that is usually good and for a
// paper with an open PDF; the order found breaks a tie.
export function rank(items: Pick[], question: string) {
  const words = [...new Set(fold(question).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1))];
  const score = (p: Pick) => {
    const text = fold(`${p.title} ${p.snippet}`);
    return words.filter((w) => text.includes(w)).length + (GOOD.test(hostOf(p.url)) ? 2 : 0) + (p.paper?.pdfUrl ? 1 : 0);
  };
  return items
    .map((p, i) => ({ p, s: score(p), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.p);
}

// ---------- The searches ----------

type Who = { provider: ProviderRow; model: string };
export function webResearchOf(notebookId: string): WebResearch | null {
  const live = jobs.get(notebookId)?.job;
  if (live) return live;
  const row = get<{ job_json: string }>('SELECT job_json FROM web_research_jobs WHERE notebook_id = ?', notebookId);
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.job_json) as WebResearch;
    if (parsed.status === 'running') {
      const recovered: WebResearch = { ...parsed, status: 'error', error: 'Stopped because the server restarted.' };
      saveJob(notebookId, recovered);
      return recovered;
    }
    return parsed;
  } catch {
    deleteJob(notebookId);
    return null;
  }
}
// Stopped (while running) or put away (after): nothing stays.
export function dropWebResearch(notebookId: string) {
  jobs.get(notebookId)?.ac.abort();
  jobs.delete(notebookId);
  suggested.delete(notebookId);
  deleteJob(notebookId);
}

export function abortAllWebResearch() {
  for (const [id, entry] of jobs) {
    entry.ac.abort();
    deleteJob(id);
  }
  jobs.clear();
}

export function startWebResearch(notebookId: string, who: Who | null, b: { query: string; kind: SearchKind; mode: 'fast' | 'deep'; answers?: string }) {
  if (jobs.get(notebookId)?.job.status === 'running') throw new HttpError(409, 'A search is running in this notebook: wait for it or stop it.');
  if (b.mode === 'deep' && !who) throw new HttpError(400, 'Pick a model in the top bar: Deep research needs one to plan, read and write.');
  const job: WebResearch = { id: randomUUID(), ...b, status: 'running', step: 0, steps: b.mode === 'deep' ? 5 : 3, label: 'Starting', summary: '', items: [], searched: [], notes: [] };
  const ac = new AbortController();
  jobs.set(notebookId, { job, ac });
  saveJob(notebookId, job);
  void (b.mode === 'deep' ? deep(notebookId, job, who!, ac.signal) : fast(notebookId, job, who, ac.signal))
    .then(() => {
      if (job.status === 'running') Object.assign(job, { status: 'done', label: 'Done' });
      persistIfCurrent(notebookId, job);
    })
    .catch((err: Error) => {
      if (!ac.signal.aborted) {
        Object.assign(job, { status: 'error', error: err.message });
        persistIfCurrent(notebookId, job);
      }
    });
  return job;
}

const step = (notebookId: string, job: WebResearch, n: number, label: string) => {
  Object.assign(job, { step: n, label });
  persistIfCurrent(notebookId, job);
};

// Every query searched at once, through the engines of Tools → Web search; the notes of those that found nothing kept.
async function searchAll(job: WebResearch, queries: string[], signal: AbortSignal) {
  if (localOnlyMode()) throw new Error('Local only mode is on: nothing is searched on the web.');
  job.searched.push(...queries);
  const answers = await Promise.all(queries.map((q) => searchLinks(q, job.kind, signal)));
  for (const a of answers) for (const n of a.notes) if (!job.notes.includes(n)) job.notes.push(n);
  return collect(answers.map((a) => ({ engine: a.engine ?? '', items: a.items })));
}

const ask = <T,>(who: Who, notebookId: string, prompt: string, shape: z.ZodType<T>, example: string, signal: AbortSignal) =>
  paramsFor(who.provider, who.model, 'low').then((params) => {
    const base: ChatCompletionMessageParam[] = [
      { role: 'system', content: STUDIO_SYSTEM },
      { role: 'user', content: `${prompt}\nReply with one JSON object and nothing else, in this shape:\n${example}` },
    ];
    return askJson(who.provider, who.model, params, base, shape, example, signal, { kind: 'studio', notebookId, explicit: true }, () => {});
  });

const KIND_WORDS: Record<SearchKind, string> = { web: 'web pages', news: 'recent news articles', academic: 'papers' };
const QUERIES_EXAMPLE = '{"queries": ["a search", "another search"]}';
const Queries = z.object({ queries: z.array(z.string().trim().min(1).max(200)).min(1).max(8) });
const queriesAsk = (question: string, kind: SearchKind, n: string) =>
  `Someone wants ${KIND_WORDS[kind]} to learn from about: ${question}\n` +
  `Write ${n} short searches for a search engine that would find the best of them: the key terms, not a sentence; in the language of the question and in English; ` +
  'each one about a different side of it, so together they cover it.';

const PICK_EXAMPLE = '{"summary": "two or three sentences", "picks": [{"n": 1, "about": "one short line"}]}';
const Picks = z.object({ summary: z.string().trim().max(1500).default(''), picks: z.array(z.object({ n: z.number().int(), about: z.string().trim().max(200).default('') })).max(30) });
const listed = (items: Pick[]) => items.map((p, i) => `${i + 1}. ${p.title} (${hostOf(p.url)})${p.snippet ? `\n   ${p.snippet.slice(0, 300)}` : ''}`).join('\n');

async function fast(notebookId: string, job: WebResearch, who: Who | null, signal: AbortSignal) {
  step(notebookId, job, 1, 'Writing searches');
  const queries = who ? [job.query, ...(await ask(who, notebookId, queriesAsk(job.query, job.kind, '3 or 4'), Queries, QUERIES_EXAMPLE, signal)).queries].slice(0, 5) : [job.query];
  step(notebookId, job, 2, 'Searching the web');
  const found = rank(await searchAll(job, queries, signal), job.query);
  if (!found.length) throw new Error(`Nothing found. ${job.notes.join('; ')}`);
  if (!who) return void (job.items = found.slice(0, SHOWN));
  step(notebookId, job, 3, 'Choosing the best sources');
  const pool = found.slice(0, 25);
  const v = await ask(
    who,
    notebookId,
    `${listed(pool)}\n\n---\n\nThese were found for: ${job.query}\n` +
      `Choose up to ${SHOWN} that best help someone learn about it, best first: reliable pages (universities, official documentation, encyclopedias, papers, well-known publications) over shops, advertising, courses for sale and forums; not two that say the same thing. ` +
      `"n": its number; "about": in one short line (at most 15 words), what the page gives. "summary": two or three sentences on what the chosen pages cover together. Write in the language of the question.`,
    Picks,
    PICK_EXAMPLE,
    signal,
  );
  const chosen = v.picks.flatMap((x) => (pool[x.n - 1] ? [{ ...pool[x.n - 1], about: x.about || undefined }] : []));
  const unique = chosen.filter((p, i) => chosen.findIndex((q) => q.url === p.url) === i);
  Object.assign(job, { summary: v.summary, items: unique.length ? unique.slice(0, SHOWN) : pool.slice(0, SHOWN) });
}

// ---------- Deep research ----------

type Page = Pick & { text: string };
// A page's text to write from: uses pre-fetched search content (Tavily/Exa) directly when substantial or as fallback
// when live fetch fails, handles academic papers via paperSource (preserving abstractOnly), and cuts to PAGE_ROOM.
async function read(p: Pick, signal: AbortSignal): Promise<Page | null> {
  if (localOnlyMode()) throw new Error('Local only mode is on: nothing is read from the web.');
  const fallbackContent = (): Page | null => (p.content && !thin(p.content) ? { ...p, text: p.content.slice(0, PAGE_ROOM) } : null);
  if (p.paper) {
    try {
      const got = await paperSource(p.paper, academicEmail(), signal);
      const pdf = got.mime === 'application/pdf';
      const text = pdf ? (await pdfText(got.data)).text : got.data.toString('utf8');
      if (text.trim() && (pdf || got.abstractOnly || !thin(text))) {
        return { ...p, ...(got.abstractOnly && { abstractOnly: true }), text: text.slice(0, PAGE_ROOM) };
      }
    } catch (err) {
      if (signal.aborted || localOnlyMode()) throw err;
    }
    return fallbackContent();
  }
  if (p.content && p.content.length >= PAGE_ROOM && !thin(p.content)) {
    return { ...p, text: p.content.slice(0, PAGE_ROOM) };
  }
  try {
    const got = await fetchSource(p.url, p.title, signal);
    const pdf = got.mime === 'application/pdf';
    const text = pdf ? (await pdfText(got.data)).text : got.data.toString('utf8');
    if (text.trim() && (pdf || !thin(text))) return { ...p, text: text.slice(0, PAGE_ROOM) };
  } catch (err) {
    if (signal.aborted || localOnlyMode()) throw err;
    if (!(err as { scripted?: boolean }).scripted) return fallbackContent();
  }
  // built by its scripts, it seems: read in the app's browser when it is there (a background research asks for no download)
  const given = fallbackContent();
  if (given || chromiumState().status !== 'ready') return given;
  try {
    const text = (await renderSource(p.url, p.title, signal)).data.toString('utf8');
    return thin(text) ? null : { ...p, text: text.slice(0, PAGE_ROOM) };
  } catch (err) {
    if (signal.aborted || localOnlyMode()) throw err;
    return null;
  }
}
// Pages read four at a time, until `want` were read or the list ends; a page with the text of one read before (in `have`
// or in this list) left out. Every address tried goes in `tried`: one that could not be read is not offered either.
async function readSome(list: Pick[], want: number, have: Page[], tried: Set<string>, signal: AbortSignal) {
  const out: Page[] = [];
  for (let i = 0; i < list.length && out.length < want; ) {
    const batch = list.slice(i, i + Math.min(4, want - out.length));
    i += batch.length;
    for (const p of batch) tried.add(p.url);
    for (const x of await Promise.all(batch.map((p) => read(p, signal))))
      if (x && ![...have, ...out].some((o) => sameText(o.text, x.text))) out.push(x);
  }
  return out;
}

const PLAN_EXAMPLE = '{"title": "the report title", "questions": [{"question": "a question the report answers", "searches": ["a search", "another"]}]}';
const Plan = z.object({
  title: z.string().trim().min(1).max(200),
  questions: z.array(z.object({ question: z.string().trim().min(1).max(300), searches: z.array(z.string().trim().min(1).max(200)).min(1).max(3) })).min(2).max(6),
});
// Asked once, before minutes of searching and reading go to a guess; a plan given with it wins.
const PlanOrAsk = z.union([Plan, z.object({ ask: z.array(z.string().trim().min(1).max(200)).min(1).max(3) })]);
const ASK_RULE =
  'Only if the request is so vague that reports on it could be about quite different things (it names no subject, or a word with several meanings and nothing to tell which), reply instead {"ask": ["1 to 3 short questions to the person"]} in the language of the request, asking only what tells those meanings apart: the focus, depth and period of the report are yours to choose. A broad but clear subject is planned, not asked about.';
const MISSING_EXAMPLE = '{"searches": ["a search for what is missing"]}';
const Missing = z.object({ searches: z.array(z.string().trim().min(1).max(200)).max(4) });
const REPORT_EXAMPLE = '{"report": "the report in Markdown"}';
const Report = z.object({ report: z.string().trim().min(200) });

async function deep(notebookId: string, job: WebResearch, who: Who, signal: AbortSignal) {
  step(notebookId, job, 1, 'Planning the research');
  const asked = job.answers !== undefined;
  const about = job.answers ? `${job.query}\n(Asked what they meant, the person said: ${job.answers})` : job.query;
  const planned = await ask(
    who,
    notebookId,
    `Plan a research report on: ${about}\nFrom ${KIND_WORDS[job.kind]} found on the web. "title": the report's title. "questions": 3 to 5 questions it answers, in the order it answers them, each with 1 or 2 short searches for a search engine (key terms, in the language of the question or in English, whichever finds more). Write in the language of the question.${asked ? '' : `\n${ASK_RULE}`}`,
    asked ? Plan : PlanOrAsk,
    PLAN_EXAMPLE,
    signal,
  );
  if ('ask' in planned) {
    Object.assign(job, { status: 'asking', asks: planned.ask, label: 'A question first' });
    persistIfCurrent(notebookId, job);
    return;
  }
  const plan = planned;
  step(notebookId, job, 2, 'Searching the web');
  let searches = [...new Set(plan.questions.flatMap((q) => q.searches))].slice(0, MAX_SEARCHES - 3);
  const whole = `${about} ${plan.questions.map((q) => q.question).join(' ')}`;
  let found = rank(await searchAll(job, searches, signal), whole);
  if (!found.length) throw new Error(`Nothing found. ${job.notes.join('; ')}`);
  step(notebookId, job, 3, 'Reading the pages');
  const tried = new Set<string>();
  const pages = await readSome(found, MAX_READS - 4, [], tried, signal);
  if (!pages.length) throw new Error('None of the pages found could be read.');
  step(notebookId, job, 4, 'Searching for what is missing');
  const gaps = await ask(
    who,
    notebookId,
    `A report on "${about}" answers:\n${plan.questions.map((q) => `- ${q.question}`).join('\n')}\n\nWhat was read so far:\n${pages.map((p) => `- ${p.title}${p.abstractOnly ? ' [abstract only]' : ''}: ${gist(p.text, plan.questions.map((q) => q.question).join(' '))}`).join('\n')}\n\n` +
      'Which of the questions do these pages leave unanswered or thin? Give up to 3 searches that would find what is missing; none if nothing is.',
    Missing,
    MISSING_EXAMPLE,
    signal,
  );
  searches = gaps.searches.slice(0, MAX_SEARCHES - searches.length);
  if (searches.length) {
    const more = rank(await searchAll(job, searches, signal), whole).filter((p) => !found.some((f) => normalUrl(f.url) === normalUrl(p.url)));
    found = [...found, ...more];
    pages.push(...(await readSome(more, MAX_READS - pages.length, pages, tried, signal)));
  }
  step(notebookId, job, 5, 'Writing the report');
  const hasAbstractOnly = pages.some((p) => p.abstractOnly);
  const v = await ask(
    who,
    notebookId,
    `${pages.map((p, i) => `[${i + 1}] ${p.title} (${p.url})${p.abstractOnly ? ' [ABSTRACT ONLY]' : ''}\n${p.text}`).join('\n\n')}\n\n---\n\n` +
      `Write a research report titled "${plan.title}" on: ${about}\nAnswer, in this order:\n${plan.questions.map((q) => `- ${q.question}`).join('\n')}\n` +
      'Use only what the pages above say, in your own words rather than long passages copied from a page. After each sentence that uses a page, cite it by its number in brackets, like [2] or [1][4]. ' +
      (hasAbstractOnly
        ? 'Sources marked [ABSTRACT ONLY] only provided their abstract (full text was not openly accessible): note that only the abstract was read when citing them, and never infer methods, datasets, or numbers beyond what the abstract states. '
        : '') +
      'When pages disagree, give each side with its number instead of picking one. ' +
      'Markdown: a short opening paragraph, then a ## heading for each question; tables or lists where they help. End with ## Conclusion only when it adds what the sections did not say (a verdict, a recommendation, what is still unknown), never a summary of them. ' +
      `${PLAIN_WORDS} ${MATH_STYLE} Write in the language of the question. Do not repeat the title and do not list the sources at the end.`,
    Report,
    REPORT_EXAMPLE,
    signal,
  );
  const cited = new Set([...v.report.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]));
  const sources: Pick[] = pages.map(({ text: _t, ...p }, i) => ({ ...p, cited: cited.has(i + 1) }));
  const list = sources.map((p, i) => `${i + 1}. [${p.title}](${p.url})${p.abstractOnly ? ' *(abstract only)*' : ''}`).join('\n');
  // the report's own sources first, cited before not; then what was found but not tried
  const unread = found.filter((f) => !tried.has(f.url)).slice(0, 10);
  Object.assign(job, {
    summary: v.report.split(/\n\s*\n/)[0].replace(/\[\d+\]/g, '').slice(0, 600),
    report: { title: plan.title, text: `${v.report}\n\n## Sources\n\n${list}` },
    items: [...sources.filter((p) => p.cited), ...sources.filter((p) => !p.cited), ...unread.map((p) => ({ ...p, cited: false }))],
  });
}

// ---------- Suggested searches ----------

// A few searches for more sources, written from the notebook's name and its sources' names (not their text: a few hundred
// tokens). Kept until the sources change. shortcut: in memory, so a restart asks the model again
const suggested = new Map<string, { key: string; searches: string[] }>();
const Suggest = z.object({ searches: z.array(z.string().trim().min(1).max(120)).max(6) });
export async function suggestSearches(notebookId: string, who: Who, name: string, sources: string[], signal: AbortSignal) {
  const key = `${who.model}\n${name}\n${[...sources].sort().join('\n')}`;
  const had = suggested.get(notebookId);
  if (had?.key === key) return had.searches;
  if (!sources.length) return [];
  const v = await ask(
    who,
    notebookId,
    `A notebook named "${name}" holds these sources:\n${sources.slice(0, 40).map((s) => `- ${s}`).join('\n')}\n\n` +
      'Suggest 4 web searches that would find good new sources for it: each a few key words (at most 6), each about a side the sources above leave out or only touch on, none repeating another. Write them in the language of the sources.',
    Suggest,
    '{"searches": ["a search", "another search"]}',
    signal,
  );
  const searches = [...new Set(v.searches)].slice(0, 4);
  suggested.set(notebookId, { key, searches });
  return searches;
}

// ---------- From a notebook chat ----------

const WAIT_MS = 500;
// A notebook chat's way to the same fast search: the user asks in the chat for sources, the model searches, and the
// pages found show under its reply (client WebResearch.tsx FoundInChat) and in the Sources panel. Nothing is added
// until the user ticks and imports them, as with the search box: a web page is not trusted until they pick it.
export function findSourcesTool(notebookId: string, who: () => Who): [string, Entry] {
  return [
    'notebook_find_sources',
    {
      def: fn(
        'notebook_find_sources',
        "Search the web for new sources for this notebook, when the user asks to find or add sources, or asks about something the notebook's sources do not cover and wants more. Returns up to ten pages, each with what it gives. They are not added: they show under your reply, where the user ticks the ones to import. Tell them that in a line and say briefly what was found; do not answer from these pages, only from the notebook's sources.",
        {
          query: { type: 'string', description: "What to find sources about, in the user's words and language" },
          kind: { type: 'string', enum: [...SEARCH_KINDS], description: 'web (default), news for recent events, academic for papers' },
        },
        ['query'],
      ),
      approvalKey: () => null, // only searches; nothing reaches the notebook until the user imports it
      run: async (a, signal) => {
        const r = await findSources(notebookId, who(), a, signal);
        if (typeof r === 'string') return { ok: false, text: r };
        const lines = r.items.map((p, i) => `${i + 1}. ${p.title} (${hostOf(p.url)})${p.about ? `: ${p.about}` : ''}`);
        return { ok: true, text: `${r.summary ? `${r.summary}\n` : ''}${lines.join('\n')}\n\nNot added yet: they show under your reply for the user to tick and import.` };
      },
    },
  ];
}

// The fast search run for a tool call, waited for: the finished job, or why there is none. Shared with the agent's
// nb_find_sources (agent/notebooks.ts); either way the pages also show in the notebook's Sources panel.
export async function findSources(notebookId: string, who: Who, a: Record<string, unknown>, signal: AbortSignal): Promise<WebResearch | string> {
  if (localOnlyMode()) return 'Local only mode is on: nothing is searched on the web. The user can turn it off in Settings → Privacy.';
  const query = String(a.query ?? '').trim().slice(0, 1000);
  if (!query) return 'Empty query';
  const kind = (SEARCH_KINDS as readonly string[]).includes(String(a.kind)) ? (a.kind as SearchKind) : 'web';
  let job: WebResearch;
  try {
    job = startWebResearch(notebookId, who, { query, kind, mode: 'fast' });
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  // the reply stopped: so is its search
  const stop = () => jobs.get(notebookId)?.job === job && dropWebResearch(notebookId);
  signal.addEventListener('abort', stop, { once: true });
  while (job.status === 'running' && !signal.aborted) await new Promise((r) => setTimeout(r, WAIT_MS));
  signal.removeEventListener('abort', stop);
  if (signal.aborted) return 'Stopped';
  if (job.status === 'error') return job.error ?? 'The search failed';
  return job;
}
