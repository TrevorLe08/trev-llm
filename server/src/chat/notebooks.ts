import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { all, DATA_DIR, get, run, UPLOAD_DIR, type AttachmentRow, type ConversationRow, type NotebookRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { OFFICE_EXT, officeImages, pageAt } from '../core/documents.ts';
import { dropIndex, ensureIndexed, listPassages, type Passage } from '../rag/chunks.ts';
import { fuse, hybridSearch } from '../rag/embed.ts';
import { hasPictures, pictureNote } from '../rag/images.ts';
import { clipSourceRegion, parseClipBox } from '../rag/clip.ts';
import { pagePng } from '../rag/ocr.ts';
import { rerankHits } from '../rag/rerank.ts';
import { pageStarts } from '../routes/uploads.ts';
import type { Entry } from '../tools/index.ts';
import { estTokens } from './context.ts';
import { imagePart } from './history.ts';
import { fn, type ProjectPlan } from './projects.ts';
import { freshSummaries, pagesLabel, type SummaryRow } from './summaries.ts';

// Notebooks: a set of sources (uploaded documents) to study from, with chats that answer from the sources the user
// selected. Kept apart from projects, which are workspaces with instructions, folders and files the AI writes.
export const MAX_SOURCES = 300;
const MAX_LISTED = 20; // sources named in the prompt (each name costs tokens on every message; the tools find the rest)
const READ_CHUNK = 16_000; // characters per source_read call (4k to 8k tokens): sent again on every later tool round of the reply
const READ_PART = 2_000; // target characters per citation segment for non-PDF text in source_read / nb_read
const READ_SNAP = 400; // window around READ_PART to snap to a paragraph or line break
const RANKED = 8; // passages source_search returns

export const getNotebook = (id: string) => {
  const n = get<NotebookRow>('SELECT * FROM notebooks WHERE id = ?', id);
  if (!n) throw new HttpError(404, 'Notebook not found');
  return n;
};

export type Source = AttachmentRow & { selected: number; note: number; meta_json: string | null }; // selected 0: left out of the chats; note 1: written in the app; meta_json: where a page of the web came from
export const notebookSources = (id: string) =>
  all<Source>('SELECT a.*, s.selected, s.note, s.meta_json FROM notebook_sources s JOIN attachments a ON a.id = s.attachment_id WHERE s.notebook_id = ? ORDER BY a.name COLLATE NOCASE', id);
// The sources a chat reads: selected, and with text (an image has it once OCR has read it).
export const readable = (id: string) => notebookSources(id).filter((s) => s.selected && s.text !== null);

// A note's name is its title, made unique among the notebook's sources because the AI cites sources by name.
export const uniqueName = (notebookId: string, title: string, except?: string) => {
  const taken = new Set(notebookSources(notebookId).filter((s) => s.id !== except).map((s) => s.name));
  let name = title;
  for (let n = 2; taken.has(name); n++) name = `${title} (${n})`;
  return name;
};
export const saveNote = (id: string, name: string, text: string) => {
  run('UPDATE attachments SET name = ?, size = ?, text = ? WHERE id = ?', name, Buffer.byteLength(text), text, id);
  writeFileSync(path.join(UPLOAD_DIR, id), text);
  dropIndex(id);
};
// A note's text before the agent changed it, or before an old version was restored: one file each, in
// DATA_DIR/note-history/<note id>/<time>-<random>.md (core/cleanup.ts drops those of deleted notes).
const historyDir = (id: string) => path.join(DATA_DIR, 'note-history', id);
export const VERSION_ID = /^\d+-[0-9a-f]{8}$/;
export function keepNoteVersion(id: string, text: string) {
  mkdirSync(historyDir(id), { recursive: true });
  writeFileSync(path.join(historyDir(id), `${Date.now()}-${randomUUID().slice(0, 8)}.md`), text);
}
// Newest first.
export function noteVersions(id: string) {
  if (!existsSync(historyDir(id))) return [];
  return readdirSync(historyDir(id))
    .map((f) => f.replace(/\.md$/, ''))
    .filter((v) => VERSION_ID.test(v))
    .map((v) => ({ id: v, at: Number(v.split('-')[0]), text: readFileSync(path.join(historyDir(id), `${v}.md`), 'utf8') }))
    .sort((a, b) => b.at - a.at);
}
// The passages a note cites as [n], listed at its end: the numbers only mean something in the reply that wrote it.
export function withSources(content: string, cites: Cite[]) {
  const used = [...new Set([...content.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]))].filter((n) => cites[n - 1]).sort((a, b) => a - b);
  if (!used.length) return content;
  const list = used.map((n) => `- [${n}] ${cites[n - 1].name}${cites[n - 1].page ? `, p. ${cites[n - 1].page}` : ''}`);
  return `${content.trimEnd()}\n\n## Sources\n\n${list.join('\n')}\n`;
}
// A note: a Markdown source of the notebook, written by the user (ticked) or by the AI (notebook_create_note: unticked,
// so what the AI wrote is not read back as a source until the user ticks it).
export function addNote(notebookId: string, title: string, text: string, selected: boolean) {
  if (notebookSources(notebookId).length >= MAX_SOURCES) throw new HttpError(400, `A notebook holds up to ${MAX_SOURCES} sources`);
  const id = randomUUID();
  const name = uniqueName(notebookId, title);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, name, 'text/markdown', 0, '', Date.now());
  saveNote(id, name, text);
  run('INSERT INTO notebook_sources (notebook_id, attachment_id, added_at, note, selected) VALUES (?, ?, ?, 1, ?)', notebookId, id, Date.now(), selected ? 1 : 0);
  run('UPDATE notebooks SET updated_at = ? WHERE id = ?', Date.now(), notebookId);
  return { id, name };
}

