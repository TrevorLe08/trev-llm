import { randomUUID } from 'node:crypto';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { all, get, run, type ProviderRow, type StudioOutputRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { getProvider } from '../models/providers.ts';
import { addUsage, askJson, citeRefs, compareMarkdown, lookAt, paramsFor, pickDocs, type Compare } from './compare.ts';
import { estTokens } from './context.ts';
import { addNote, notebookSources } from './notebooks.ts';
import { picturesIn } from '../rag/images.ts';
import { checkPaidRequest } from './paid-guard.ts';
import { assertMayUse } from './privacy.ts';
import { convOf, running, STUDIO_SYSTEM, studioSample, verifyCites } from './studio.ts';
import { PLAIN_WORDS, UI_FORMAT } from './ui-blocks.ts';
import { parseUi } from '../../../client/src/components/ui-intelligent/parse.ts';

// Research report (Studio kind "research", STORM made small): the person writes a question and edits an outline the
// model suggests; then each section is written in a call of its own from the passages nearest its query (SECTION_ROOM
// tokens), every point with a quote checked against its source; then the opening and the conclusion from the sections
// alone, never the sources again. The report is saved as a note that is not ticked. A section that fails fails the
// report, and Retry writes only the sections not done.
const SECTION_ROOM = 6000; // tokens of passages one section is written from
const OUTLINE_ROOM = 6000; // tokens of all the sources read to suggest an outline
const TABLE_ROOM = 3000; // tokens of a compare table read with them
const MAX_SECTIONS = 10;
const MAX_POINT = 1500; // characters

export const TEMPLATES = {
  briefing: 'a briefing: the key facts and what they mean, for someone who has to decide or act on them',
  review: 'a literature review: what the sources study, how, what they find, where they agree or disagree, and what is still open',
  compare: 'a comparison of the sources: section by section, how each one answers and where they differ',
  custom: "the report the person describes below",
} as const;
type Template = keyof typeof TEMPLATES;
// How much it holds: standard; detailed (more sections and points, each explained, from more passages); interactive
// (standard, and a section may hold a ```ui view and suggest a Studio item to make for it, shown where it belongs)
export const DEPTHS = ['standard', 'detailed', 'interactive'] as const;
type Depth = (typeof DEPTHS)[number];
const DETAILED_ROOM = 10_000; // tokens of passages a detailed section is written from
// The Studio kinds a section may suggest: those made for one topic (client Research.tsx SUGGESTED)
// what each is for, as the model is told
const SUGGEST = {
  mindmap: 'how its ideas connect',
  quiz: 'to test it',
  flashcards: 'terms or facts to remember',
  infographic: 'numbers and facts at a glance',
  studyguide: 'key terms, questions and points to revise',
  slides: 'a short deck to present it',
  podcast: 'a talk to listen to about it',
  video: 'a narrated explainer of it',
} as const;
export const SUGGEST_KINDS = Object.keys(SUGGEST) as [keyof typeof SUGGEST, ...(keyof typeof SUGGEST)[]];
export interface ResearchSuggest {
  kind: (typeof SUGGEST_KINDS)[number];
  title: string;
  topic: string; // what it is made about, put in the Studio dialog's box
}

export interface ResearchPoint {
  text: string;
  source: string;
  quote: string;
  verified: boolean;
  page: number | null;
  attachment_id?: string;
  start?: number;
  length?: number;
}
// A table the model drew from the sources for a section, its quote checked like a point's.
export interface ResearchTable {
  caption: string;
  columns: string[];
  rows: string[][];
  source: string;
  quote: string;
  verified: boolean;
  page: number | null;
}
// A picture of the source itself (a figure of the PDF), from where the section's first checked passages are: no model draws it.
export interface ResearchFigure {
  id: string; // served at /api/uploads/:id
  width: number;
  height: number;
  source: string;
  page: number | null;
}
export interface ResearchSection {
  id: string;
  heading: string;
  query: string; // what its passages are searched with
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
  points?: ResearchPoint[];
  table?: ResearchTable;
  figure?: ResearchFigure;
  ui?: string; // interactive: a ```ui block's JSON, checked by the client's parser
  suggest?: ResearchSuggest; // interactive: a Studio item to make for this section
  made?: string; // the Studio item made from suggest, shown in its place
}
export interface Research {
  title: string;
  question: string;
  template: Template;
  instructions: string;
  depth?: Depth; // none: standard (made before depths)
  sections: ResearchSection[];
  intro?: string;
  conclusionHeading?: string;
  conclusion?: string;
  noteId?: string; // the note it was saved as
}

const Heading = z.string().trim().min(1).max(200);
const OutlineItem = z.object({ heading: Heading, query: z.string().trim().max(300).default('') });
const Shared = {
  question: z.string().trim().min(1).max(2000),
  template: z.enum(['briefing', 'review', 'compare', 'custom']).default('briefing'),
  instructions: z.string().trim().max(2000).default(''),
  sources: z.array(z.string().min(1)).max(500).optional(),
  language: z.string().trim().min(1).max(40).optional(),
  depth: z.enum(DEPTHS).default('standard'),
};
const needsWords = (b: { template: string; instructions: string }) => b.template !== 'custom' || !!b.instructions;
const CUSTOM_ASK = { message: 'Say what the report should be: the custom template needs a request.', path: ['instructions'] };
export const OutlineAsk = z.object({ ...Shared, compareId: z.string().min(1).optional() }).refine(needsWords, CUSTOM_ASK);
export const ResearchStart = z
  .object({ ...Shared, outline: z.array(OutlineItem).min(2).max(MAX_SECTIONS), thinking: z.enum(['none', 'low', 'medium', 'high']).optional() })
  .refine(needsWords, CUSTOM_ASK);
type Options = { topic: string; sources: string[]; language?: string; thinking?: 'none' | 'low' | 'medium' | 'high' }; // topic: the question, shown as its prompt

const tryContentOf = (id: string) => {
  const row = get<{ content: string | null }>('SELECT content FROM studio_outputs WHERE id = ?', id);
  return row?.content ? (JSON.parse(row.content) as Research) : null;
};
const contentOf = (id: string) => tryContentOf(id)!;
const save = (id: string, r: Research) => run('UPDATE studio_outputs SET content = ?, title = ?, updated_at = ? WHERE id = ?', JSON.stringify(r), r.title, Date.now(), id);
const kindAsk = (r: { question: string; template: Template; instructions: string }) =>
  `The research question: ${r.question}\nThe report is ${TEMPLATES[r.template]}.${r.instructions ? `\nWhat the person asks of it: ${r.instructions}` : ''}\n`;
const languageOf = (language?: string) => language ?? 'the language of the research question';

// The outline to start from: the question, the template, a short look at each source and, if picked, a compare table of
// this notebook (its values and the sources they come from). Answered once written.
const OUTLINE_EXAMPLE = '{"sections": [{"heading": "a section title", "query": "words to search the sources with for it"}]}';
export async function suggestOutline(notebookId: string, provider: ProviderRow, model: string, b: z.infer<typeof OutlineAsk>, signal: AbortSignal) {
  const docs = pickDocs(notebookId, b.sources);
  if (!docs.length) throw new HttpError(400, 'No source is ticked: tick the sources to read, then try again.');
  let table = '';
  if (b.compareId) {
    const t = get<StudioOutputRow>("SELECT * FROM studio_outputs WHERE id = ? AND notebook_id = ? AND kind = 'compare'", b.compareId, notebookId);
    if (!t?.content) throw new HttpError(404, 'Compare table not found');
    const md = compareMarkdown(JSON.parse(t.content) as Compare);
    const n = estTokens(md);
    table = `\n\nA compare table made from these sources:\n${n > TABLE_ROOM ? md.slice(0, Math.floor((md.length * TABLE_ROOM) / n)) : md}`;
  }
  const base: ChatCompletionMessageParam[] = [
    { role: 'system', content: STUDIO_SYSTEM },
    {
      role: 'user',
      content:
        `${lookAt(docs, OUTLINE_ROOM).join('\n\n')}${table}\n\n---\n\n${kindAsk(b)}` +
        `Suggest its outline: ${b.depth === 'detailed' ? '6 to 10' : '4 to 8'} sections in the order they are read, not counting the opening and the conclusion (they are written later). ` +
        '"heading": the section title; "query": a few words to search the sources with for what goes in it. Use only what these sources cover. ' +
        `Write in ${languageOf(b.language)}. Reply with one JSON object and nothing else, in this shape:\n${OUTLINE_EXAMPLE}`,
    },
  ];
  const shape = z.object({ sections: z.array(OutlineItem).min(2).max(MAX_SECTIONS * 2) });
  const use = { kind: 'studio' as const, notebookId, explicit: true };
  try {
    const v = await askJson(provider, model, await paramsFor(provider, model, 'low'), base, shape, OUTLINE_EXAMPLE, signal, use, () => {});
    return v.sections.slice(0, MAX_SECTIONS).map((s) => ({ heading: s.heading, query: s.query || s.heading }));
  } catch (err) {
    throw new HttpError(signal.aborted ? 499 : 502, signal.aborted ? 'Stopped' : `The outline could not be made: ${(err as Error).message}`);
  }
}

export function startResearch(notebookId: string, provider: ProviderRow, model: string, b: z.infer<typeof ResearchStart>, conversationId: string | null = null) {
  const docs = pickDocs(notebookId, b.sources);
  if (!docs.length) throw new HttpError(400, b.sources?.length ? 'None of the chosen sources has text to read.' : 'No source is ticked: tick the sources to read, then try again.');
  const id = randomUUID();
  const now = Date.now();
  const content: Research = {
    title: b.question.slice(0, 120),
    question: b.question,
    template: b.template,
    instructions: b.instructions,
    depth: b.depth,
    sections: b.outline.map((s) => ({ id: randomUUID().slice(0, 8), heading: s.heading, query: s.query || s.heading, status: 'pending' })),
  };
  const options: Options = { topic: b.question, sources: docs.map((s) => s.id), language: b.language, thinking: b.thinking };
  const used = docs.map((s) => ({ id: s.id, name: s.name, part: 'part' }));
  run(
    "INSERT INTO studio_outputs (id, notebook_id, kind, title, status, content, provider_id, model, options, sources, conversation_id, created_at, updated_at) VALUES (?, ?, 'research', ?, 'done', ?, ?, ?, ?, ?, ?, ?, ?)",
    id, notebookId, content.title, JSON.stringify(content), provider.id, model, JSON.stringify(options), JSON.stringify(used), conversationId, now, now,
  );
  launch(id);
  return id;
}

// Retry: the sections not written, then the opening, the conclusion and the note.
export function retryResearch(id: string) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row || row.kind !== 'research' || !row.content) throw new HttpError(404, 'Not found');
  if (running.has(id)) throw new HttpError(409, 'It is being made now');
  if (row.status !== 'error') throw new HttpError(400, 'Only an item that failed can be tried again');
  launch(id);
}

function launch(id: string) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id)!;
  const provider = getProvider(row.provider_id); // gone: 404, and the report stays as it was
  assertMayUse(provider, convOf(row.conversation_id));
  checkPaidRequest(provider, { kind: 'studio', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
  run("UPDATE studio_outputs SET status = 'running', error = NULL, progress = '', updated_at = ? WHERE id = ?", Date.now(), id);
  const ac = new AbortController();
  running.set(id, ac);
  void work(id, row, provider, ac.signal)
    .catch((err) => {
      if (!ac.signal.aborted) run("UPDATE studio_outputs SET status = 'error', error = ?, updated_at = ? WHERE id = ?", err instanceof Error ? err.message : String(err), Date.now(), id);
    })
    .finally(() => running.delete(id));
}

const POINTS_EXAMPLE = '{"points": [{"text": "one point in one to three sentences", "source": "the file name", "quote": "words copied exactly from that source"}]}';
const Cell = z.union([z.string(), z.number(), z.boolean(), z.null()]).transform((v) => String(v ?? '').trim().slice(0, 300));
const Table = z.object({
  caption: z.string().trim().min(1).max(200),
  columns: z.array(z.string().trim().min(1).max(80)).min(2).max(6),
  rows: z.array(z.array(Cell)).min(1).max(12),
  source: z.string().trim().default(''),
  quote: z.string().trim().default(''),
});
const Points = z.object({
  points: z
    .array(z.object({ text: z.string().trim().min(1).max(MAX_POINT), source: z.string().trim().default(''), quote: z.string().trim().default('') }))
    .min(1)
    .max(12),
  table: Table.nullish().catch(undefined), // a table that cannot be used is left out, the points are kept
  // interactive: a view and a Studio item, each left out when it cannot be used
  ui: z.unknown().optional(),
  suggest: z.object({ kind: z.enum(SUGGEST_KINDS), title: z.string().trim().min(1).max(120), topic: z.string().trim().min(1).max(500) }).nullish().catch(undefined),
});
// A ```ui block the model gave as an object or as its JSON text: kept only if the client can draw it, and never a form
// (its answers would go nowhere in a report), a study block or a mind map, also inside tabs or a section (flashcards, a
// quiz and a mind map are Studio items, suggested instead: a second map beside one made in Studio said it twice).
const LEFT_OUT = /"type"\s*:\s*"(form|study|mindmap)"/;
export function uiOf(v: unknown): string | undefined {
  const json = typeof v === 'string' ? v.trim() : v && typeof v === 'object' ? JSON.stringify(v) : '';
  if (!json) return undefined;
  const r = parseUi(json);
  return 'block' in r && !LEFT_OUT.test(json) ? json : undefined;
}
const TABLE_ASK =
  'Only when the sources give numbers or several items worth setting side by side for this section (sizes, speeds, times, kinds with their traits), also give "table": ' +
  '{"caption": "what it shows", "columns": ["2 to 6 headings"], "rows": [["one value per column"]], "source": "the file name", "quote": "10 to 40 words copied exactly from that source that back its values"}, ' +
  'every value from the sources (one row per item, at most 12); otherwise leave "table" out. ';
const POINTS_ASK = {
  standard: '2 to 8 points in the order they are read',
  detailed: '4 to 12 points in the order they are read, covering it fully',
} as const;
const POINT_ASK = {
  standard: '"text": one point in one to three sentences, with its numbers and conditions',
  detailed: '"text": one point in two to four sentences that explain each term it uses and give the example, number or condition the sources give',
} as const;
// used: what the sections before it suggested, so the report does not suggest flashcards five times
const interactiveAsk = (used: string[]) =>
  'This report is interactive. Where a view shows this section better than prose (numbers to compare, a trend, steps, events in time, alternatives, items with traits, a formula to try), also give "ui": one object in the format below, built only from what the sources say, not the values of its "table" again; no "form", "study" or "mindmap" blocks (flashcards, quizzes and mind maps go in "suggest"); otherwise leave "ui" out. ' +
  `Where making something would help to learn this section, also give "suggest": {"kind": one of ${Object.entries(SUGGEST).map(([k, v]) => `"${k}" (${v})`).join(', ')}, "title": "a short title", "topic": "one or two sentences: what it should be about"}; at most one, the kind that fits this section best, otherwise leave "suggest" out.` +
  (used.length ? ` Earlier sections already suggest: ${used.join(', ')}; pick another kind unless that one fits far better.` : '') +
  '\nThe "ui" format:\n' +
  UI_FORMAT +
  '\n';
const MIN_FIGURE = 120; // pixels a side: smaller is a logo or an icon, not a figure

// The first picture of the source near the section's checked passages, not shown in an earlier section.
function figureFor(points: ResearchPoint[], taken: Set<string>): ResearchFigure | undefined {
  for (const p of points) {
    if (!p.verified || !p.attachment_id || p.start === undefined) continue;
    const pic = picturesIn(p.attachment_id, p.start, p.length ?? 1).find((x) => !taken.has(x.id) && x.width >= MIN_FIGURE && x.height >= MIN_FIGURE);
    if (pic) return { ...pic, source: p.source, page: p.page };
  }
}
const ENDS_EXAMPLE = '{"title": "the report title", "intro": "the opening paragraph", "conclusion_heading": "Conclusion", "conclusion": "the conclusion"}';
const Ends = z.object({
  title: z.string().trim().min(1).max(200),
  intro: z.string().trim().min(1).max(3000),
  conclusion_heading: z.string().trim().min(1).max(100).default('Conclusion'),
  conclusion: z.string().trim().min(1).max(3000),
});

async function work(id: string, row: StudioOutputRow, provider: ProviderRow, signal: AbortSignal) {
  const o = JSON.parse(row.options) as Options;
  const use = { kind: 'studio' as const, notebookId: row.notebook_id, conversationId: row.conversation_id, explicit: true, bypassScope: id };
  const onUsage = (u?: Parameters<typeof addUsage>[1]) => addUsage(id, u);
  let params: object = {};
  try {
    params = await paramsFor(provider, row.model, o.thinking);
  } catch {
    // its settings could not be read: the defaults
  }
  if (signal.aborted) return;
  const r = tryContentOf(id);
  if (!r) return;
  const docs = notebookSources(row.notebook_id).filter((s) => o.sources.includes(s.id) && s.text !== null);
  const todo = r.sections.filter((s) => s.status !== 'done');
  for (const [i, s] of todo.entries()) {
    if (signal.aborted) return;
    run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Writing ${s.heading} (${i + 1}/${todo.length})`, Date.now(), id);
    Object.assign(s, { status: 'running', error: undefined });
    save(id, r);
    try {
      if (!docs.length) throw new Error('None of its sources is in the notebook any more.');
      const depth = r.depth ?? 'standard';
      const words = depth === 'detailed' ? 'detailed' : 'standard';
      const sample = await studioSample(docs, depth === 'detailed' ? DETAILED_ROOM : SECTION_ROOM, s.query);
      if (!sample.text) throw new Error('Nothing in the sources matches this section.');
      const others = r.sections.filter((x) => x.id !== s.id).map((x) => `- ${x.heading}`).join('\n');
      const base: ChatCompletionMessageParam[] = [
        { role: 'system', content: STUDIO_SYSTEM },
        {
          role: 'user',
          content:
            `${sample.text}\n\n---\n\n${kindAsk(r)}Write its section "${s.heading}" from these sources only: ${POINTS_ASK[words]}.` +
            `${others ? ` The other sections cover the rest; do not repeat them:\n${others}\n` : ' '}` +
            POINT_ASK[words] +
            ', in Markdown ($…$ for maths, `backticks` for code; ' +
            PLAIN_WORDS +
            '); ' +
            '"source": the source file name exactly as after "--- Source:"; "quote": 10 to 40 words copied exactly from that source that back the point. Never quote a summary written by AI. ' +
            TABLE_ASK +
            (depth === 'interactive' ? interactiveAsk(r.sections.flatMap((x) => (x.id !== s.id && x.suggest ? [x.suggest.kind] : []))) : '') +
            `Write the points in ${languageOf(o.language)}; the quotes stay in the source's own words. Reply with one JSON object and nothing else, in this shape:\n${POINTS_EXAMPLE}`,
        },
      ];
      const v = await askJson(provider, row.model, params, base, Points, POINTS_EXAMPLE, signal, use, onUsage);
      const points = await verifyCites(docs, v.points);
      let table: ResearchTable | undefined;
      if (v.table) {
        const { columns } = v.table;
        const rows = v.table.rows.filter((x) => x.some(Boolean)).map((x) => columns.map((_, k) => x[k] ?? '')); // one value per column
        const [checked] = await verifyCites(docs, [{ source: v.table.source, quote: v.table.quote }]);
        if (rows.length) table = { caption: v.table.caption, columns, rows, ...checked, quote: v.table.quote };
      }
      const taken = new Set(r.sections.flatMap((x) => (x.id !== s.id && x.figure ? [x.figure.id] : [])));
      const extra = depth === 'interactive' ? { ui: uiOf(v.ui), suggest: v.suggest ?? undefined } : {};
      Object.assign(s, { status: 'done', points, table, figure: figureFor(points, taken), ...extra });
    } catch (err) {
      if (signal.aborted) return;
      Object.assign(s, { status: 'error', error: err instanceof Error ? err.message : String(err) });
    }
    save(id, r);
  }
  const failed = r.sections.filter((s) => s.status !== 'done').length;
  if (failed) return fail(id, `${failed} of ${r.sections.length} sections could not be written: Retry writes only those.`);

  // the opening and the conclusion, from the sections as written (no quotes, no sources)
  try {
    run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', 'Writing the opening and the conclusion', Date.now(), id);
    const written = r.sections.map((s) => `## ${s.heading}\n${s.points!.map((p) => `- ${p.text}`).join('\n')}`).join('\n\n');
    const base: ChatCompletionMessageParam[] = [
      { role: 'system', content: STUDIO_SYSTEM },
      {
        role: 'user',
        content:
          `${kindAsk(r)}Its sections, as written:\n\n${written}\n\n---\n\n` +
          'Write from these sections only, adding nothing they do not say: "title": the report title; "intro": one opening paragraph saying what the report answers and how it is laid out; ' +
          '"conclusion_heading": the word for Conclusion; "conclusion": one or two paragraphs answering the research question, saying where the sections agree, disagree or leave it open. ' +
          `Write in ${languageOf(o.language)}. Reply with one JSON object and nothing else, in this shape:\n${ENDS_EXAMPLE}`,
      },
    ];
    const v = await askJson(provider, row.model, params, base, Ends, ENDS_EXAMPLE, signal, use, onUsage);
    Object.assign(r, { title: v.title, intro: v.intro, conclusionHeading: v.conclusion_heading, conclusion: v.conclusion });
    if (signal.aborted) return; // deleted meanwhile: no note left behind
    r.noteId = addNote(row.notebook_id, r.title, researchMarkdown(r, o.language), false).id;
    save(id, r);
    run("UPDATE studio_outputs SET status = 'done', progress = '', updated_at = ? WHERE id = ?", Date.now(), id);
  } catch (err) {
    if (signal.aborted) return;
    fail(id, err instanceof Error ? err.message : String(err));
  }
}
const fail = (id: string, error: string) => run("UPDATE studio_outputs SET status = 'error', error = ?, progress = '', updated_at = ? WHERE id = ?", error, Date.now(), id);