// Tokens of passages a reply gets: a quarter of the model's file budget, 1.5k to 8k (less for a small local model).
export const passageBudget = (budget: number) => Math.min(budget, 8000, Math.max(1500, Math.floor(budget / 4)));
const POOL = 80; // ranked passages considered per question
const MIN_SCORE = 0.4; // of the best passage's score: weaker ones only cost tokens
const PER_SOURCE = 5; // passages of one source per question: a long source cannot take the whole budget
const SOURCE_MIN = 0.3; // of the best source's score: a source that matches much less is left out

// What to choose from among several sources: each one's best PER_SOURCE passages, and only the sources whose passages
// together score about as well as the best source's. With 50 documents, most would otherwise add a passage that only
// shares a common word. One source: the hits as they are.
export function routeHits(hits: Passage[], sources: number) {
  if (sources < 2 || !hits.length) return hits;
  const by = new Map<string, Passage[]>();
  for (const p of hits) {
    const list = by.get(p.attachment_id) ?? by.set(p.attachment_id, []).get(p.attachment_id)!;
    if (list.length < PER_SOURCE) list.push(p);
  }
  const score = (l: Passage[]) => l.reduce((n, p) => n + p.score, 0);
  const best = Math.max(...[...by.values()].map(score));
  return [...by.values()].filter((l) => score(l) >= best * SOURCE_MIN).flat().sort((a, b) => b.score - a.score);
}

// A passage the model may cite as [n]: cites[n - 1] in the list kept for one reply. Sent with the question or found
// by source_search / source_read during it.
export interface Cite {
  attachment_id: string;
  name: string;
  page: number | null;
  heading: string;
  start: number; // where it begins in the source's text
  length: number;
  notebook?: string; // an agent run's (agent/notebooks.ts): the notebook it is from, as its chat has none
}
const citeOf = (p: Passage, name: string): Cite => ({ attachment_id: p.attachment_id, name, page: p.page, heading: p.heading, start: p.start, length: p.text.length });

export interface SuspectCite {
  better?: number;
  label?: string;
}

// What a reply was sent from the sources, shown under the chat's context; with what the answer cited (checkCites).
export interface SourcesSent {
  tokens: number;
  passages: number;
  cites?: Record<number, Cite>;
  bad?: number[];
  suspect?: Record<number, SuspectCite>;
  queries?: string[]; // what the latest question was also searched as (rag/queries.ts)
}
// text: all the reply is sent of the notebook; of it, `lead` goes in the system prompt and `found` with the message (withFound).
export type NotebookPlan = ProjectPlan & { sources?: SourcesSent; lead?: string; found?: string };

const OVERVIEW_CAP = 12_000; // tokens of summaries a reply gets, at most

// Overview mode: for each source with summaries, the one of the whole source and then those of its parts in order, from
// the finest level that fits its fair share of `room` tokens: sections when they fit, else the summaries of 15 sections,
// so the parts always cover the whole source rather than only its beginning. Numbered from 1 as citations.
function overviewPart(sums: { s: Source; rows: SummaryRow[] }[], room: number) {
  const cites: Cite[] = [];
  const blocks: string[] = [];
  let used = 0;
  sums.forEach(({ s, rows }, i) => {
    const share = (room - used) / (sums.length - i);
    const whole = rows.at(-1)!;
    const size = (list: SummaryRow[]) => list.reduce((n, r) => n + estTokens(r.text), 0);
    const levels = [...new Set(rows.map((r) => r.level))].filter((l) => l < whole.level).map((l) => rows.filter((r) => r.level === l));
    const parts = levels.find((list) => size(list) + estTokens(whole.text) <= share) ?? [];
    for (const r of [whole, ...parts]) {
      const t = estTokens(r.text);
      if (used + t > room) continue;
      const pages = pagesLabel(r.page_from, r.page_to);
      const heading = pages ? `Summary, ${pages}` : r === whole ? 'Summary, whole source' : `Summary, part ${r.idx + 1}`;
      cites.push({ attachment_id: s.id, name: s.name, page: r.page_from, heading, start: r.start, length: r.end - r.start });
      blocks.push(`[${cites.length}] ${s.name} · ${heading}\n${r.text}`);
      used += t;
    }
  });
  return { cites, blocks, used };
}