// The words of the captions, in the report's language: Vietnamese when picked, or (no language picked) when the question
// is written in it; else English (client Research.tsx captionWords).
const VIETNAMESE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
export const captionWords = (language: string | undefined, question: string) =>
  language === 'Vietnamese' || (!language && VIETNAMESE.test(question)) ? { figure: 'Hình', table: 'Bảng', from: 'Nguồn:', page: 'trang' } : { figure: 'Figure', table: 'Table', from: 'From', page: 'page' };

// Points read as prose: this many to a paragraph (client Research.tsx PER_PARAGRAPH)
const PER_PARAGRAPH = 3;
const paragraphs = <T,>(points: T[]) => Array.from({ length: Math.ceil(points.length / PER_PARAGRAPH) }, (_, i) => points.slice(i * PER_PARAGRAPH, (i + 1) * PER_PARAGRAPH));

// The note: one ## per section (so a section can later be edited alone), [n] after each checked point, then its table
// and its figure, numbered through the report.
export function researchMarkdown(r: Research, language?: string) {
  const w = captionWords(language, r.question);
  const { ref, list } = citeRefs();
  const cite = (c: { verified: boolean; source: string; page: number | null }) => (c.verified ? ref(c) : ' *(not verified)*');
  const point = (p: ResearchPoint) => p.text + cite(p);
  const esc = (v: string) => v.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
  let [tables, figures] = [0, 0];
  const sections = r.sections.map((s) => {
    const parts = [`## ${s.heading}`, ...paragraphs(s.points ?? []).map((ps) => ps.map(point).join(' '))];
    if (s.table) {
      const t = s.table;
      parts.push(`*${w.table} ${++tables}. ${esc(t.caption)}*${cite(t)}\n\n| ${t.columns.map(esc).join(' | ')} |\n|${t.columns.map(() => '---').join('|')}|\n${t.rows.map((x) => `| ${x.map(esc).join(' | ')} |`).join('\n')}`);
    }
    if (s.ui) parts.push(`\`\`\`ui\n${s.ui}\n\`\`\``);
    if (s.figure) parts.push(`![${w.figure} ${++figures}. ${w.from} ${s.figure.source}${s.figure.page ? `, ${w.page} ${s.figure.page}` : ''}](/api/uploads/${s.figure.id})`);
    return parts.join('\n\n');
  });
  return [`**Research question:** ${r.question}`, r.intro, ...sections, r.conclusion && `## ${r.conclusionHeading ?? 'Conclusion'}\n\n${r.conclusion}`].filter(Boolean).join('\n\n') + `\n${list()}`;
}