// Model-facing. Not the sources whole: the passages that best match `questions` (the latest user message, then a
// quarter more for the one before, for a follow-up like "and the second one?"), within passageBudget. The sources
// themselves are only listed; the source tools open them. `cites` (this reply's) starts over with these passages.
// overview: the sources that have summaries (chat/summaries.ts) send those instead of passages. rewrites: the latest
// question as search queries (rag/queries.ts), searched beside it and ranked together with it. covers: the decision
// model's check (models/decision.ts) that the passages found answer the latest question; false adds a line saying not.
export async function notebookContext(
  id: string,
  budget: number,
  questions: string[] = [],
  cites: Cite[] = [],
  overview = false,
  rewrites: string[] = [],
  covers?: (question: string, passages: string) => Promise<boolean | null>,
  conv?: Pick<ConversationRow, 'id' | 'project_id'>,
): Promise<NotebookPlan> {
  const n = get<NotebookRow>('SELECT * FROM notebooks WHERE id = ?', id);
  if (!n) return { text: '', images: [] };
  // Searching always returns something, even for a question the sources know nothing about (a pharmacy question in a
  // C++ notebook still lands near some passage), so the model is the one that judges, and says so up front.
  const head = [
    `This conversation is about the user's notebook "${n.name}". Answer from its sources, the documents the user selected, before anything you know yourself, and never guess what a source says.`,
    "The passages given are search results: some may not be about the question at all. Use only what actually answers it.",
    "When the sources do not cover the question, or cover only part of it, begin your answer with one short line that says so, in the user's language (for example: \"⚠️ The notebook sources do not cover …\"). After that line you may answer from general knowledge, saying that it does not come from the sources and without citation numbers.",
    'When the user asks for new exercises or practice problems, you may write ones that are not in the sources, on the same content and level, in other forms and situations, not an exercise of theirs with other numbers. Say in one line that they are new and not from the sources (no ⚠️ line for this) and put no citation number on the problem itself. Solve them only with the definitions, rules and notation the sources teach, citing [n] where you use one, and work out each answer before giving it.',
    // how an answer reads, unless the user or their response style asks for another form: ideas taken from how study
    // assistants that answer from documents are told to write
    'Unless the user asks for another form: begin with the answer itself in one or two sentences (after the ⚠️ line when there is one), never with a preamble such as "Based on the sources". Then help the user understand rather than only restating: the key ideas, why they hold, and an example from the sources where one helps.',
    'When sources disagree or give different figures, say so and cite each side instead of picking one.',
    "When the question takes for granted something the sources contradict, say so first with its [n] instead of answering as if it held. Keep the sources' own terms and notation; a response style never loosens what you cite.",
    'Keep the layout light: short headings only in a long answer, a table to compare things on several points, flat lists (never a list inside a list), no closing summary that repeats the answer, and no closing offer such as "Do you want to know more?".',
  ].join(' ');
  const docs = readable(id);
  if (!docs.length) return { text: `${head}\nNo source is selected yet: answer from what you know, and say that sources can be added or selected on the notebook page.`, images: [] };
  const sizes = docs.map((s) => estTokens(s.text ?? ''));
  const listed = [`Sources (${docs.length}):`, ...docs.slice(0, MAX_LISTED).map((s, i) => `- ${s.name} (${s.mime.startsWith('image/') && !s.text ? 'a picture with no text: source_view_page shows it' : `~${Math.round(sizes[i])} tokens`})`), docs.length > MAX_LISTED ? `…and ${docs.length - MAX_LISTED} more (source_search finds them).` : ''];
  const room = passageBudget(budget);
  const sums = overview ? docs.flatMap((s) => { const rows = freshSummaries(s.id, s.text!.length); return rows ? [{ s, rows }] : []; }) : [];
  const summarised = new Set(sums.map((x) => x.s.id));
  const ids = docs.filter((s) => !summarised.has(s.id)).map((s) => s.id);
  const overviewed = overviewPart(sums, Math.min(Math.round(room * 1.5), OVERVIEW_CAP));
  if (ids.length) await ensureIndexed(ids);
  const seen = new Set<number>();
  const picked: Passage[] = [];
  let used = 0;
  for (const [i, q] of questions.entries()) {
    const asked = i === 0 ? [q, ...rewrites] : [q];
    const lists = await Promise.all(asked.map((x) => hybridSearch(x, ids, POOL, conv)));
    const fused = lists.length > 1 ? fuse(lists, POOL, () => undefined) : lists[0];
    const hits = routeHits(i === 0 ? await rerankHits(rewrites.length ? rewrites.join('; ') : q, fused, conv) : fused, ids.length); // a reranker, if picked, reorders the best of them
    const cap = i === 0 ? room : Math.min(room, used + room / 4); // an earlier question only tops up
    for (const p of hits) {
      if (p.score < hits[0].score * MIN_SCORE) break; // the rest barely match
      const t = estTokens(p.text);
      if (seen.has(p.id) || used + t > cap) continue; // a smaller passage further down may still fit
      seen.add(p.id);
      picked.push(p);
      used += t;
    }
  }
  const missed = !!covers && !!questions.length && !!picked.length && (await covers(questions[0], picked.map((p) => p.text).join('\n\n'))) === false;
  const name = new Map(docs.map((s) => [s.id, s.name]));
  cites.length = 0;
  cites.push(...overviewed.cites, ...picked.map((p) => citeOf(p, name.get(p.attachment_id)!)));
  // lead: the same from one message to the next while the sources are. found: what this message brought up.
  const rules = [
    questions.length ? "What was found in the sources for the user's latest message comes with that message, before it." : '',
    'Cite what you take from a passage with its number in square brackets right after it, like [2] or [1][3]. Before writing [n], verify that passage [n] itself contains that fact — never reuse a number from another section or chapter. Use only the numbers given with that message and by source_search and source_read: a number that is not one of them is an error the user will see.',
    docs.some((s) => hasPictures(s.id)) ? 'A passage may end with "Pictures here:" and links to the pictures on that part of the source. When one shows what the user asks about (a figure, a diagram, a table) put it in your answer as ![short description](link) on a line of its own, the link copied exactly; call source_view_page first if the passage does not tell you what it shows.' : '',
    docs.some((s) => s.mime === 'application/pdf' || s.mime.startsWith('image/')) ? 'For vector or shape-drawn flowcharts, diagrams, tables or figures on a PDF page or image source (not listed under "Pictures here:"), call source_view_page to locate it, then call source_clip with box [x1, y1, x2, y2] (0..1000, left/top/right/bottom; omit box for the full page) to get a /api/uploads/... link and embed it on its own line as ![short description](link).' : '',
  ].filter(Boolean).join(' ');
  const note = [
    sums.length
      ? `Below are the AI-written summaries (not the sources' own words) of ${sums.map((x) => x.s.name).join(', ')}: for each source one summary of the whole of it, then summaries of its parts in order. Use them for questions about a whole source or about how sources compare. Before you quote or give an exact figure, check it with source_search or source_read, and say when the summaries do not cover what the user asks.`
      : '',
    !ids.length
      ? ''
      : !questions.length // search first (chat/generate.ts)
      ? 'In this chat no passages come with the message: you search the sources yourself. Call source_search (the exact name of an exercise, term or section works best) or source_read, then answer from what they return. Judge whether the sources cover the question only from those results.'
      : picked.length
      ? `Below are the ${picked.length} passages of the notebook's sources that best match the user's message (source, page, section). They are excerpts, not the whole sources: when they do not answer the question, call source_search with other words or source_read to open a source before saying the sources do not cover it.` +
        (missed ? ' A check found that these passages most likely do not answer this message: search with source_search in other words first, and if the sources still do not cover it, begin with the ⚠️ line.' : '')
      : 'No passage of the sources matched the user\'s message. If it is about the sources, call source_search with other words or source_read before answering.',
  ].filter(Boolean).join(' ');
  const passages = picked.map((p, i) => `[${overviewed.cites.length + i + 1}] ${name.get(p.attachment_id)}${p.page ? `, page ${p.page}` : ''}${p.heading ? ` · ${p.heading}` : ''}\n${p.text}${pictureNote(p.attachment_id, p.start, p.text.length)}`);
  const lead = [head, [...listed, rules].filter(Boolean).join('\n')].join('\n\n');
  const found = [note, ...overviewed.blocks, ...passages].join('\n\n');
  return { text: `${lead}\n\n${found}`, lead, found, images: [], sources: { tokens: Math.round(used + overviewed.used), passages: overviewed.cites.length + picked.length, ...(rewrites.length && { queries: rewrites }) } };
}

// Model-facing. What was found for the message being answered (messages[at]) goes with that message, not in the
// system prompt: there it changed with every question, so the chat after it was never read from a provider's cache
// (or from llama.cpp's own), and each message paid for the whole chat again.
export function withFound(messages: ChatCompletionMessageParam[], at: number, found?: string): ChatCompletionMessageParam[] {
  if (!found || messages[at]?.role !== 'user') return messages;
  const { content } = messages[at];
  const intro = { type: 'text' as const, text: `[Found in the notebook's sources for the message below]\n${found}\n\n[The user's message]` };
  return messages.with(at, { role: 'user', content: typeof content === 'string' ? `${intro.text}\n${content}` : [intro, ...content] });
}

// Search and read the selected sources, for what the passages sent with the question do not cover. What they return
// is numbered on from `cites`, so the answer can cite it too.
export function notebookTools(
  id: string,
  cites: Cite[] = [],
  vision: () => boolean = () => true,
  conv?: Pick<ConversationRow, 'id' | 'project_id'>,
): [string, Entry][] {
  const part = (mime: string, bytes: Uint8Array) => ({ type: 'image_url' as const, image_url: { url: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}` } });
  return [
    [
      'source_view_page',
      {
        def: fn(
          'source_view_page',
          'Look at a selected source as a picture, for what its text cannot carry: a figure, diagram, chart or photo, or a formula or table that reads wrong in the passages (PDFs read by OCR often lose their maths). A PDF: the whole page. A PowerPoint: a picture on that slide. A Word file: one of its pictures. An image source: the image.',
          {
            name: { type: 'string', description: 'The source as listed' },
            page: { type: 'number', description: 'PDF page or PowerPoint slide, from 1' },
            picture: { type: 'number', description: 'PowerPoint and Word: which picture, from 1 (default 1)' },
          },
          ['name'],
        ),
        approvalKey: () => null,
        parallel: true,
        run: async (a) => {
          const docs = readable(id);
          const s = docs.find((x) => x.name === String(a.name));
          if (!s) return { ok: false, text: `No selected source "${String(a.name)}". Sources: ${docs.map((x) => x.name).join(', ') || 'none'}` };
          if (!vision()) return { ok: false, text: 'This model cannot see images.' };
          const page = Math.max(1, Math.floor(Number(a.page) || 1));
          if (s.mime.startsWith('image/')) return { ok: true, text: `${s.name} is shown in the next message.`, image: imagePart(s) };
          if (s.mime === 'application/pdf') {
            const pages = (await pageStarts(s.id))?.length ?? 0;
            if (page > pages) return { ok: false, text: `${s.name} has ${pages} pages.` };
            return { ok: true, text: `Page ${page} of ${s.name} is shown in the next message. To show a diagram, flowchart, table or region from this page in your reply, call source_clip with name, page and box [x1, y1, x2, y2] (0..1000).`, image: part('image/png', await pagePng(s.id, page)) };
          }
          if (!OFFICE_EXT.test(s.name)) return { ok: false, text: `${s.name} has no pictures: call source_read.` };
          const pics = officeImages(new Uint8Array(readFileSync(path.join(UPLOAD_DIR, s.id))), s.name).filter((p) => !p.slide || p.slide === page);
          if (!pics.length) return { ok: false, text: `No picture found in ${s.name}${/\.pptx$/i.test(s.name) ? ` on slide ${page}` : ''}.` };
          const n = Math.min(pics.length, Math.max(1, Math.floor(Number(a.picture) || 1)));
          return { ok: true, text: `Picture ${n} of ${pics.length} is shown in the next message.`, image: part(pics[n - 1].mime, pics[n - 1].bytes) };
        },
      },
    ],
    [
      'source_clip',
      {
        def: fn(
          'source_clip',
          'Crop a flowchart, diagram, table, formula or region from a selected PDF page or image source and save it as a PNG link to show in your reply. Use for vector/shape-drawn diagrams on PDF slides that were not extracted as standalone images. Call source_view_page first to locate the region.',
          {
            name: { type: 'string', description: 'The source as listed' },
            page: { type: 'number', description: 'PDF page number, from 1 (default 1; ignored for image sources)' },
            box: {
              type: 'array',
              items: { type: 'number' },
              description: 'Region to crop as [x1, y1, x2, y2] in 0..1000 normalized coordinates (left, top, right, bottom). Omit to clip the full page or image.',
            },
            label: { type: 'string', description: 'Short label for the saved PNG' },
          },
          ['name'],
        ),
        approvalKey: () => null,
        parallel: true,
        run: async (a) => {
          const docs = readable(id);
          const s = docs.find((x) => x.name === String(a.name));
          if (!s) return { ok: false, text: `No selected source "${String(a.name)}". Sources: ${docs.map((x) => x.name).join(', ') || 'none'}` };
          if (s.mime !== 'application/pdf' && !s.mime.startsWith('image/')) {
            if (OFFICE_EXT.test(s.name)) {
              return { ok: false, text: `${s.name} cannot be page-clipped directly: use any "Pictures here:" links from passages, or export slides to PDF to clip shape-drawn diagrams.` };
            }
            return { ok: false, text: `${s.name} is not a PDF or image source.` };
          }
          let page = 1;
          if (s.mime === 'application/pdf') {
            const rawPage =
              a.page === undefined || a.page === null
                ? 1
                : typeof a.page === 'number'
                  ? a.page
                  : typeof a.page === 'string' && a.page.trim()
                    ? Number(a.page)
                    : NaN;
            if (!Number.isInteger(rawPage) || rawPage < 1) {
              return { ok: false, text: 'page must be a whole number starting from 1.' };
            }
            page = rawPage;
            const pages = (await pageStarts(s.id))?.length ?? 0;
            if (page > pages) return { ok: false, text: `${s.name} has ${pages} pages.` };
          }
          const parsed = parseClipBox(a.box);
          if (!parsed.ok) return { ok: false, text: parsed.error };
          try {
            const clipped = await clipSourceRegion(s, page, parsed.box, typeof a.label === 'string' ? a.label : undefined);
            const canSee = vision();
            const verify = canSee ? '\nThe clipped image is shown next: verify no label or arrow was cut off, and call source_clip again with an adjusted box if needed.' : '';
            return {
              ok: true,
              shot: clipped.id,
              text: `Saved clip (${clipped.width}x${clipped.height} px from ${clipped.fullWidth}x${clipped.fullHeight} px): ${clipped.url}\nShow it in your answer on its own line as ![short description](${clipped.url})${verify}`,
              ...(canSee && { image: part('image/png', clipped.png) }),
            };
          } catch (err) {
            return { ok: false, text: err instanceof Error ? err.message : String(err) };
          }
        },
      },
    ],
    [
      'source_search',
      {
        def: fn(
          'source_search',
          "Search the notebook's selected sources. Returns the passages that match best (ranked by the words, any of which may match, case and accents ignored, and by meaning when an embedding model is set) with source, page and the offset to read from. When they miss, search again with other words before saying the sources do not cover it: a synonym, a narrower term, or the term in the sources' own language (a source in one language may not match a query in another language by exact words).",
          { query: { type: 'string' } },
          ['query'],
        ),
        approvalKey: () => null,
        run: async (a) => {
          const q = String(a.query ?? '');
          if (!q.trim()) return { ok: false, text: 'Empty query' };
          const docs = readable(id);
          await ensureIndexed(docs.map((s) => s.id));
          const hits = await hybridSearch(q, docs.map((s) => s.id), RANKED, conv);
          const names = new Map(docs.map((s) => [s.id, s.name]));
          const first = cites.length + 1;
          cites.push(...hits.map((h) => citeOf(h, names.get(h.attachment_id)!)));
          return { ok: true, text: hits.length ? listPassages(hits, names, 'source_read', first).map((t, i) => t + pictureNote(hits[i].attachment_id, hits[i].start, hits[i].text.length)).join('\n\n') : 'No matches.' };
        },
      },
    ],
    [
      'source_read',
      {
        def: fn(
          'source_read',
          `Read a selected source (the text extracted from it). Returns up to ${READ_CHUNK / 1000}k characters from offset.`,
          { name: { type: 'string', description: 'The source as listed, e.g. chapter2.pdf' }, offset: { type: 'number', description: 'Character to start from (default 0)' } },
          ['name'],
        ),
        approvalKey: () => null,
        run: async (a) => {
          const docs = readable(id);
          // shortcut: two sources with the same name read the first; tell them apart by id if that ever matters
          const s = docs.find((x) => x.name === String(a.name));
          if (!s) return { ok: false, text: `No selected source "${String(a.name)}". Sources: ${docs.map((x) => x.name).join(', ') || 'none'}` };
          const from = Math.max(0, Math.floor(Number(a.offset) || 0));
          const stop = Math.min(from + READ_CHUNK, s.text!.length);
          const more = s.text!.length - stop;
          const starts = await pageStarts(s.id);
          const parts = splitReadParts(s.text!, from, stop, starts);
          const moreLine = more > 0 ? `\n…[${more} more characters: call source_read with offset ${stop}]` : '';
          if (parts.length === 1) {
            const p = parts[0];
            cites.push({ attachment_id: s.id, name: s.name, page: p.page, heading: p.heading, start: p.start, length: p.length });
            const label = `[${cites.length}] ${s.name}${p.page ? `, from page ${p.page}` : ''} (cite it as [${cites.length}])`;
            return { ok: true, text: `${label}\n${s.text!.slice(p.start, p.start + p.length)}${moreLine}` };
          }
          const pages = starts ? `, ${pagesLabel(pageAt(starts, from), pageAt(starts, Math.max(from, stop - 1)))}` : '';
          const lines = parts.map((p) => {
            cites.push({ attachment_id: s.id, name: s.name, page: p.page, heading: p.heading, start: p.start, length: p.length });
            const head = `[${cites.length}]${p.page ? ` page ${p.page}` : ''}${p.heading ? ` · ${p.heading}` : ''}`;
            return `${head}\n${s.text!.slice(p.start, p.start + p.length)}`;
          });
          return { ok: true, text: `${s.name}, characters ${from}-${stop} of ${s.text!.length}${pages}; cite each part with its [n]:\n${lines.join('\n')}${moreLine}` };
        },
      },
    ],
    [
      'notebook_create_note',
      {
        def: fn(
          'notebook_create_note',
          'Save a note in this notebook when the user asks for notes, a summary or anything to keep, a file or a document included: a notebook keeps what you write as notes, never as files to download. Markdown, complete. Cite sources as [n] like in your answers: the app lists them at the end of the note, so write no list of sources yourself. It is added unticked, so chats do not read it until the user ticks it.',
          // not `title`: 9Router's Gemini translation drops a property of that name
          { name: { type: 'string', description: 'Its title, short, e.g. Chapter 3 summary' }, content: { type: 'string', description: 'The whole note, in Markdown' } },
          ['name', 'content'],
        ),
        approvalKey: () => null, // only adds a note
        run: async (a) => {
          const title = String(a.name ?? a.title ?? '').trim().slice(0, 200) || 'Note'; // title: the name before
          const { name } = addNote(id, title, withSources(String(a.content ?? ''), cites), false);
          return { ok: true, text: `Saved the note "${name}" in the notebook, unticked: the user finds it under Sources.` };
        },
      },
    ],
  ];
}

// The [n] the answer cites, checked against the passages this reply was given: the ones that match go with the
// message so the user can open them; any other number is reported, not dropped. Code is skipped (a[0] is no citation).
// A ```ui block's strings cite too, but not the rest of its JSON ("values":[3,5] is data).
export const CITE = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\](?!\()/g;
export function checkCites(text: string, cites: Cite[]) {
  const used: Record<number, Cite> = {};
  const bad = new Set<number>();
  const prose = text.replace(/```ui[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, json: string) => ` ${(json.match(/"(?:[^"\\]|\\.)*"/g) ?? []).join(' ')} `);
  for (const m of prose.replace(/```[\s\S]*?```|`[^`\n]*`/g, '').matchAll(CITE))
    for (const n of m[1].split(',').map(Number)) {
      if (cites[n - 1]) used[n] = cites[n - 1];
      else bad.add(n);
    }
  return { cites: used, bad: [...bad] };
}

export interface ReadPart {
  start: number;
  length: number;
  page: number | null;
  heading: string;
}

function partHeading(slice: string): string {
  const trimmed = slice.trimStart();
  const nl = trimmed.indexOf('\n');
  const raw = (nl < 0 ? trimmed : trimmed.slice(0, nl)).replace(/^[#•*\-–—\s]+/, '').trim();
  if (raw.length < 2 || raw.length > 80) return '';
  if (/^(?:#|phần|chương|chapter|bài|mục|section|\d+[.)])/i.test(trimmed) || (nl > 0 && !raw.endsWith('.'))) return raw;
  return '';
}

// Cuts a source_read / nb_read slice into fine-grained citation parts: per page for PDFs, or ~2k-char paragraph/section
// blocks for non-PDF documents (Word, Markdown, text, notes).
export function splitReadParts(text: string, from: number, stop: number, starts: number[] | null): ReadPart[] {
  if (stop <= from) return [{ start: from, length: 0, page: starts ? pageAt(starts, from) : null, heading: '' }];
  if (starts) {
    const cuts = [from, ...starts.filter((p) => p > from && p < stop), stop];
    const parts: ReadPart[] = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const at = cuts[i];
      const len = cuts[i + 1] - at;
      if (text.slice(at, at + len).trim()) parts.push({ start: at, length: len, page: pageAt(starts, at), heading: '' });
    }
    return parts.length ? parts : [{ start: from, length: stop - from, page: pageAt(starts, from), heading: '' }];
  }
  if (stop - from <= READ_PART + READ_SNAP) {
    return [{ start: from, length: stop - from, page: null, heading: partHeading(text.slice(from, stop)) }];
  }
  const parts: ReadPart[] = [];
  for (let pos = from; pos < stop; ) {
    if (stop - pos <= READ_PART + READ_SNAP) {
      const slice = text.slice(pos, stop);
      if (slice.trim()) parts.push({ start: pos, length: stop - pos, page: null, heading: partHeading(slice) });
      break;
    }
    const target = pos + READ_PART;
    const lo = Math.max(pos + 200, target - READ_SNAP);
    const hi = Math.min(stop - 1, target + READ_SNAP);
    const window = text.slice(lo, hi);
    let cut = -1;
    for (const sep of ['\n\n', '\n']) {
      let bestDist = Infinity;
      for (let idx = window.indexOf(sep); idx >= 0; idx = window.indexOf(sep, idx + sep.length)) {
        const at = lo + idx + sep.length;
        const dist = Math.abs(at - target);
        if (dist < bestDist) {
          bestDist = dist;
          cut = at;
        }
      }
      if (cut > pos) break;
    }
    if (cut <= pos) cut = target;
    const slice = text.slice(pos, cut);
    if (slice.trim()) parts.push({ start: pos, length: cut - pos, page: null, heading: partHeading(slice) });
    pos = cut;
  }
  return parts.length ? parts : [{ start: from, length: stop - from, page: null, heading: partHeading(text.slice(from, stop)) }];
}

const STOPWORDS = new Set([
  'va', 'la', 'cua', 'cac', 'cho', 'voi', 'trong', 'nhung', 'duoc', 'nhu', 'nay', 'khi', 'tu', 'den', 'theo', 'mot',
  'co', 'khong', 'thi', 'ma', 'de', 'da', 'se', 'bi', 've', 'tren', 'duoi', 'sau', 'truoc', 'nhieu', 'it', 'hon',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were', 'into', 'have', 'has', 'not', 'but', 'you',
  'can', 'may', 'its', 'one', 'two', 'only', 'also', 'when', 'where', 'what', 'which',
]);

function normTokens(s: string): Set<string> {
  const plain = s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
  const out = new Set<string>();
  for (const m of plain.matchAll(/[a-z0-9]{2,}/g)) {
    if (!STOPWORDS.has(m[0])) out.add(m[0]);
  }
  return out;
}

function overlapScore(claim: Set<string>, passage: Set<string>): number {
  if (!claim.size || !passage.size) return 0;
  let hit = 0;
  for (const t of claim) if (passage.has(t)) hit++;
  return hit / claim.size;
}

// Flags citations where the citing claim barely overlaps the cited passage while strongly matching another passage in
// the same reply (positive cross-passage evidence avoids false positives on cross-language Vietnamese/English citations).
export function flagSuspectCites(
  text: string,
  used: Record<number, Cite>,
  allCites: Cite[],
  readText?: (attachmentId: string) => string | null,
): Record<number, SuspectCite> | undefined {
  if (allCites.length < 2 || !Object.keys(used).length) return undefined;
  const cache = new Map<string, string | null>();
  const textOf = (id: string) => {
    if (cache.has(id)) return cache.get(id)!;
    const val = readText ? readText(id) : (get<{ text: string | null }>('SELECT text FROM attachments WHERE id = ?', id)?.text ?? null);
    cache.set(id, val);
    return val;
  };
  const passageCache = new Map<number, Set<string>>();
  const tokensOf = (idx: number) => {
    if (passageCache.has(idx)) return passageCache.get(idx)!;
    const c = allCites[idx];
    const raw = textOf(c.attachment_id);
    const slice = raw ? raw.slice(c.start, c.start + Math.max(c.length, 200)) : '';
    const tokens = normTokens(`${c.name} ${c.heading} ${slice}`);
    passageCache.set(idx, tokens);
    return tokens;
  };

  const prose = text
    .replace(/```ui[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, json: string) => `\n${(json.match(/"(?:[^"\\]|\\.)*"/g) ?? []).join('\n')}\n`)
    .replace(/```[\s\S]*?```|`[^`\n]*`/g, '');
  const claims = new Map<number, string[]>();
  for (const seg of prose.split(/\n+|(?<=[.!?])\s+/)) {
    const nums = new Set<number>();
    for (const m of seg.matchAll(CITE)) {
      for (const n of m[1].split(',').map(Number)) if (used[n]) nums.add(n);
    }
    if (!nums.size) continue;
    const clean = seg.replace(CITE, ' ');
    for (const n of nums) {
      const list = claims.get(n) ?? [];
      list.push(clean);
      claims.set(n, list);
    }
  }

  const suspect: Record<number, SuspectCite> = {};
  for (const [key, cited] of Object.entries(used)) {
    const n = Number(key);
    const claimTokens = normTokens((claims.get(n) ?? []).join(' '));
    if (claimTokens.size < 5) continue;
    const citedScore = overlapScore(claimTokens, tokensOf(n - 1));
    if (citedScore >= 0.12) continue;

    let bestM = 0;
    let bestScore = 0;
    for (let i = 0; i < allCites.length; i++) {
      if (i === n - 1) continue;
      const cand = allCites[i];
      if (cand.attachment_id === cited.attachment_id && Math.abs(cand.start - cited.start) < 500) continue;
      const score = overlapScore(claimTokens, tokensOf(i));
      if (score > bestScore) {
        bestScore = score;
        bestM = i + 1;
      }
    }
    if (bestM && bestScore >= 0.28 && bestScore >= citedScore * 2.5) {
      const b = allCites[bestM - 1];
      suspect[n] = { better: bestM, label: `${b.name}${b.page ? `, p.${b.page}` : b.heading ? ` · ${b.heading}` : ''}` };
    }
  }
  return Object.keys(suspect).length ? suspect : undefined;
}