// The Studio item made from a section's suggestion, shown in its place in the report.
export function setMade(notebookId: string, outputId: string, sectionId: string, itemId: string) {
  const row = get<StudioOutputRow>("SELECT * FROM studio_outputs WHERE id = ? AND notebook_id = ? AND kind = 'research'", outputId, notebookId);
  if (!row?.content) throw new HttpError(404, 'Not found');
  if (running.has(outputId)) throw new HttpError(409, 'The report is being written: add it once it is done'); // its writer would save over it
  const r = JSON.parse(row.content) as Research;
  const s = r.sections.find((x) => x.id === sectionId);
  if (!s?.suggest) throw new HttpError(400, 'That section suggests nothing to make');
  if (!get('SELECT 1 FROM studio_outputs WHERE id = ? AND notebook_id = ? AND kind = ?', itemId, notebookId, s.suggest.kind)) throw new HttpError(400, `No ${s.suggest.kind} ${itemId} in this notebook`);
  s.made = itemId;
  save(outputId, r);
}

// A server stopped mid-way: studio.ts marked the report failed; the section being written then failed too (Retry).
for (const x of all<{ id: string; content: string }>("SELECT id, content FROM studio_outputs WHERE kind = 'research' AND status = 'error' AND content IS NOT NULL")) {
  const r = JSON.parse(x.content) as Research;
  if (!r.sections.some((s) => s.status === 'running')) continue;
  for (const s of r.sections) if (s.status === 'running') Object.assign(s, { status: 'error', error: 'Stopped: the app was restarted while this was being written.' });
  run('UPDATE studio_outputs SET content = ? WHERE id = ?', JSON.stringify(r), x.id);
}
