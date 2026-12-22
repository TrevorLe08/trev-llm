import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { all, DATA_DIR, get, run, UPLOAD_DIR, type ConversationRow, type ProviderRow, type StudioOutputRow } from '../core/db.ts';
import { pageAt } from '../core/documents.ts';
import { friendlyError, HttpError, isSafeId, outOfCredit, transient } from '../core/http.ts';
import { defaultVoices, heygenVoicesOf, speak, speechMarksAny, spokenLanguage, speechText, voiceChoice, voiceOf, voicesFor, type Sound, type SpeechMarks } from './speech.ts';
import { imageChoice, makeImage } from './images.ts';
import { choiceProvider } from '../models/endpoint.ts';
import { settingsFor } from '../models/model-settings.ts';
import { effortParams, getProvider, listModels, type ModelInfo } from '../models/providers.ts';
import { checkPaidRequest } from './paid-guard.ts';
import { assertMayUse } from './privacy.ts';
import { ensureIndexed, sourceChunks, type Passage } from '../rag/chunks.ts';
import { hybridSearch } from '../rag/embed.ts';
import { CLIP_RENDER, cropImagePng, parseClipBox } from '../rag/clip.ts';
import { aboutPicture, sourcePicturesOf } from '../rag/images.ts';
import { ocrModelChoice } from '../rag/ocr-vision.ts';
import { pagePng } from '../rag/ocr.ts';
import { pageStarts } from '../routes/uploads.ts';
import type { Entry } from '../tools/index.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { estTokens } from './context.ts';
import { markdownDeck, SLIDES_FORMAT } from './office.ts';
import { LOOKS, lookName, type Deck, type DeckSlide, type Look } from './slides.ts';
import { mathAsText } from './latex-text.ts';
import { notebookSources, readable, type Source } from './notebooks.ts';
import { fileBudget, fn } from './projects.ts';
import { Params, apiParams } from './schema.ts';
import { MIN_SOURCE, freshSummaries, pagesLabel, type SummaryRow } from './summaries.ts';
import { cutOff, streamRound } from './stream.ts';
import { slidesVideo } from './video-file.ts';
import { slideFrames } from './video-render.ts';
import { MATH_STYLE, PLAIN_WORDS, UI_FORMAT } from './ui-blocks.ts';
// shortcut: read from the client's folder (the app has no shared package); move it to one if a third user appears
import { parseUi } from '../../../client/src/components/ui-intelligent/parse.ts';

// Studio: things made from a notebook's ticked sources in one model call (key points, flashcards, quizzes, reports,
// a data table). Every kind is a request plus the JSON shape the answer must have; the pipeline is shared: the
// sources (cut to the model's budget) → one call → check the shape → up to two more tries, told what was wrong → save.
const MAX_TRIES = 3; // an outage costs nothing, so it may be tried this often
const MAX_PAID = 2; // answers the model wrote that could not be used: each is paid for in full, 30k tokens for a long quiz
const [MIN_QUESTIONS, MAX_QUESTIONS] = [3, 50];
const MAX_BULLET = 120; // characters in a slide's bullet: about 7 words, with room for long Vietnamese words
const [VARIED_FROM, VARIED_LAYOUTS] = [5, 3]; // a deck this long needs that many kinds of slide, or it reads as one template
const RETRY_MS = Number(process.env.STUDIO_RETRY_MS ?? 1500); // wait before trying again after an error, times the try
const MIN_ROOM = 200; // tokens: less room left than this and a source is left out rather than sent as a scrap
export const STUDIO_ROOM_CLOUD = 12_000; // tokens of sources per call, whatever the model's window: more is paid on every try and does not make better cards
export const OVERVIEW_ROOM_CLOUD = 30_000; // for what has to cover whole books (Kind.room), while a big source has no summaries to read instead
export const STUDIO_ROOM_LOCAL = 6_000; // smaller cap for local GPUs (e.g. 8 GB VRAM) so KV cache stays off system RAM
export const OVERVIEW_ROOM_LOCAL = 10_000;
const STUDIO_ROOM = STUDIO_ROOM_CLOUD;
const OVERVIEW_ROOM = OVERVIEW_ROOM_CLOUD;

/** Caps Studio source tokens per provider tier (`local` vs `cloud`) and model context window. */
export function studioBudget(
  kind: Pick<Kind, 'room'>,
  provider: Pick<ProviderRow, 'location'>,
  info: ModelInfo | undefined,
  unsummarised: boolean,
): number {
  const local = provider.location === 'local';
  const cap = kind.room && unsummarised ? (local ? OVERVIEW_ROOM_LOCAL : OVERVIEW_ROOM_CLOUD) : local ? STUDIO_ROOM_LOCAL : STUDIO_ROOM_CLOUD;
  return Math.min(fileBudget(info), cap);
}
export const STUDIO_SYSTEM = "You make study material from the user's documents. Use only what the sources say. Reply with one JSON object and nothing else.";
const TOPIC_MIN_SCORE = 0.3; // of the best passage's score, for the passages that match the chosen topic

// What the person chose in the Studio dialog; all optional (the dialog's defaults). count: how many cards or questions
// (kinds with `counts`); language: a language name, none = the sources' own; topic: what to focus on, in their words;
// sources: the ids to use, none = the ticked ones; ui: Interactive answers is on, so reports may hold ```ui blocks.
export const POSTER_STYLES = LOOKS; // an infographic's styles: the slides' looks (client lib/infographic.ts STYLES draws them)
export const POSTER_ASPECTS = ['portrait', 'landscape', 'square'] as const;
export type PosterAspect = (typeof POSTER_ASPECTS)[number];
export const StudioOptions = z.object({
  count: z.enum(['brief', 'fewer', 'standard', 'more']).optional(), // brief: a video of about a minute (any other kind: standard)
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  language: z.string().trim().min(1).max(40).optional(),
  topic: z.string().trim().max(2000).optional(),
  sources: z.array(z.string().min(1)).max(500).optional(),
  ui: z.boolean().optional(),
  thinking: z.enum(['none', 'low', 'medium', 'high']).optional(), // how much a reasoning model may think; absent = low
  extend: z.boolean().optional(), // quiz: new problems developed from the sources and linking them (Kind.extendAsk)
  questionTypes: z.array(z.enum(['single', 'multi', 'cloze', 'match'])).min(1).max(4).optional(), // quiz: the kinds of question (TYPE_ASK); absent = single, as before
  extras: z.array(z.enum(['summary', 'keypoints', 'faq', 'table'])).max(4).optional(), // study guide: parts made in the same call (EXTRAS)
  style: z.enum(['talk', 'brief', 'critique', 'debate', 'talkshow', 'lesson']).optional(), // podcast: its format (PODCAST_FORMATS); absent = talk, the deep dive
  speakers: z.number().int().min(1).max(4).optional(), // podcast: how many voices (podcastSpeakers keeps it within the style's range)
  voices: z.array(z.string().trim().max(100)).max(4).optional(), // podcast: each speaker's voice (chat/speech.ts); none or '' = taking turns female and male
  look: z.enum(['auto', ...LOOKS]).optional(), // slides, video: how the slides look; absent or auto = the model picks (Style: line)
  pictures: z.enum(['default', 'more']).optional(), // slides, video: how many drawn pictures (picturesMax)
  poster: z.enum(['auto', ...POSTER_STYLES]).optional(), // infographic: its style; absent or auto = the model picks
  aspect: z.enum(POSTER_ASPECTS).optional(), // infographic: layout aspect ratio (portrait default, landscape, square)
  deckFormat: z.enum(['presenter', 'detailed']).optional(), // slides: shown behind a speaker, or read on their own (FORMAT_ASK); absent = as before
  // slides, video: stop once the slides are written (status 'outline'), for the person to read and change them before
  // the pictures are drawn and the narration read, what costs the most (continueStudio)
  review: z.boolean().optional(),
});
export type StudioOptions = z.infer<typeof StudioOptions>;
const DIFFICULTY = {
  easy: 'Keep it easy: basic facts and definitions, asked plainly.',
  hard: 'Make it hard: ask about understanding, comparing and applying the ideas, not only recalling facts.',
};

interface Kind {
  label: string;
  ask: string; // "{n}" is the number of items for the count chosen (counts)
  extendAsk?: string; // used instead of ask in Extend mode
  most?: number; // the most items it may have, whatever the user's request says
  uiAsk?: string; // added to ask while Interactive answers is on
  room?: number; // tokens of sources instead of STUDIO_ROOM while a big source has no summaries; with them, it reads those first
  extras?: boolean; // takes StudioOptions.extras (the study guide)
  counts?: Record<'fewer' | 'standard' | 'more', string> & { brief?: string };
  shape: z.ZodType<{ title: string }>;
  example: string;
  askFor?: (o: StudioOptions) => string; // instead of ask, when the request depends on the choices (a podcast's style and speakers)
  shapeFor?: (o: StudioOptions) => z.ZodType<{ title: string }>; // instead of shape, likewise
  exampleFor?: (o: StudioOptions) => string; // instead of example, likewise
  record?: boolean; // read aloud once written (recordPodcast)
  narrate?: boolean; // a video: the title and each slide's note read aloud once written (narrateVideo)
  illustrate?: boolean; // a deck: the slides' Image: lines drawn by the Image tab's model, when one is picked (illustrate)
  // after the shape is right: what the app adds or fixes before saving (the quotes checked against the sources)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check?: (value: any, docs: Source[]) => Promise<{ title: string }>;
}

// What every flashcard and question cites: the source file and a passage copied from it. The app looks the passage up in
// that source (verified, and its page); one that is not there is kept but marked, never trusted.
const Cited = { source: z.string().trim().min(1), quote: z.string().trim().min(1) };
const CITE_QUOTE = ' For each one give "source": the source file name exactly as after "--- Source:", and "quote": 10 to 40 words copied exactly from that source that back the answer.';
const CITE_ASK = CITE_QUOTE + ' Spread them over the sources and over each source from start to end, not only its beginning.';
// After CITE_ASK, whose "from start to end" otherwise sends a model into the appendix.
const MAIN_ONLY = ' Leave out side parts (cover, author or teacher, table of contents, course organisation, references, appendix) unless the user asks for them below.';
// The views draw these fields as Markdown with code highlighting and KaTeX: without this, code came as one line with
// "1: #include … 2: …" numbers in it.
const MARKDOWN_ASK =
  ' Every text field is Markdown. Code of more than one line goes in a fenced block with its language, one line of code per line as it would be written, ' +
  'never numbered (inside the JSON string a line break is \\n): "```cpp\\n#include <iostream>\\nint main() {\\n    std::cout << \\"Hi\\";\\n}\\n```". ' +
  'A name or keyword from code, or one short expression of code, goes in `backticks`. ' +
  PLAIN_WORDS +
  ' ' +
  MATH_STYLE +
  ' Inside the JSON every backslash is doubled: "$$\\\\dfrac{a}{b}$$". "quote" stays plain words copied from the source.';

// Letters and digits only, lower case, accents removed: a quote still matches when the model changed a space, a line
// break, a hyphen or an accent. `at[i]` is where character i of `out` is in the original text.
function fold(s: string) {
  let out = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of s) {
    for (const c of ch.normalize('NFD').toLowerCase().replace(/đ/g, 'd')) if (/[\p{L}\p{N}]/u.test(c) && !/\p{M}/u.test(c)) (out += c), at.push(i);
    i += ch.length;
  }
  return { out, at };
}
const MIN_QUOTE = 12; // letters: a shorter quote proves nothing

// Marks each item's quote: verified (found in its source), the page it is on (PDFs) and where it is in the source's text,
// for the pictures there. Mutates nothing.
type Verified = { verified: boolean; page: number | null; attachment_id?: string; start?: number; length?: number };
export async function verifyCites<T extends { source: string; quote: string }>(docs: Source[], items: T[]): Promise<(T & Verified)[]> {
  const folded = new Map<string, ReturnType<typeof fold>>();
  const out: (T & Verified)[] = [];
  for (const item of items) {
    const name = item.source.trim().toLowerCase();
    const doc = docs.find((d) => d.name.toLowerCase() === name) ?? (docs.length === 1 ? docs[0] : undefined);
    const q = fold(item.quote).out;
    let at = -1;
    let f: ReturnType<typeof fold> | undefined;
    if (doc?.text && q.length >= MIN_QUOTE) {
      f = folded.get(doc.id) ?? folded.set(doc.id, fold(doc.text)).get(doc.id)!;
      at = f.out.indexOf(q);
    }
    const starts = doc && at >= 0 ? await pageStarts(doc.id) : null;
    out.push({ ...item, source: doc?.name ?? item.source, verified: at >= 0, page: starts && f ? pageAt(starts, f.at[at]) : null, ...(at >= 0 && { attachment_id: doc!.id, start: f!.at[at], length: f!.at[at + q.length - 1] - f!.at[at] + 1 }) });
  }
  return out;
}

// A report is sections, each with the passage it rests on; Summary, Study guide and FAQ differ only in the request.
// While Interactive answers is on a body may hold ```ui blocks like a chat answer, checked by the client's own parser so
// what is saved can be drawn.
const UI_FENCE = /```ui\s*\n([\s\S]*?)```/g;
const Section = z
  .object({
    heading: z.string().trim().min(1),
    body: z.string().trim().min(1),
    // a study guide's questions: a bad list is dropped rather than paying for the whole answer again
    checks: z.array(z.object({ question: z.string().trim().min(1), answer: z.string().trim().min(1) })).max(5).optional().catch(undefined),
    ...Cited,
  })
  .superRefine((s, ctx) => {
    for (const [, json] of s.body.matchAll(UI_FENCE)) {
      const r = parseUi(json);
      if ('error' in r) ctx.addIssue({ code: 'custom', path: ['body'], message: `ui block: ${r.error}` });
    }
  });
const reportShape = (more: z.ZodRawShape = {}) => z.object({ title: z.string().trim().min(1).max(200), sections: z.array(Section).min(2).max(20), ...more });
const report = (label: string, ask: string, more: Pick<Kind, 'counts' | 'room'> = {}, exampleFields = ''): Kind => ({
  ...more,
  label,
  ask: ask + MARKDOWN_ASK + ' Each section has a short "heading" in plain words, with no Markdown or maths in it, and a "body" in Markdown (paragraphs or bullet points).' + CITE_ASK + MAIN_ONLY,
  uiAsk:
    'Where a view helps more than text (key numbers, figures to compare, a trend, steps, alternatives), a body may also hold one ```ui code block with one JSON object, which the app draws; only numbers and facts the sources state; no "form" blocks. Inside the body string its quotes are escaped like any other. The format:\n' +
    UI_FORMAT,
  shape: reportShape(),
  example: `{"title": "a short title", "sections": [{"heading": "section heading", "body": "Markdown text", ${exampleFields}"source": "file name", "quote": "words copied exactly from the source"}]}`,
  check: async (v, docs) => ({ ...v, sections: await verifyCites(docs, v.sections) }),
});

// The correct option usually comes first in a model's answer: shuffled so the quiz cannot be passed by guessing "A".
const shuffled = <T>(a: T[]) => a.map((x) => [Math.random(), x] as const).sort((p, q) => p[0] - q[0]).map(([, x]) => x);

// A mind map is a tree of short labels: the root and at most MAX_DEPTH levels below it, a handful of children per node,
// MAX_NODES in all. A tree that is bigger comes back to the model as an error to fix, not cut by the app.
const MAX_DEPTH = 3;
const MAX_NODES = 80;
const MAX_BRANCHES = 10; // children of the root
const MAX_CHILDREN = 8; // of any other node
interface MapNode {
  label: string;
  children?: MapNode[];
}
const MapNode: z.ZodType<MapNode> = z.lazy(() => z.object({ label: z.string().trim().min(1).max(80), children: z.array(MapNode).optional() }));
const mindMap = z
  .object({ title: z.string().trim().min(1).max(200), root: MapNode })
  .superRefine((m, ctx) => {
    let nodes = 0;
    let deepest = 0;
    const walk = (n: MapNode, depth: number, path: (string | number)[]) => {
      nodes++;
      deepest = Math.max(deepest, depth);
      const max = depth === 0 ? MAX_BRANCHES : MAX_CHILDREN;
      if ((n.children?.length ?? 0) > max) ctx.addIssue({ code: 'custom', path, message: `"${n.label}" has ${n.children!.length} children: at most ${max}, group the rest under fewer branches` });
      n.children?.forEach((c, i) => walk(c, depth + 1, [...path, 'children', i]));
    };
    walk(m.root, 0, ['root']);
    if (deepest > MAX_DEPTH) ctx.addIssue({ code: 'custom', path: ['root'], message: `the tree goes ${deepest} levels below the root: at most ${MAX_DEPTH}` });
    if (nodes > MAX_NODES) ctx.addIssue({ code: 'custom', path: ['root'], message: `the tree has ${nodes} nodes: at most ${MAX_NODES} in all` });
  });

// An infographic is content the app lays out and draws itself as one poster (the text is never made by an image model, so
// it is always spelled right): headline numbers, charts of numbers the sources give, the main ideas with an icon each, and
// optionally a process and a comparison, in one of three styles (client lib/infographic.ts). The icon names are lucide's;
// one that is not on the list is not an error, the app shows a lightbulb.
const INFOGRAPHIC_ICONS = [
  'cpu', 'memory-stick', 'database', 'layers', 'git-branch', 'calculator', 'clock', 'book-open', 'lightbulb', 'target',
  'shield', 'zap', 'gauge', 'network', 'binary', 'sigma', 'flask-conical', 'globe', 'users', 'scale',
  'trending-up', 'list-checks', 'alert-triangle', 'check-circle', 'arrow-right-left', 'puzzle', 'graduation-cap', 'code', 'hard-drive', 'timer',
];
const short = (max: number) => z.string().trim().min(1).max(max, `longer than ${max} characters: shorten it`);
const InfoPoint = z.object({ icon: z.string().trim().min(1), heading: short(50), text: short(220), ...Cited });
const infographic = z.object({
  title: short(80),
  subtitle: z.string().trim().max(160, 'longer than 160 characters: shorten it').nullish(),
  style: z.enum(POSTER_STYLES).nullish().catch(null), // an unknown one is the default, not an error
  aspect: z.enum(POSTER_ASPECTS).nullish().catch(null),
  stats: z.array(z.object({ value: short(12), label: short(60), ...Cited })).max(4, 'at most 4 stats').default([]),
  charts: z
    .array(
      z.object({
        heading: short(50),
        kind: z.enum(['column', 'bar', 'line', 'pie']).catch('column'),
        unit: z.string().trim().max(12, 'longer than 12 characters: shorten it').nullish(),
        items: z.array(z.object({ label: short(30), value: z.number({ error: 'a number, without its unit' }).finite() })).min(2, 'at least 2 items').max(8, 'at most 8 items'),
        ...Cited,
      }),
    )
    .max(2, 'at most 2 charts')
    .default([]),
  pointsHeading: z.string().trim().max(50, 'longer than 50 characters: shorten it').nullish(),
  points: z.array(InfoPoint).min(3, 'at least 3 points').max(6, 'at most 6 points'),
  groups: z
    .array(z.object({ heading: short(50), points: z.array(InfoPoint).min(2, 'at least 2 points').max(6, 'at most 6 points') }))
    .max(3, 'at most 3 groups')
    .default([]),
  steps: z.object({ heading: short(50), items: z.array(z.object({ label: short(40), text: short(140) })).min(3, 'at least 3 steps').max(6, 'at most 6 steps') }).nullish(),
  compare: z
    .object({
      heading: short(50),
      columns: z.tuple([short(30), short(30)]),
      rows: z.array(z.object({ label: short(40), cells: z.tuple([short(80), short(80)]) })).min(2, 'at least 2 rows').max(5, 'at most 5 rows'),
    })
    .nullish(),
  takeaway: short(200),
});

// A quiz question: single (one right option, `answer`), multi (two or more right options, `answers`), cloze (a
// sentence with blanks ___ and pieces to put in them: `options` are the pieces, `answers` the piece of each blank) or
// match (items in `left` to join to `options`, as many: `answers` the option of each left item).
const BLANK = /_{3,}/g;
const Question = z
  .object({
    type: z.enum(['single', 'multi', 'cloze', 'match']).default('single'),
    question: z.string().trim().min(1),
    left: z.array(z.string().trim().min(1)).optional(),
    options: z.array(z.string().trim().min(1)).min(2).max(8), // 6 at most but in a match (superRefine)
    answer: z.number().int().min(0).optional(),
    answers: z.array(z.number().int().min(0)).optional(),
    explanation: z.string().trim().min(1),
    // optional: a model that leaves them out still makes a usable quiz
    reasons: z.array(z.string().trim()).optional(),
    hint: z.string().trim().optional(),
    ...Cited,
  })
  .superRefine((q, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const a = q.answers ?? [];
    if (q.type !== 'match' && q.options.length > 6) bad('options', 'at most 6 options');
    if (q.type === 'single') {
      if (q.answer === undefined || q.answer >= q.options.length) bad('answer', 'answer is not the number of one of the options');
    } else if (a.some((i) => i >= q.options.length) || new Set(a).size !== a.length) bad('answers', 'answers must be different option numbers, counting from 0');
    else if (q.type === 'multi' && (a.length < 2 || a.length >= q.options.length)) bad('answers', 'a multi question has 2 or more right options and at least one wrong, all listed in answers');
    else if (q.type === 'cloze') {
      const blanks = q.question.match(BLANK)?.length ?? 0;
      if (blanks < 2 || blanks > 4) bad('question', 'a cloze question has 2 to 4 blanks, each written ___');
      else if (a.length !== blanks) bad('answers', `answers must give one piece for each of the ${blanks} blanks, in order`);
      else if (q.options.length < blanks + 2) bad('options', 'a cloze question has 2 more pieces than blanks');
    } else if (q.type === 'match') {
      const n = q.left?.length ?? 0;
      if (n < 3 || n > 8) bad('left', 'a match question has 3 to 8 items in left');
      else if (q.options.length !== n) bad('options', 'a match question has as many options as items in left');
      else if (a.length !== n) bad('answers', `answers must give one option for each of the ${n} items in left, in order`);
    }
    if (q.reasons && q.reasons.length !== q.options.length) bad('reasons', 'reasons must have one sentence per option');
  });
// What the request says of each kind of question; the rest of a question (explanation, reasons, hint) is the same.
const TYPE_ASK = {
  single: '4 options with exactly one correct; "answer" is the number of the correct option, counting from 0',
  multi: '4 to 6 options of which 2 or more are correct and at least one is wrong; "answers" lists the numbers of every correct option, counting from 0; the question says how many to choose ("Choose 2"); each option is right or wrong on its own, never "all of the above"',
  cloze:
    '"question" opens with a short instruction of its own in the quiz\'s language that names what to fill in and what about (e.g. "Fill in the blanks to complete the definition of Unicode:"), then a line break (\\n), then one or two clear, natural sentences stating an idea of the sources with 2 to 4 key words or expressions replaced by ___ (three underscores; nothing else in it has underscores); "options" are the pieces: the one for each blank plus 2 that fit none, in any order; "answers" gives for each blank, in order, the number of the piece that goes there, counting from 0. Each piece fits one blank only, so there is one right way to fill them: the words around each blank make clear what kind of thing goes there, and no two blanks take the same kind of piece (two features, two numbers) that could be swapped and still read true',
  match:
    '"question" is a short instruction in the quiz\'s language naming what to join to what (e.g. "Match each device with its function:"); "left" lists 3 to 8 short items (terms, causes, parts, examples; 4 to 6 is usual, more only when the sources list that many alike); "options" lists as many short items, one belonging to each left item, in any order; "answers" gives for each left item, in order, the number of its option, counting from 0. Each option belongs to one left item only, so there is one right way to join them; every item is a few words, never a whole sentence',
};
type QuestionType = keyof typeof TYPE_ASK;
const typesOf = (o: StudioOptions): QuestionType[] => o.questionTypes ?? ['single'];
function typesAsk(o: StudioOptions) {
  const types = typesOf(o);
  if (types.length === 1 && types[0] === 'single') return `Each has ${TYPE_ASK.single}, the wrong ones plausible`;
  return `Mix these types about evenly, each question with its "type": ${types.map((t) => `"${t}": ${TYPE_ASK[t]}`).join('. ')}. The wrong options and pieces are plausible`;
}
const QUIZ_EXAMPLE = {
  single: { type: 'single', question: '...', options: ['a', 'b', 'c', 'd'], answer: 0, explanation: 'why', reasons: ['why a is right', 'why b is wrong', 'why c is wrong', 'why d is wrong'] },
  multi: { type: 'multi', question: '... (Choose 2)', options: ['a', 'b', 'c', 'd'], answers: [0, 2], explanation: 'why', reasons: ['why a is right', 'why b is wrong', 'why c is right', 'why d is wrong'] },
  match: { type: 'match', question: 'Match each X with its Y:', left: ['l0', 'l1', 'l2', 'l3'], options: ['r0', 'r1', 'r2', 'r3'], answers: [2, 0, 3, 1], explanation: 'why', reasons: ['goes with l1', 'goes with l3', 'goes with l0', 'goes with l2'] },
  cloze: { type: 'cloze', question: 'Fill in the blanks to complete how X works:\nA ___ uses ___ so it runs in ___.', options: ['p0', 'p1', 'p2', 'p3', 'p4'], answers: [2, 0, 4], explanation: 'why', reasons: ['blank 2', 'fits no blank', 'blank 1', 'fits no blank', 'blank 3'] },
};
// single alone: the example as it was, with no "type"
const quizExample = (o: StudioOptions) => {
  const types = typesOf(o);
  const one = (t: QuestionType) => ({ ...QUIZ_EXAMPLE[t], ...(types.length === 1 && t === 'single' && { type: undefined }), hint: 'a clue', source: 'file name', quote: 'words copied exactly from the source' });
  return JSON.stringify({ title: 'a short title', questions: types.map(one) });
};

// What a study guide may hold besides its own sections (StudioOptions.extras). Each was a kind of its own; made in the
// guide's call, the sources are sent once (~16k tokens a call). A bad part is dropped rather than paying for it all again.
const tableShape = z
  .object({
    columns: z.array(z.string().trim().min(1)).min(2).max(6),
    rows: z.array(z.object({ cells: z.array(z.string()), ...Cited })).min(2).max(60),
  })
  .refine((t) => t.rows.every((r) => r.cells.length === t.columns.length), { message: 'every row must have exactly one cell per column', path: ['rows'] });
const EXTRAS = {
  summary: {
    ask: '"summary": {"sections": [...]}, sections with the same fields as the guide\'s but no "checks": a summary in 3 to 5 sections. The first is an overview that can be read alone: what the sources are about and their 3 to 5 main conclusions. Each of the others covers one topic: what it is, why it matters and its key facts, rules or formulas, stating them rather than saying what the document does. Group by topic across the sources.',
    shape: z.object({ sections: z.array(Section).min(2).max(20) }),
  },
  keypoints: {
    ask: '"points": [{"text", "source", "quote"}]: the key points a student must remember, most important first, 5 to 12 points of one or two sentences each. Each is a claim that can be learned on its own (a rule, a definition, a formula, a condition, a cause and its effect, a figure), never a description like "the document explains X".',
    shape: z.array(z.object({ text: z.string().trim().min(1), ...Cited })).min(1).max(30),
  },
  faq: {
    ask: '"faq": [{"heading", "body", "source", "quote"}]: 6 to 10 questions a student would ask, each answered from the sources; "heading" is the question and "body" the answer.',
    shape: z.array(Section).min(2).max(20),
  },
  table: {
    ask:
      '"table": {"columns": [...], "rows": [{"cells": [...], "source", "quote"}]}: the key content in one table of the kind that suits it best: a comparison (one row per thing compared, one column per attribute), formulas (formula, what it is for, conditions), steps of a process, figures, or terms (term, definition, example) only when none of the others fits. 2 to 6 columns named in plain words (the source is shown apart, so it takes no column; with a column to spare, end with the one a learner gains most from, such as a common mistake, a tip or when to use it), 8 to 30 rows about the same kind of thing, one text per column in each row. A cell is one short line, about 15 words at most, with no list or code block, and empty ("") when the sources do not say it. A column of figures holds only numbers, its unit in the column\'s name.',
    shape: tableShape,
  },
};
type Extra = keyof typeof EXTRAS;
const EXTRA_KEY: Record<Extra, string> = { summary: 'summary', keypoints: 'points', faq: 'faq', table: 'table' }; // its key in the answer
const extrasRequest = (extras: Extra[]) => `Also put these in the same JSON object, every quote copied exactly from its source like the sections':\n${extras.map((e) => `- ${EXTRAS[e].ask}`).join('\n')}`;
const guide = report(
  'Study guide',
  'Write a study guide for these sources in 5 to 10 sections, one per main concept or group of concepts, those that others build on first. The body of each has, under short bold labels in the language of the answer: what to know (the definition or rule, exact and brief); an example that applies it (the sources\' own, or a small one that follows from their rules alone); what it is easily confused with or the usual mistake, and how it relates to the other concepts. When the sources do not state a mistake you may work one out from what they say, marked as your own inference. ' +
    '"checks" has 2 or 3 questions to test oneself on that section, each a "question" and its short "answer": they make the student use the idea, not repeat a sentence, and the section alone is enough to answer them. The last section is what to remember before an exam, as a short list, without "checks".',
  { room: OVERVIEW_ROOM },
  '"checks": [{"question": "a question to test oneself", "answer": "its short answer"}], ',
);

// ---------- podcast: a script written here, then read aloud line by line (recordPodcast) ----------
const MAX_LINE = 400; // characters a speaker says in one go: read as one clip, and later the step a video moves slides on
// How many voices: 2 to 4 people talking, 1 or 2 teachers; what was asked kept within that.
// A podcast's formats (NotebookLM's, and a lesson): how many may speak, the first being the default, and who they are.
export const PODCAST_FORMATS = {
  talk: { speakers: [2, 4], roles: ['host', 'guest'] }, // the deep dive
  brief: { speakers: [1, 1], roles: ['host'] },
  critique: { speakers: [2, 3], roles: ['host', 'reviewer'] },
  debate: { speakers: [2, 4], roles: ['moderator', 'debater'] },
  talkshow: { speakers: [2, 4], roles: ['host', 'guest'] },
  lesson: { speakers: [1, 2], roles: ['teacher', 'teacher'] },
} as const;
export const podcastSpeakers = (o: StudioOptions) => {
  const [min, max] = PODCAST_FORMATS[o.style ?? 'talk'].speakers;
  return Math.min(max, Math.max(min, o.speakers ?? min));
};
const SPOKEN =
  ' Everything is said aloud by a voice and shown as on-screen subtitles, so write clean, natural spoken prose in the target language: no Markdown, lists, emojis, LaTeX ($...$), or raw code punctuation (like "->", "&&", "!=", "=="). ' +
  'NEVER phonetically transliterate English technical terms, acronyms, or code identifiers into local syllables (for example in Vietnamese, NEVER write "pê hít", "pê thêu", "pê cơ", "pê nét", "nun poi tờ", "líp phô", "phíp phô", "híp", "ô một", "lít", "niu" — keep real terms like pHead, pTail, pCur, pNext, nullptr, LIFO, FIFO, Heap, List, new, O(1), O(n), C++ in their proper spelling). ' +
  'Express operators and formulas naturally in words ("pCur trỏ tới pNext", "khác nullptr", "a squared plus b squared", "n factorial"), and explain unfamiliar abbreviations the first time. Short sentences, one idea each, the way a real teacher talks.';
// How whatever is spoken should sound (podcast, lesson, a video's narration): a gifted teacher, not a summary read out.
// Taken from NotebookLM's video overviews: a warm guide who voices the listener's doubts, gives every idea an everyday
// picture and a worked example, warns about the trap, and keeps it lively.
const DELIVERY =
  ' Make it worth listening to, like a warm, lively guide who loves the subject. Open by greeting the listener and framing the topic as a journey or a puzzle to crack, and say why it matters to them. ' +
  'Voice the doubt the listener already has ("you have probably wondered how...") and then demystify it ("in the end, it is just..."). Say the route in one sentence, and open each part with the problem it solves ("with only branches you would write the same code again and again, right?"). ' +
  'Give every idea an everyday picture first, an analogy or a small scene (two keys that open the same door; a photocopy you can tear up while the original stays whole; a toolbox), then the precise fact; ' +
  'walk through one small worked example step by step with real values ("take n equal to 4: step one..."). Ask "why?" and answer it. Add the practical aside a good teacher adds, the trap and what goes wrong ("one small but vital note: ... or the result comes back negative"). ' +
  'Use vivid words and a touch of humour from the listener\'s life (nobody wants to debug at 2 a.m.), idioms of the language, short punchy sentences next to longer ones, and spoken links between ideas ("right, now...", "and this is where..."). ' +
  'Close with a one-sentence recap of the journey, a question that looks ahead, and an invitation to try it; thank the listener. ' +
  'No filler ("in this part we will look at", "it is important to note", "great question"), no reading out headings or lists: every sentence teaches something or moves the story on.';
// The slide layouts a deck picks from (slides and video alike; how each is written: SLIDES_FORMAT).
const LAYOUTS_ASK =
  'Pick each slide\'s layout from its content, so the deck does not look the same slide after slide: a process or an order as a numbered list, two things set against each other as two ### columns, items with the same attributes as a table (✓ and ✗ for good and bad cells), ' +
  'figures from the sources as big numbers or a chart, a definition or a key sentence as a > quote, one striking idea as a big statement (one short sentence alone) or a split, a question to think about as a ## title ending with "?", code as a code block (with notes beside it on the lines that matter), a new part as a divider; ' +
  'and with a Layout: line: the parts of the talk as an agenda after the first slide, dated events as a timeline, the stages of learning as a roadmap, a loop as a cycle, layers as a stack, a whole and its parts as a hub, kinds of a thing as a tree, two criteria as a matrix, shares of one whole as parts, a change as change (Before, After), what two things share as a venn, many short examples as icons, one main point and smaller ones as bento, a question to check understanding as a quiz, the key points to remember near the end as takeaways; plain bullets only when none of these fits. ' +
  'Big numbers are figures only (a number with its unit, like 66 or 9%); a formula is a big statement or a $$…$$ line alone. ' +
  'On some slides (not all) add a Tip:, Warning: or Think: box where a hint, the usual mistake or a question to think about helps the student. Keep table cells and items to a few words: the explanation goes in Note:. ' +
  'Before the first slide put an Icons: line, and give every content slide an Icon: that fits it. On the slides write maths in LaTeX between $…$ (Note: says it in words). ';
// A deck's format, picked in Studio: slides behind a speaker who explains them, or slides that explain themselves.
const FORMAT_ASK = {
  presenter: ' Presenter format, shown behind a speaker: slide titles of at most 7 words, at most 3 or 4 bullets of a few words each, and the explanation in Note:.',
  detailed: ` Detailed format, read on its own with no one presenting: each bullet a full sentence that explains its point (at most ${MAX_BULLET} characters), callouts where they help, and Note: for what a reader may want added.`,
};
// A deck's pictures, only when there is a model to draw them (the Image tab): each shows how the idea works (an action, a
// before and after), with a few short quoted labels at most, so little can be misspelt.
const picturesMax = (o: StudioOptions) => (o.pictures === 'more' ? 12 : 6);
const imageAsk = (o: StudioOptions) =>
  imageChoice()
    ? ` Pictures: an illustration can be drawn for up to ${picturesMax(o)} slides. ${o.pictures === 'more' ? 'Use them on most slides where a picture shows the idea' : 'On the slides a picture helps most (the hook, an idea that can be shown, a big statement)'}, add a line \`Image: …\` describing in English, in at most 500 characters, one picture that shows how what that slide teaches works, so a learner who looks at it understands it: ` +
      'show an action or a change, never objects standing still: a before and after, the step that matters highlighted in one accent colour, or what something costs (a direct jump against a walk through every step). Never repeat the slide\'s words: the picture shows why or how. ' +
      'Say the layout: what is on the left and on the right, where each arrow goes, what is highlighted. ' +
      'It may hold at most 4 labels, each 1 to 3 words or a name from the code (\'head\', \'next\', \'nullptr\', \'arr[2]\'), written in single quotes; never a sentence, a line of code or a formula. ' +
      'For the hook and a new idea, a real-life scene whose every part stands for one part of the idea and carries its label, best the one the narration of that slide tells (a row of cinema seats, the third labelled \'arr[2]\', a viewer walking straight to it; train cars joined by couplings, the first labelled \'head\', a conductor walking through each car), with ordinary things, never a logo or brand. ' +
      'For how something works step by step (inserting a node, moving a pointer), a diagram of a few big shapes and arrows with its labels instead. Never a decoration that stands for nothing (beads, ribbons, paths, doors). ' +
      'Draw an idea the same way each time it comes back in the deck (a node is always a box of two parts, its value and a \'next\' arrow; yellow is the one looked at, red is removed or wrong). ' +
      'None on tables or code slides: leave a slide without a picture rather than give it a vague one.'
    : '';
// An infographic's style: picked in Studio, or left to the model.
const posterAsk = (o: StudioOptions) =>
  o.poster && o.poster !== 'auto'
    ? ''
    : ` "style": the poster's look, what fits the subject and its audience, one of ${LOOKS.join('|')}. ${LOOK_HINTS}`;

// How the slides look: picked in Studio, or left to the model, who knows the subject (the deck's Style: line).
// the looks, what each is like and what it suits: slides and infographics pick from the same ones
const LOOK_HINTS =
  'whiteboard: hand-drawn on a white grid, like a teacher at a board (maths, science, programming); ' +
  'warm: cosy orange and cream (history, literature, everyday life); fresh: light mint and sky blue (beginners, biology, anything); pastel: soft pink and lavender, cute (young learners, friendly topics); earthy: muted sage and terracotta (nature, humanities, calm topics); ' +
  'bold: thick black outlines, hard shadows, tomato red and cobalt (lively topics, a young audience, strong claims); swiss: off-white, black type and one blue on a precise grid (business, design, a few strong ideas); neon: dark navy with glowing cyan (computing, data, technology); ' +
  'blueprint: a white grid on blueprint blue (engineering, systems, how things work); chalk: chalk on a green board (school lessons, maths).';
const lookAsk = (o: StudioOptions) =>
  o.look && o.look !== 'auto' ? '' : ` Before the first slide put a Style: line picking how the slides look, what fits the subject and its audience: ${LOOKS.join('|')}. ${LOOK_HINTS}`;
const podcastAsk = (o: StudioOptions) => {
  const n = podcastSpeakers(o);
  const guests = n - 1 === 1 ? 'a guest who knows the subject well' : `${n - 1} guests, one who knows the subject well and the ${n - 1 === 2 ? 'other who asks' : 'others who ask'} what a student would ask, gives their own take or an example`;
  const who = {
    talk:
      `a deep dive, a real conversation between ${n} people: a host who leads it and keeps it moving, and ${guests}, unpacking the sources and connecting their topics. ` +
      'They do not take turns reciting facts: someone voices a doubt or a common misunderstanding and the expert clears it up with an analogy; they react briefly and naturally ("wait, so...", "oh, that is why..."), finish or challenge the point just made, and get excited about what is surprising. The host closes with what to remember.',
    brief: 'a brief: one host gives a bite-sized overview of the core ideas, quickly and clearly, straight to what matters most, with one vivid example, and ends with the two or three things to remember.',
    critique:
      `a critique: ${n === 2 ? 'a host and an expert reviewer' : 'a host and two expert reviewers'} review the sources as material: what they do well, what is missing, unclear or out of date, where an argument or an explanation is weak, and how to improve it, with concrete suggestions. Constructive and specific, never vague praise; the host sums up the three most useful improvements.`,
    debate:
      `a debate: a moderator and ${n - 1} debater${n > 2 ? 's' : ''} who take different positions on the main questions the sources raise, each arguing from what the sources say, answering the other's point directly and conceding where it is fair, so the listener sees the issue from every side. ` +
      'The moderator frames each question, keeps it fair, and closes with where they agree, where they still differ, and what the listener should weigh.',
    talkshow:
      `a talk show: an energetic host and ${n - 1} guest${n > 2 ? 's' : ''} chat about the topic for a wide audience, with a catchy opening, light humour and banter, quick segments ("first up...", "quick question for you..."), surprising facts and stories from the sources, and a fun recap at the end.`,
    lesson:
      n === 1
        ? 'a lesson by one teacher who loves the subject: open with a hook that makes the listener want to know, then build the ideas one on another in a sensible order, each with an example or an analogy, stop now and then to ask the listener a question, give them a moment ("think about it...") and answer it, warn about the mistake students usually make, and end with what to remember and why it will be useful to them.'
        : 'a lesson by two teachers who share it: one opens with a hook, they take turns on the ideas, each picking up from the other, one sometimes playing the student who gets it slightly wrong so the other can put it right with an example or an analogy, and they end together with what to remember and why it will be useful.',
  }[o.style ?? 'talk'];
  return `Write the script of a podcast about these sources, about {n}: ${who} Use only what the sources say, and cover their main ideas rather than the first pages only.${MAIN_ONLY}${SPOKEN}${DELIVERY} Give each speaker a short first name and a role${voiceGenders(o, n)}, and keep every line under ${MAX_LINE} characters (split a long turn into several lines of the same speaker).`;
};
// The voices each speaker will read with, so the names fit them (a "Minh" read by a woman's voice sounds wrong).
function voiceGenders(o: StudioOptions, n: number) {
  const choice = voiceChoice();
  if (!choice) return '';
  const known = voicesFor(choice.model);
  const auto = defaultVoices(choice.model, n, o.language);
  const genders = Array.from({ length: n }, (_, i) => known.find((v) => v.id === (o.voices?.[i] || auto[i]))?.gender);
  return genders.some(Boolean) ? ` (in order, the voices are ${genders.map((g, i) => `speaker ${i + 1}: ${g ?? 'any'}`).join(', ')}: pick names that fit them)` : '';
}
const splitLongLine = (text: string, max: number): string[] => {
  const t = text.trim();
  if (t.length <= max) return [t];
  const sentences = t.split(/(?<=[.!?…])\s+/).filter(Boolean);
  const pack = (parts: string[], sep: string) => {
    const out: string[] = [];
    for (const part of parts) {
      if (part.length > max) return null;
      const last = out.at(-1);
      if (last && last.length + sep.length + part.length <= max) out[out.length - 1] = `${last}${sep}${part}`;
      else out.push(part);
    }
    return out.length && out.every((x) => x.length <= max) ? out : null;
  };
  if (sentences.length > 1) {
    const bySentence = pack(sentences, ' ');
    if (bySentence) return bySentence;
  }
  const byClause = t.split(/(?<=[,;—])\s+/).filter(Boolean);
  if (byClause.length > 1) {
    const packed = pack(byClause, ' ');
    if (packed) return packed;
  }
  return [t];
};

const podcastShape = (o: StudioOptions) => {
  const n = podcastSpeakers(o);
  return z
    .object({
      title: z.string().trim().min(1).max(200),
      speakers: z.array(z.object({ name: z.string().trim().min(1).max(40), role: z.string().trim().max(80).default('') })).length(n, `there must be exactly ${n} speakers`),
      lines: z.preprocess(
        (raw) =>
          Array.isArray(raw)
            ? raw.flatMap((item) => {
                if (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string' && item.text.trim().length > MAX_LINE) {
                  return splitLongLine(item.text, MAX_LINE).map((piece) => ({ ...item, text: piece }));
                }
                return [item];
              })
            : raw,
        z.array(z.object({ speaker: z.string().trim().min(1), text: z.string().trim().min(1).max(MAX_LINE, `a line is longer than ${MAX_LINE} characters: split it into several lines of the same speaker`) })).min(4),
      ),
    })
    .transform((v, ctx) => {
      const names = v.speakers.map((s) => s.name.toLowerCase());
      const lines = v.lines.map((l) => ({ speaker: names.indexOf(l.speaker.toLowerCase()), text: l.text }));
      const odd = v.lines.find((_, i) => lines[i].speaker < 0);
      if (odd) {
        ctx.addIssue({ code: 'custom', path: ['lines'], message: `"${odd.speaker}" is not one of the speakers (${v.speakers.map((s) => s.name).join(', ')})` });
        return z.NEVER;
      }
      if (new Set(lines.map((l) => l.speaker)).size < n) {
        ctx.addIssue({ code: 'custom', path: ['lines'], message: 'every speaker must say something' });
        return z.NEVER;
      }
      return { title: v.title, style: o.style ?? 'talk', speakers: v.speakers, lines };
    });
};
const podcastExample = (o: StudioOptions) =>
  JSON.stringify({
    title: 'a short title',
    speakers: Array.from({ length: podcastSpeakers(o) }, (_, i) => ({ name: `Name${i + 1}`, role: PODCAST_FORMATS[o.style ?? 'talk'].roles[i ? 1 : 0] })),
    lines: [{ speaker: 'Name1', text: 'what Name1 says' }, { speaker: podcastSpeakers(o) > 1 ? 'Name2' : 'Name1', text: 'what is said next' }],
  });

const Card = z.object({ front: z.string().trim().min(1), back: z.string().trim().min(1), ...Cited });

export const KINDS: Record<string, Kind> = {
  flashcards: {
    label: 'Flashcards',
    ask:
      'Make {n} flashcards for studying these sources. Each tests one fact: "front" is a question or a term, "back" the short answer. ' +
      'Mix the kinds: a term and what it means, why or how something works, a cause and its effect, two ideas easy to confuse and what tells them apart. ' +
      'A card must make sense to someone who does not have the document open: about the subject, never about the document itself (what a slide shows, in what order, on which page).' +
      MARKDOWN_ASK +
      CITE_ASK +
      MAIN_ONLY,
    counts: { fewer: '5 to 8', standard: '10 to 15', more: '20 to 30' },
    shape: z.object({
      title: z.string().trim().min(1).max(200),
      cards: z.preprocess((v) => {
        const good = Array.isArray(v) ? v.filter((c) => Card.safeParse(c).success) : [];
        return good.length >= 3 ? good.slice(0, 40) : v;
      }, z.array(Card).min(3).max(40)),
    }),
    example: '{"title": "a short title", "cards": [{"front": "question or term", "back": "short answer", "source": "file name", "quote": "words copied exactly from the source"}]}',
    check: async (v, docs) => ({ ...v, cards: await verifyCites(docs, v.cards) }),
  },
  quiz: {
    label: 'Quiz',
    ask:
      'Write {n} multiple-choice questions to test understanding of these sources. {types}; "explanation" is one sentence on why; "reasons" has one short sentence per option, in the same order, on why that option is right or wrong; "hint" is a short clue that does not give the answer away. ' +
      'A question must make sense to someone who does not have the document open: about the subject, never about the document itself (what a slide shows, in what order, on which page).' +
      MARKDOWN_ASK +
      CITE_ASK +
      MAIN_ONLY,
    // The plain request is cheap but lets a model lift the exercises of the slides and, told to go from start to end
    // (CITE_ASK), ask about the appendix too.
    extendAsk:
      'Write {n} multiple-choice questions that make the student use the knowledge in these sources, not remember their wording. ' +
      'No question may already be in the sources, and an exercise or example of theirs with only its numbers or names changed still counts as being in them: take a definition, rule or method they teach and build a problem of another form, one that asks something they do not ask (a real situation, the reverse question, an added condition). Only the problem is new: the answer must follow from the ideas and methods of the sources alone, nothing from outside. Work out the answer with their method before writing the options. ' +
      'Mix the kinds of question: apply a rule to a new situation, work out a result, find the mistake in a piece of reasoning, tell apart two ideas that are easy to confuse, say what changes when a condition changes. ' +
      'Develop the material by connecting it: how an idea in one source is used by, depends on or explains an idea in another (for example an operating-system mechanism and how programs manipulate data on it). With two or more related sources about a third of the questions each join two sources, and their "explanation" says what each one contributes, naming them; with a single source, join distant chapters instead. Never force a link the ideas do not have. ' +
      'Together they cover every main topic of the sources, from start to end and more where the sources dwell longer, each question on a different idea. ' +
      'Ask about the subject only, never about side parts (cover, author or teacher, table of contents, course organisation, references, appendix) or about the document itself (what a slide shows, in what order, on which page), unless the user asks for that below; a question must make sense to someone who does not have the document open. ' +
      '{types}, being what a real mistake would give; "explanation" is how to reach the answer with the idea or method of the sources, in 1 to 3 sentences; "reasons" has one short sentence per option, in the same order, on why that option is right or wrong; "hint" is a short clue that does not give the answer away.' +
      MARKDOWN_ASK +
      CITE_QUOTE +
      ' For a new problem, "quote" is the definition, rule or method in the source that solves it; for one joining two sources, the passage with the main rule.',
    counts: { fewer: '5 to 6', standard: '8 to 12', more: '15 to 25' },
    most: MAX_QUESTIONS,
    shape: z.object({
      title: z.string().trim().min(1).max(200),
      // A bad question or one too many is dropped: asking again for the whole quiz costs as much as the first time. With too
      // few good ones left the list stays as it was, so the retry is told what is wrong with them.
      questions: z.preprocess((v) => {
        const good = Array.isArray(v) ? v.filter((q) => Question.safeParse(q).success) : [];
        return good.length >= MIN_QUESTIONS ? good.slice(0, MAX_QUESTIONS) : v;
      }, z.array(Question).min(MIN_QUESTIONS)),
    }),
    example: quizExample({}),
    exampleFor: quizExample,
    check: async (v, docs) => ({
      ...v,
      questions: (await verifyCites(docs, v.questions as z.infer<typeof Question>[])).map((q) => {
        // each option keeps its reason, and the answers follow their options
        const order = shuffled(q.options.map((_, i) => i));
        const at = (i: number) => order.indexOf(i);
        const single = q.type === 'single';
        return {
          ...q,
          options: order.map((i) => q.options[i]),
          reasons: q.reasons && order.map((i) => q.reasons![i]),
          answer: single ? at(q.answer!) : undefined,
          answers: single ? undefined : q.type === 'multi' ? q.answers!.map(at).sort((a, b) => a - b) : q.answers!.map(at), // a cloze's stay in the order of its blanks, a match's of its left items
        };
      }),
    }),
  },
  studyguide: {
    ...guide,
    extras: true,
    shape: reportShape({
      summary: EXTRAS.summary.shape.optional().catch(undefined),
      points: EXTRAS.keypoints.shape.optional().catch(undefined),
      faq: EXTRAS.faq.shape.optional().catch(undefined),
      table: EXTRAS.table.shape.optional().catch(undefined),
    }),
    check: async (v, docs) => ({
      ...(await guide.check!(v, docs)),
      ...(v.summary && { summary: { sections: await verifyCites(docs, v.summary.sections) } }),
      ...(v.points && { points: await verifyCites(docs, v.points) }),
      ...(v.faq && { faq: await verifyCites(docs, v.faq) }),
      ...(v.table && { table: { ...v.table, rows: await verifyCites(docs, v.table.rows) } }),
    }),
  },
  infographic: {
    label: 'Infographic',
    ask:
      'Make a long infographic poster of the most important content of these sources, as structured content (the app draws it as a column of panels: numbers, charts and cards, each in its own layout). ' +
      '"title" and a one-line "subtitle". "stats": the headline numbers, at most 4, each a short "value" (like "32 bit", "4×", "1971", "95%", at most 12 characters; a percentage is drawn as a ring) and what it measures as "label": only numbers the sources state, never invented or worked out by you; leave "stats" empty when they give none. ' +
      '"charts": 0 to 2 charts, only of numbers the sources state for several things of one kind (sizes, times, shares, counts by year): a "heading", a "kind" ("column" or "bar" to compare amounts, "line" for a change over time, "pie" for the parts of a whole), the "unit" if any (like "ns", "%", "MB"), and 2 to 8 "items", each a short "label" and its "value" as a plain number; never invent numbers: leave "charts" empty when the sources give none. ' +
      `"pointsHeading": a short heading over the main ideas. "points": {n} main ideas, each with an "icon" (one of: ${INFOGRAPHIC_ICONS.join(', ')}), a short "heading" (at most 50 characters) and a "text" of one or two sentences (at most 220). ` +
      '"groups": 1 to 3 more panels of ideas, one for each other part of the sources worth its own panel (causes, types, uses, mistakes to avoid, tips…), each a "heading" and 2 to 6 "points" like those above, never repeating them; fewer when the sources are short. ' +
      '"steps": only if the sources describe a process or a sequence: a "heading" and 3 to 6 "items", each a "label" (at most 40 characters) and a "text" (at most 140). ' +
      '"compare": only if they contrast two things: a "heading", two "columns" names, and 2 to 5 "rows", each a "label" and two "cells" (at most 80 characters each). Leave "steps" and "compare" out when the sources have no such thing. ' +
      '"takeaway": the one thing to remember, a sentence (at most 200). The stats and the points are what you cite.' +
      CITE_ASK +
      MAIN_ONLY,
    // how much it holds, picked as Concise / Standard / Detailed in Studio
    askFor: (o) =>
      KINDS.infographic.ask +
      ({
        fewer: ' Keep it concise, a poster read at a glance: each point\'s "text" one short sentence (at most 90 characters), "groups" left empty, at most 1 chart, and "steps" or "compare" only when they are the heart of the sources.',
        more: ' Make it detailed, a poster to study from: 2 or 3 "groups", and "steps", "compare" and charts whenever the sources have what they need.',
      }[o.count as string] ?? '') +
      posterAsk(o),
    counts: { fewer: '3 to 4', standard: '4 to 5', more: '5 to 6' },
    shape: infographic,
    example:
      '{"title": "short title", "subtitle": "one line", "style": "dashboard", "stats": [{"value": "32 bit", "label": "what it measures", "source": "file name", "quote": "words copied exactly from the source"}], "charts": [{"heading": "what it shows", "kind": "column", "unit": "ns", "items": [{"label": "L1", "value": 1}, {"label": "RAM", "value": 100}], "source": "file name", "quote": "words copied exactly from the source"}], "pointsHeading": "short heading", "points": [{"icon": "cpu", "heading": "short heading", "text": "one or two sentences", "source": "file name", "quote": "words copied exactly from the source"}], "groups": [{"heading": "another part", "points": [{"icon": "zap", "heading": "short heading", "text": "one or two sentences", "source": "file name", "quote": "words copied exactly from the source"}]}], "steps": {"heading": "how it works", "items": [{"label": "step", "text": "what happens"}]}, "compare": {"heading": "A or B", "columns": ["A", "B"], "rows": [{"label": "speed", "cells": ["fast", "slow"]}]}, "takeaway": "the one thing to remember"}',
    check: async (raw, docs) => {
      // a poster draws plain text, no maths: $x^2$ → x², the quotes kept as written (they are checked against the sources)
      const v = JSON.parse(JSON.stringify(raw), (k, x: unknown) => (typeof x === 'string' && k !== 'quote' && k !== 'source' ? mathAsText(x) : x));
      return {
        ...v,
        style: v.style ?? undefined,
        aspect: v.aspect ?? undefined,
        steps: v.steps ?? undefined,
        compare: v.compare ?? undefined,
        subtitle: v.subtitle ?? undefined,
        pointsHeading: v.pointsHeading ?? undefined,
        stats: await verifyCites(docs, v.stats),
        charts: await verifyCites(docs, v.charts.map((c: { unit?: string | null }) => ({ ...c, unit: c.unit ?? undefined }))),
        points: await verifyCites(docs, v.points),
        groups: await Promise.all(v.groups.map(async (g: { points: { source: string; quote: string }[] }) => ({ ...g, points: await verifyCites(docs, g.points) }))),
      };
    },
  },
  mindmap: {
    label: 'Mind map',
    ask:
      'Make a mind map of the main ideas of these sources, as a tree. The "root" is the subject of the sources; it has {n} main branches (its "children"), each with 2 to 5 sub-ideas, and only where it helps, a third level below those. ' +
      `Every "label" is a short noun phrase (1 to 6 words, at most 80 characters) in the language of the sources, not a sentence. At most ${MAX_DEPTH} levels below the root, ${MAX_CHILDREN} children for a node (${MAX_BRANCHES} for the root) and ${MAX_NODES} nodes in all.` +
      MAIN_ONLY,
    counts: { fewer: '3 to 5', standard: '5 to 7', more: '7 to 10' },
    shape: mindMap,
    example: '{"title": "a short title", "root": {"label": "the subject", "children": [{"label": "a main idea", "children": [{"label": "a sub-idea"}]}]}}',
  },
  slides: {
    label: 'Slides',
    // Written like a .pptx the AI makes in a chat (SLIDES_FORMAT) and read by the same markdownDeck: one set of rules and layouts.
    ask:
      'Make a slide deck from these sources, with {n} slides in a logical order for a talk. Put a short title in "title" and the slides in "markdown", written like this: ' +
      `${SLIDES_FORMAT} Leave out the \`# Deck title\` line: the app makes the cover from "title". Every slide has a short title (at most 8 words) and a Note: line, what the speaker should explain on it in 2 to 4 sentences. ` +
      LAYOUTS_ASK +
      `A deck of ${VARIED_FROM} slides or more uses at least ${VARIED_LAYOUTS} of these layouts, and never 3 slides of plain bullets in a row.` +
      MAIN_ONLY,
    askFor: (o) => KINDS.slides.ask + (o.deckFormat ? FORMAT_ASK[o.deckFormat] : '') + lookAsk(o) + imageAsk(o),
    counts: { fewer: '5 to 7', standard: '8 to 12', more: '13 to 18' },
    illustrate: true,
    shape: z
      .object({ title: z.string().trim().min(1).max(200), markdown: z.string().trim().min(1) })
      .transform((v, ctx) => {
        try {
          const deck = { ...markdownDeck(v.markdown), title: v.title };
          const long = deck.slides.flatMap((s) => (s.body ? [] : s.bullets)).find((b) => b.length > MAX_BULLET);
          if (long) throw new Error(`a bullet is longer than ${MAX_BULLET} characters ("${long.slice(0, 40)}…"): keep to about 7 words and put the rest in Note:`);
          const layouts = new Set(deck.slides.map((s) => s.layout ?? s.body?.k ?? (s.bullets.length ? 'bullets' : 'divider')));
          if (deck.slides.length >= VARIED_FROM && layouts.size < VARIED_LAYOUTS)
            throw new Error(`every slide has the same layout (${[...layouts].join(', ')}): use at least ${VARIED_LAYOUTS} kinds, each slide the one its content fits (steps, two columns, table, big numbers, quote, divider, or a Layout: such as timeline, hub, cycle, takeaways)`);
          return deck;
        } catch (err) {
          ctx.addIssue({ code: 'custom', path: ['markdown'], message: (err as Error).message });
          return z.NEVER;
        }
      }),
    example:
      '{"title": "a short title for the deck", "markdown": "## The problem\\nIcon: target\\n- a short point\\n- another point\\nNote: what to say about this slide\\n\\n## How it works\\n1. first step\\n2. second step\\nNote: what to say\\n\\n## Conclusion\\n- the key point\\nNote: what to say"}',
  },
  podcast: {
    label: 'Podcast',
    ask: '', // askFor
    askFor: podcastAsk,
    // as its voices were heard to read, gaps between lines included: about 165 words a minute in English, 180 in Vietnamese
    // (a word there is one syllable)
    counts: {
      fewer: '3 minutes in all: about 450 to 550 words',
      standard: '6 minutes in all: about 950 to 1050 words',
      more: '11 minutes in all: about 1750 to 1900 words',
    },
    shape: podcastShape({}),
    shapeFor: podcastShape,
    example: podcastExample({}),
    exampleFor: podcastExample,
    room: OVERVIEW_ROOM, // it talks about the whole of the sources
    record: true,
  },
};

// A video overview: a slide deck whose notes are its narration, each slide shown while its note is read aloud by one voice
// (the app plays them in turn, and the browser records them into a video file: client VideoPlayer.tsx).
// Made like the explainer videos people like to watch: few words on screen (a picture, a highlighted phrase), the
// narration carrying the explanation, a hook up front, the parts announced, and a question to end on.
KINDS.video = {
  ...KINDS.slides,
  label: 'Video',
  ask:
    'Make a narrated explainer video from these sources: a slide deck of {n}, each slide shown while one narrator reads its Note: aloud. Put a short title in "title" and the slides in "markdown", written like this: ' +
    `${SLIDES_FORMAT} Leave out the \`# Deck title\` line: the app makes the cover from "title". ` +
    'The screen supports the voice, it does not repeat it: every slide has one idea, a title of at most 8 words, and little text, at most 4 short keywords or one short sentence with its ==key word== highlighted, never paragraphs. ' +
    'Shape it like a story: the first slide is a big question (a ## title ending with "?" and nothing under it) that hooks the viewer; the second announces the parts as a numbered list; each part starts with a divider; inside the parts use varied layouts (a big statement, two columns to compare, steps, a table such as a trace of a loop, big numbers, a quote, a code block when the subject is code); the last slide is the one idea to keep or a question that looks ahead. ' +
    LAYOUTS_ASK +
    'Every Note: is the narration itself, read aloud word for word: 3 to 8 full spoken sentences (a divider\'s shorter; together as long as the narration asked above) that explain what the slide shows and lead on to the next one; the first opens the video, the last closes it. ' +
    'It may point at what is on screen the way a presenter does ("look at the diamond in this flowchart"), never "this slide shows" or stage directions.' +
    SPOKEN.replace('Everything is', 'Every Note: is') +
    DELIVERY +
    MAIN_ONLY,
  askFor: (o) =>
    KINDS.video.ask +
    (o.count === 'brief' ? ' This is a brief video: no slide announcing the parts and no dividers; after the opening question, 2 or 3 slides of the key ideas, then the one idea to keep.' : '') +
    lookAsk(o) +
    imageAsk(o),
  // its length, as the narrators were heard to read: about 175 words a minute in English, 240 in Vietnamese (a word
  // there is one syllable)
  counts: {
    brief: '4 to 5 slides, with 1 to 1.5 minutes of narration in all: about 180 to 250 words',
    fewer: '7 to 9 slides, with 3 to 4 minutes of narration in all: about 550 to 650 words',
    standard: '10 to 12 slides, with about 5 minutes of narration in all: about 850 to 950 words',
    more: '16 to 19 slides, with 8 to 9 minutes of narration in all: about 1400 to 1550 words',
  },
  shape: (KINDS.slides.shape as z.ZodType<Deck>).refine((d) => d.slides.every((s) => s.notes.trim()), { message: 'every slide needs a Note: line, the words the narrator says over it' }),
  room: OVERVIEW_ROOM, // it talks about the whole of the sources
  narrate: true,
};

// A flashcard as edited in the app: one the person adds has no passage behind it (verified false).
export const EditedCard = z.object({
  front: z.string().trim().min(1).max(2000),
  back: z.string().trim().min(1).max(4000),
  source: z.string().max(500).default(''),
  quote: z.string().max(4000).default(''),
  page: z.number().int().nullable().default(null),
  verified: z.boolean().default(false),
});

// A deck may also show picture sources with no text in them, which the other kinds cannot read.
const withPictures = (notebookId: string, o: StudioOptions, docs: Source[]) => [
  ...docs,
  ...notebookSources(notebookId).filter((s) => s.text === null && s.mime.startsWith('image/') && (o.sources?.length ? o.sources.includes(s.id) : s.selected)),
];

function sourceVisualsAsk(docs: Source[], o: StudioOptions): string {
  const pics = sourcePicturesOf(docs.map((d) => d.id), 30);
  const pdfs = docs.filter((d) => d.mime === 'application/pdf').slice(0, 10);
  const images = docs.filter((d) => d.mime.startsWith('image/')).slice(0, 30);
  if (!pics.length && !pdfs.length && !images.length) return '';
  const about = (text: string) => (text ? `: "${text}"` : '');
  const lines = [
    ...pics.map((p) => `- source:${p.id} (${p.source_name}${p.page ? `, p.${p.page}` : ''}, ${p.width}x${p.height})${about(p.about)}`),
    ...images.map((d) => `- source:${d.id} (${d.name}, a picture)${about(aboutPicture(d.text ?? ''))}`),
    ...pdfs.map((d) => {
      const saved = get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', d.id);
      const count = saved ? (JSON.parse(saved.starts) as number[]).length : 0;
      return `- page:${d.id}:<pageNumber> (${d.name}${count ? `, pages 1..${count}` : ''})`;
    }),
  ];
  const cap = picturesMax(o);
  const modeRule = imageChoice()
    ? `You may use up to ${cap} \`Image:\` lines across the deck, mixing \`Image: source:…\` / \`Image: page:…\` from the list above with English \`Image: …\` illustration descriptions.`
    : `You may use up to ${cap} \`Image:\` lines across the deck. Do NOT invent free-text \`Image:\` descriptions: ONLY use exact \`Image: source:<id>\` or \`Image: page:<sourceId>:<pageNumber>\` entries from the list above.`;
  return (
    `Source visuals available (exact figures extracted from these sources, or full PDF pages with vector diagrams/flowcharts; the quoted text is the caption or what stands around it, so pick one only when that fits the slide):\n${lines.join('\n')}\n` +
    `When a slide explains a figure, diagram, chart or flowchart present in a source, copy its \`Image: source:<id>\` (or \`Image: page:<sourceId>:<pageNumber>\` for vector-drawn PDF slides) verbatim as the slide's \`Image:\` line (using layout \`picture\`, \`pictures\`, or a normal slide). ${modeRule}`
  );
}

// The request for one kind with what the person chose: how many, how hard, and what to focus on.
export function request(kind: Kind, o: StudioOptions, docs: Source[] = []) {
  const parts = [((o.extend && kind.extendAsk) || kind.askFor?.(o) || kind.ask).replace('{n}', kind.counts?.[o.count ?? 'standard'] ?? kind.counts?.standard ?? '').replace('{types}', typesAsk(o))];
  if (kind.illustrate && docs.length) {
    const visuals = sourceVisualsAsk(docs, o);
    if (visuals) parts.push(visuals);
  }
  if (o.extras?.length && kind.extras) parts.push(extrasRequest(o.extras));
  if (o.ui && kind.uiAsk) parts.push(kind.uiAsk);
  if (o.difficulty && o.difficulty !== 'medium') parts.push(DIFFICULTY[o.difficulty]);
  if (o.topic) parts.push(`The user asked for this (follow it, using only the sources): ${o.topic}`);
  if (o.topic && kind.most) parts.push(`If that names a number of them, write exactly that many instead of the number above; ${kind.most} at most, even if it asks for more.`);
  return parts.join('\n');
}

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

// The items in order, evenly spread over them, as many as fit in `room` tokens: they cover all of it, not only its start.
function spread<T>(items: T[], room: number, text: (x: T) => string) {
  const total = items.reduce((n, x) => n + estTokens(text(x)), 0);
  if (total <= room) return items; // a small source fits whole, however little room that is
  if (room < MIN_ROOM) return [];
  const avg = total / (items.length || 1);
  const k = Math.max(1, Math.floor(room / avg));
  const order = k >= items.length ? items : Array.from({ length: k }, (_, j) => items[Math.floor((j * items.length) / k)]);
  let taken = 0;
  return order.filter((x) => taken + estTokens(text(x)) <= room && (taken += estTokens(text(x))) > 0);
}

const tokensOf = (rows: SummaryRow[]) => rows.reduce((n, r) => n + estTokens(r.text), 0);

// For sources too big to send whole, passages of them in reading order. With a topic, the passages that match it best
// in all the sources together (one that does not match gets none); otherwise each source gets a fair share of `budget`
// (a small one is sent whole), evenly spread over it from start to end, so the material covers all of it and not only
// its first pages. Without a topic, a source that has summaries (chat/summaries.ts) gives up to half of its share to
// those of its sections, marked as written by the AI, and the rest to passages: quotes still come from the real text.
// overview: for what has to cover all of it. They get up to two thirds, from the most detailed level that fits whole.
export async function studioSample(docs: Source[], budget: number, topic?: string, overview = false) {
  const ids = docs.map((s) => s.id);
  await ensureIndexed(ids);
  const chosen = new Map<string, Passage[]>(ids.map((id) => [id, []]));
  const summaries = new Map<string, SummaryRow[]>();
  const hits = topic ? (await hybridSearch(topic, ids, 100)).filter((p, _i, a) => p.score >= a[0].score * TOPIC_MIN_SCORE) : [];
  if (hits.length) {
    let left = budget;
    for (const p of hits) {
      const t = estTokens(p.text);
      if (t > left) continue; // a smaller one further down may still fit
      chosen.get(p.attachment_id)!.push(p);
      left -= t;
    }
  } else {
    const size = new Map(docs.map((s) => [s.id, estTokens(s.text ?? '')]));
    let left = budget;
    [...docs].sort((a, b) => size.get(a.id)! - size.get(b.id)!).forEach((s, i, all) => {
      const room = Math.min(size.get(s.id)!, left / (all.length - i));
      left -= room;
      const fresh = room < size.get(s.id)! && s.text ? freshSummaries(s.id, s.text.length) : null;
      let rows = fresh?.filter((r) => r.level === 0) ?? [];
      const share = overview ? (room * 2) / 3 : room / 2;
      for (let l = 1; overview && tokensOf(rows) > share && fresh?.some((r) => r.level === l); l++) rows = fresh!.filter((r) => r.level === l);
      const sums = spread(rows, share, (r) => r.text);
      if (fresh) summaries.set(s.id, sums);
      chosen.get(s.id)!.push(...spread(sourceChunks(s.id), room - tokensOf(sums), (p) => p.text));
    });
  }
  const parts: string[] = [];
  const used: { id: string; name: string; part: 'all' | 'part' | 'none' }[] = [];
  for (const s of docs) {
    const picked = chosen.get(s.id)!.sort((a, b) => a.start - b.start);
    const sums = summaries.get(s.id) ?? [];
    if (!picked.length && !sums.length) {
      used.push({ id: s.id, name: s.name, part: 'none' });
      continue;
    }
    const whole = picked.length === sourceChunks(s.id).length;
    const summed = sums.map((r) => `[Summary of ${pagesLabel(r.page_from, r.page_to) || `part ${r.idx + 1}`}, written by AI: do not quote it]\n${r.text}\n\n`).join('');
    parts.push(`--- Source: ${s.name} ---\n${whole ? '' : '[Excerpts of this source, in order: the rest is left out.]\n'}${summed}${picked.map((p) => `${p.page ? `[page ${p.page}] ` : ''}${p.text}`).join('\n\n')}`);
    used.push({ id: s.id, name: s.name, part: whole ? 'all' : 'part' });
  }
  return { text: parts.join('\n\n'), used };
}

// JSON as models often write it: a raw line break or tab inside a string (a slide deck's Markdown written as it looks),
// invalid unicode escapes from LaTeX (\underline, \uparrow), trailing commas before } or ], or a backslash JSON does not
// know (LaTeX's \( or \{), made what was meant.
export function repairJson(raw: string) {
  const s = raw.replace(/^\uFEFF/, '');
  let out = '';
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (!inString) {
      if (ch === '"') inString = true;
      else if (ch === ',') {
        let j = i + 1;
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === '}' || s[j] === ']') continue;
      }
      out += ch;
    } else if (ch === '\\') {
      const next = s[i + 1] ?? '';
      if (next === 'u') {
        const hex = s.slice(i + 2, i + 6);
        out += /^[0-9a-fA-F]{4}$/.test(hex) ? '\\u' : '\\\\u';
      } else {
        out += '"\\/bfnrt'.includes(next) && next ? `\\${next}` : `\\\\${next}`;
      }
      i++;
    } else if (ch === '"') {
      inString = false;
      out += ch;
    } else if (ch < ' ') out += ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t' : `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return out;
}

// The model's answer as the kind's JSON: fences and words around the object are ignored; anything else is an error
// the next try is told about.
export function parseShape<T>(raw: string, shape: z.ZodType<T>): { ok: true; value: T } | { ok: false; error: string } {
  // the ```json block first: a note around it with braces of its own (LaTeX's \frac{1}{2}) would spoil the cut;
  // greedy to the last fence, as the JSON's own strings may hold ``` (code in a study guide)
  const fenced = /```(?:json)?\s*\n([\s\S]*)```/.exec(raw)?.[1];
  let data: unknown;
  let error = 'there is no JSON object in it';
  for (const text of fenced ? [fenced, raw] : [raw]) {
    const a = text.indexOf('{');
    const b = text.lastIndexOf('}');
    if (a < 0 || b < a) continue;
    try {
      data = JSON.parse(text.slice(a, b + 1));
      break;
    } catch (err) {
      try {
        data = JSON.parse(repairJson(text.slice(a, b + 1))); // a slip that loses nothing: fixed here rather than paid for again
        break;
      } catch {
        error = `it is not valid JSON (${(err as Error).message})`;
      }
    }
  }
  if (data === undefined) return { ok: false, error };
  const r = shape.safeParse(data);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, error: `it does not have the right shape: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'the object'}: ${i.message}`).join('; ')}` };
}

export const running = new Map<string, AbortController>(); // also compare.ts: deleting an item stops it (stopStudio)
export const stopStudio = (id: string) => running.get(id)?.abort();

// ---------- a podcast's voices: one clip per line in data/studio-audio/<output id>/<line>.<ext> ----------
export interface Podcast {
  title: string;
  style: keyof typeof PODCAST_FORMATS;
  speakers: { name: string; role: string; voice?: string }[];
  lines: { speaker: number; text: string; ms?: number }[];
  audio?: 'mp3' | 'wav'; // once read aloud
  voiceModel?: string;
}
const AUDIO_DIR = path.resolve(DATA_DIR, 'studio-audio');
export const audioDir = (id: string) => {
  if (!isSafeId(id)) throw new HttpError(400, 'Invalid output id');
  const dir = path.resolve(AUDIO_DIR, id);
  if (path.dirname(dir) !== AUDIO_DIR) throw new HttpError(400, 'Invalid output id');
  return dir;
};
export const dropAudio = (id: string) => {
  if (!isSafeId(id)) return;
  rmSync(audioDir(id), { recursive: true, force: true });
};
// clips of outputs that are gone (a deleted notebook takes its outputs with it in the database only)
if (existsSync(AUDIO_DIR)) for (const d of readdirSync(AUDIO_DIR)) if (!get('SELECT 1 FROM studio_outputs WHERE id = ?', d)) dropAudio(d);

export const convOf = (conversationId: string | null | undefined) =>
  conversationId ? get<Pick<ConversationRow, 'id' | 'project_id'>>('SELECT id, project_id FROM conversations WHERE id = ?', conversationId) : undefined;

// Reads every line aloud with the Voice tab's model, each speaker with their voice, and says how far it has got.
export async function recordPodcast(id: string, p: Podcast, o: StudioOptions, signal: AbortSignal): Promise<Podcast> {
  const choice = voiceChoice();
  if (!choice) throw new Error('no voice model is picked: pick one under Roles → Voice, then press Record again');
  await heygenVoicesOf(choice); // after a restart HeyGen's voices are not known yet: the speakers' defaults need them
  const auto = defaultVoices(choice.model, p.speakers.length, spokenLanguage(o.language, p.lines.map((l) => l.text).join(' ')));
  const voices = p.speakers.map((_, i) => voiceOf(choice.model, o.voices?.[i]) || auto[i]);
  const row = get<{ notebook_id: string; conversation_id: string | null }>('SELECT notebook_id, conversation_id FROM studio_outputs WHERE id = ?', id);
  const conv = convOf(row?.conversation_id);
  const use = { kind: 'speech' as const, notebookId: row?.notebook_id, conversationId: row?.conversation_id, explicit: true, bypassScope: id, studioId: id };
  dropAudio(id);
  mkdirSync(audioDir(id), { recursive: true });
  let mime: Sound['mime'] | undefined;
  const lines: Podcast['lines'] = [];
  for (const [i, l] of p.lines.entries()) {
    run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Recording ${i + 1}/${p.lines.length}`, Date.now(), id);
    const s = await speak(choice, voices[l.speaker] ?? '', speechText(l.text, o.language), signal, use, conv);
    if (mime && s.mime !== mime) throw new Error('the voice model sent MP3 for some lines and WAV for others');
    mime = s.mime;
    writeFileSync(path.join(audioDir(id), `${i}.${mime === 'audio/wav' ? 'wav' : 'mp3'}`), s.bytes);
    lines.push({ ...l, ms: s.ms });
  }
  return { ...p, speakers: p.speakers.map((s, i) => ({ ...s, voice: voices[i] })), lines, audio: mime === 'audio/wav' ? 'wav' : 'mp3', voiceModel: choice.model };
}

// ---------- a video's narration: one clip per slide in data/studio-audio/<output id>/<n>.<ext>, the cover first ----------
export interface Video extends Deck {
  narration?: number[]; // ms of each clip, once read aloud: the title over the cover, then each slide's note
  marks?: (SpeechMarks | null)[]; // where each clip speaks and pauses (a WAV's): the subtitles follow them
  audio?: 'mp3' | 'wav';
  voiceModel?: string;
  voice?: string;
}
export const narrationOf = (v: Deck) => [v.title, ...v.slides.map((s) => s.notes)];

// Reads the title and every slide's note aloud with the Voice tab's model, in one voice.
export async function narrateVideo(id: string, v: Video, o: StudioOptions, signal: AbortSignal): Promise<Video> {
  const choice = voiceChoice();
  if (!choice) throw new Error('no voice model is picked: pick one under Roles → Voice, then press Record again');
  await heygenVoicesOf(choice);
  const voice = voiceOf(choice.model, o.voices?.[0]) || defaultVoices(choice.model, 1, spokenLanguage(o.language, narrationOf(v).join(' ')))[0] || '';
  const row = get<{ notebook_id: string; conversation_id: string | null }>('SELECT notebook_id, conversation_id FROM studio_outputs WHERE id = ?', id);
  const conv = convOf(row?.conversation_id);
  const use = { kind: 'speech' as const, notebookId: row?.notebook_id, conversationId: row?.conversation_id, explicit: true, bypassScope: id, studioId: id };
  dropAudio(id);
  mkdirSync(audioDir(id), { recursive: true });
  let mime: Sound['mime'] | undefined;
  const texts = narrationOf(v);
  const narration: number[] = [];
  const marks: (SpeechMarks | null)[] = [];
  for (const [i, text] of texts.entries()) {
    run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Recording ${i + 1}/${texts.length}`, Date.now(), id);
    const s = await speak(choice, voice, speechText(text, o.language), signal, use, conv);
    if (mime && s.mime !== mime) throw new Error('the voice model sent MP3 for some slides and WAV for others');
    mime = s.mime;
    writeFileSync(path.join(audioDir(id), `${i}.${mime === 'audio/wav' ? 'wav' : 'mp3'}`), s.bytes);
    narration.push(s.ms);
    marks.push(await speechMarksAny(s.bytes, s.mime));
  }
  return { ...v, narration, marks, audio: mime === 'audio/wav' ? 'wav' : 'mp3', voiceModel: choice.model, voice };
}

// ---------- a deck's pictures: data/studio-pictures/<output id>/<slide index>.<ext>, a pictures slide's others <slide index>-<k>.<ext> ----------
export const pictureName = (slide: number, k = 0) => (k ? `${slide}-${k}` : String(slide));
const PICTURES_DIR = path.resolve(DATA_DIR, 'studio-pictures');
export const picturesDir = (id: string) => {
  if (!isSafeId(id)) throw new HttpError(400, 'Invalid output id');
  const dir = path.resolve(PICTURES_DIR, id);
  if (path.dirname(dir) !== PICTURES_DIR) throw new HttpError(400, 'Invalid output id');
  return dir;
};
export const dropPictures = (id: string) => {
  if (!isSafeId(id)) return;
  rmSync(picturesDir(id), { recursive: true, force: true });
};
if (existsSync(PICTURES_DIR)) for (const d of readdirSync(PICTURES_DIR)) if (!get('SELECT 1 FROM studio_outputs WHERE id = ?', d)) dropPictures(d);
// A picture drawn in the deck's look, its only text a few short quoted labels (a model misspells more).
// Its subject fills the frame (FILL): "plenty of empty space" drew a tiny diagram lost in a big white card.
const DRAW_STYLE: Record<Look, string> = {
  whiteboard: "A hand-drawn sketch-note illustration: confident black ink lines with loose watercolour fills in sage green, sky blue and warm yellow, on a clean white background, like a teacher's explainer video.",
  warm: 'A cosy storybook illustration in soft watercolour and coloured pencil, warm orange, cream and brown tones, rounded friendly shapes, on a warm cream background.',
  fresh: 'A light, airy watercolour illustration in mint green and sky blue with a soft paper texture, on a near-white background.',
  pastel: 'A cute illustration in soft pastel pink, lavender and baby blue, rounded shapes and a few small sparkles, on a light pink background.',
  earthy: 'A calm gouache illustration in muted Morandi tones (sage green, dusty terracotta, warm grey) with a soft paper texture, on a warm beige background.',
  bold: 'A bold neo-brutalist poster illustration: thick black outlines, flat tomato red, cobalt blue and lemon yellow, hard offset shadows, on an off-white background.',
  swiss: 'A Swiss-style geometric illustration: flat shapes in Klein blue and black on an off-white background, on a precise grid, no shading.',
  neon: 'A glowing neon line illustration in cyan and violet on a deep navy background with a faint grid, futuristic.',
  blueprint: 'A technical blueprint drawing: crisp white lines on blueprint blue with a faint grid, precise and schematic.',
  chalk: 'A chalk drawing on a dark green chalkboard: white and pastel chalk lines, slightly smudged, with chalk dust.',
};
const FILL = (aspect: string) => ` Landscape ${aspect}. The subject is drawn large and fills most of the picture, edge to edge with only a small margin; a diagram's shapes are big and bold, never a small figure in the middle of empty space. No border, frame or card drawn around it.`;
const LABELS = ' One clear focal point and at most about 6 parts, with thick lines that read when the picture fills half a slide. The only text in it is the labels in single quotes below, copied letter for letter in large, clear handwriting; no other words, letters, numbers or code anywhere. The scene: ';

const DIAGRAM_ASK = (slide: DeckSlide) =>
  `Look at this PDF page. Find the diagram, flowchart, chart, table or figure that best illustrates this presentation slide and return ONLY its bounding box in 0..1000 normalized coordinates [left, top, right, bottom] (leave ~15 padding around arrows and labels, or null if the whole page is one figure).\n` +
  `Slide title: ${slide.title}\n` +
  (slide.bullets.length ? `Points: ${slide.bullets.join('; ')}\n` : '') +
  (slide.notes ? `Notes: ${slide.notes.slice(0, 300)}\n` : '') +
  `Reply with one JSON object and nothing else: {"box": [x1, y1, x2, y2]} or {"box": null}`;

async function resolveSlideVisionTarget(providerId: string, model: string, conv?: Pick<ConversationRow, 'id' | 'project_id'>): Promise<{ provider: ProviderRow; model: string } | null> {
  try {
    const provider = getProvider(providerId);
    assertMayUse(provider, conv);
    const info = (await listModels(provider).catch(() => [])).find((m) => m.id === model);
    if (info?.vision !== false) return { provider, model };
  } catch {
    // fall through to Vision OCR role
  }
  const ocr = ocrModelChoice();
  if (!ocr) return null;
  try {
    const provider = choiceProvider(ocr);
    assertMayUse(provider, conv);
    return { provider, model: ocr.model };
  } catch {
    return null;
  }
}

async function locateDiagramBox(
  target: { provider: ProviderRow; model: string },
  srcId: string,
  pageNum: number,
  slide: DeckSlide,
  use: { kind: 'studio'; notebookId?: string; conversationId?: string | null; explicit: true; bypassScope: string; studioId: string },
  signal: AbortSignal,
): Promise<{ box: [number, number, number, number] | null; usage?: { prompt_tokens?: number; cached?: number; completion_tokens?: number } }> {
  try {
    const preview = await pagePng(srcId, pageNum, { dpi: 130, width: 1200 });
    const url = `data:image/png;base64,${Buffer.from(preview).toString('base64')}`;
    const body = {
      model: target.model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: DIAGRAM_ASK(slide) },
            { type: 'image_url', image_url: { url } },
          ],
        },
      ],
      stream: true,
      stream_options: { include_usage: true },
    } as ChatCompletionCreateParamsStreaming;
    const splitter = new ThinkSplitter();
    let out = '';
    const r = await streamRound(target.provider, body, signal, () => {}, (c) => (out += splitter.push(c).content), use);
    out += splitter.flush().content;
    const parsed = parseShape(out, z.object({ box: z.array(z.number()).length(4).nullable() }));
    if (!parsed.ok || !parsed.value.box) return { box: null, usage: r.usage };
    const clip = parseClipBox(parsed.value.box);
    return { box: clip.ok ? clip.box : null, usage: r.usage };
  } catch (err) {
    if (signal.aborted) throw err;
    return { box: null };
  }
}

// Places source visuals (Image: source:<id> / Image: page:<sourceId>:<page>) and draws free-text Image: lines with
// the Image tab's model (if picked). A picture that fails is left out so the slide renders cleanly; only abort throws.
export async function illustrate<T extends Deck>(id: string, deck: T, o: StudioOptions, signal: AbortSignal, onlyIndices?: Set<number>): Promise<T> {
  const choice = imageChoice();
  // k 0: the slide's picture; 1 on: the other items' of a pictures slide
  const want = deck.slides
    .flatMap((s, i) => [s.image, ...(s.images ?? [])].flatMap((scene, k) => (scene && (!onlyIndices || onlyIndices.has(i)) ? [{ i, k, scene }] : [])))
    .slice(0, picturesMax(o));
  if (!want.length) return deck;
  const row = get<{ notebook_id: string; conversation_id: string | null; provider_id: string; model: string }>(
    'SELECT notebook_id, conversation_id, provider_id, model FROM studio_outputs WHERE id = ?',
    id,
  );
  const conv = convOf(row?.conversation_id);
  const nbSources = row ? notebookSources(row.notebook_id) : [];
  const sourceById = new Map(nbSources.map((s) => [s.id, s]));
  const picById = new Map(sourcePicturesOf(nbSources.map((s) => s.id), 500).map((p) => [p.id, p]));
  mkdirSync(picturesDir(id), { recursive: true });
  const slides = [...deck.slides];
  const saveSlidePicture = (slideIdx: number, k: number, ext: string, bytes: Uint8Array | Buffer) => {
    writeFileSync(path.join(picturesDir(id), `${pictureName(slideIdx, k)}.${ext}`), bytes);
    const cur = slides[slideIdx];
    slides[slideIdx] = k ? { ...cur, more: Array.from({ length: cur.images!.length }, (_, x) => (x === k - 1 ? ext : (cur.more?.[x] ?? null))) } : { ...cur, picture: ext };
  };
  let visionChecked = false;
  let visionTarget: { provider: ProviderRow; model: string } | null = null;
  const use = { kind: 'studio' as const, notebookId: row?.notebook_id, conversationId: row?.conversation_id, explicit: true as const, bypassScope: id, studioId: id };
  const addLocateUsage = (u?: { prompt_tokens?: number; cached?: number; completion_tokens?: number }) => {
    if (!u) return;
    const inp = u.prompt_tokens ?? 0;
    const cac = u.cached ?? 0;
    const out = u.completion_tokens ?? 0;
    if (!inp && !out) return;
    run(
      'UPDATE studio_outputs SET tokens = NULLIF(COALESCE(tokens, 0) + ?, 0), input_tokens = input_tokens + ?, cached_tokens = cached_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?',
      inp + out, inp, cac, out, id,
    );
  };
  const look = DRAW_STYLE[lookName(deck.style) ?? 'whiteboard'];
  let failed = 0; // misses in a row
  let aiStopped = !choice;
  for (const [n, { i, k, scene }] of want.entries()) {
    const s = slides[i];
    const had = k ? s.more?.[k - 1] : s.picture;
    if (!onlyIndices && had && existsSync(path.join(picturesDir(id), `${pictureName(i, k)}.${had}`))) continue;
    const trimmed = scene.trim();
    const srcMatch = /^source:([\w-]+)$/i.exec(trimmed);
    if (srcMatch) {
      const imgId = srcMatch[1];
      // a figure taken out of a source, or a source that is itself a picture
      const own = sourceById.get(imgId);
      const pic = isSafeId(imgId) ? (picById.get(imgId) ?? (own?.mime.startsWith('image/') ? own : undefined)) : undefined;
      if (!pic || !existsSync(path.join(UPLOAD_DIR, imgId))) continue;
      run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Placing visual ${n + 1}/${want.length}`, Date.now(), id);
      try {
        const bytes = readFileSync(path.join(UPLOAD_DIR, imgId));
        if (pic.mime === 'image/png' || pic.mime === 'image/jpeg' || pic.mime === 'image/webp') {
          saveSlidePicture(i, k, pic.mime.split('/')[1], bytes);
        } else {
          const { png } = await cropImagePng(bytes, null);
          saveSlidePicture(i, k, 'png', png);
        }
      } catch (err) {
        if (signal.aborted) throw err;
      }
      continue;
    }
    const pageMatch = /^page:([\w-]+):(\d+)(?:\s+(\[[^\]]+\]))?$/i.exec(trimmed);
    if (pageMatch) {
      const [, srcId, rawPage, rawBox] = pageMatch;
      const pageNum = Number(rawPage);
      const src = isSafeId(srcId) ? sourceById.get(srcId) : undefined;
      if (!src || src.mime !== 'application/pdf' || !existsSync(path.join(UPLOAD_DIR, srcId))) continue;
      const pages = (await pageStarts(srcId))?.length ?? 0;
      if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > pages) continue;
      let box: ReturnType<typeof parseClipBox> = { ok: true, box: null };
      if (rawBox) {
        try {
          box = parseClipBox(JSON.parse(rawBox));
        } catch {
          continue;
        }
        if (!box.ok) continue;
      }
      if (!box.box && !visionChecked) {
        visionChecked = true;
        if (row?.provider_id && row?.model) visionTarget = await resolveSlideVisionTarget(row.provider_id, row.model, conv);
      }
      if (!box.box && visionTarget) {
        run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Locating diagram ${n + 1}/${want.length}`, Date.now(), id);
        const located = await locateDiagramBox(visionTarget, srcId, pageNum, s, use, signal);
        addLocateUsage(located.usage);
        if (located.box) box = { ok: true, box: located.box };
      }
      run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Rendering visual ${n + 1}/${want.length}`, Date.now(), id);
      try {
        const raw = await pagePng(srcId, pageNum, CLIP_RENDER);
        const { png } = await cropImagePng(raw, box.box);
        saveSlidePicture(i, k, 'png', png);
      } catch (err) {
        if (signal.aborted) throw err;
      }
      continue;
    }
    if (aiStopped) continue;
    run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Drawing ${n + 1}/${want.length}`, Date.now(), id);
    const aspect = s.layout === 'picture' ? '16:9' : '4:3'; // the picture layout fills the slide
    try {
      const p = await makeImage(choice!, { prompt: look + FILL(aspect) + LABELS + scene, aspect, conv, studioId: id }, signal);
      saveSlidePicture(i, k, p.mime.split('/')[1], p.bytes);
      failed = 0;
    } catch (err) {
      if (signal.aborted) throw err;
      if (outOfCredit(err) || ++failed >= 2) {
        console.warn(`Studio ${id}: no more pictures for this deck (${friendlyError(err, 'the image model')})`);
        aiStopped = true;
      }
    }
  }
  return { ...deck, slides };
}

// The script is kept whatever happens to the voices: Record again reads it aloud without writing it again. Never throws
// (make's loop would take a voice failure for a bad answer and write the script again).
async function recordInto<T extends Podcast | Video>(id: string, script: T, o: StudioOptions, signal: AbortSignal, read: (id: string, script: T, o: StudioOptions, signal: AbortSignal) => Promise<T>) {
  const { audio: _a, ...bare } = script; // until read aloud again
  run("UPDATE studio_outputs SET title = ?, content = ?, progress = 'Recording…', updated_at = ? WHERE id = ?", script.title, JSON.stringify(bare), Date.now(), id);
  try {
    const done = await read(id, script, o, signal);
    if ('slides' in done) await filmVideo(id, done, signal);
    run("UPDATE studio_outputs SET status = 'done', content = ?, error = NULL, progress = '', updated_at = ? WHERE id = ?", JSON.stringify(done), Date.now(), id);
  } catch (err) {
    if (signal.aborted) return; // deleted, or stopped with its notebook
    dropAudio(id);
    run("UPDATE studio_outputs SET status = 'error', error = ?, progress = '', updated_at = ? WHERE id = ?", `${'lines' in script ? 'The script is written' : 'The slides are made'}, but reading it aloud failed: ${(err as Error).message}`, Date.now(), id);
  }
}

// A video's MP4 next to its narration (reading it aloud again drops it): each slide's picture shown while its clip plays.
export async function saveVideo(id: string, v: Video, frames: Uint8Array[], signal?: AbortSignal, outro?: Uint8Array[]) {
  const mp4 = await slidesVideo(frames, v.narration!.map((_, i) => path.join(audioDir(id), `${i}.${v.audio}`)), v.narration!, signal, outro);
  writeFileSync(path.join(audioDir(id), 'video.mp4'), mp4);
}

// Once read aloud, the video is made here, so it is ready when the item is: a headless browser photographs the slides
// (video-render.ts). Without one (or ffmpeg) it is only noted: the app then makes it the first time the video opens.
async function filmVideo(id: string, v: Video, signal: AbortSignal) {
  run("UPDATE studio_outputs SET content = ?, progress = 'Making the video…', updated_at = ? WHERE id = ?", JSON.stringify(v), Date.now(), id); // the page reads the slides from here
  try {
    const nb = get<{ notebook_id: string }>('SELECT notebook_id FROM studio_outputs WHERE id = ?', id)!.notebook_id;
    const { slides, outro } = await slideFrames(nb, id, v.narration!.length, signal);
    await saveVideo(id, v, slides, signal, outro);
  } catch (err) {
    if (signal.aborted) throw err;
    console.warn(`Studio ${id}: the video is made when it opens instead (${(err as Error).message})`);
  }
}

function hasRecordableScript(kind: string, raw: string | null | undefined) {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { slides?: unknown; lines?: unknown };
    return kind === 'video' ? Array.isArray(parsed?.slides) : kind === 'podcast' ? Array.isArray(parsed?.lines) : false;
  } catch {
    return false;
  }
}

// Record again: a podcast whose script is there, read aloud anew (after a failure, or with other voices).
export function recordAgain(id: string, voices?: string[]) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if ((row?.kind !== 'podcast' && row?.kind !== 'video') || row.status === 'outline' || !hasRecordableScript(row.kind, row.content)) {
    throw new HttpError(400, 'Only a podcast or a video with its script can be recorded again');
  }
  if (running.has(id)) throw new HttpError(409, 'It is being made now');
  const vc = voiceChoice();
  if (vc) {
    const vp = choiceProvider(vc);
    const conv = convOf(row.conversation_id);
    assertMayUse(vp, conv);
    checkPaidRequest(vp, { kind: 'speech', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
  }
  const o = { ...(JSON.parse(row.options) as StudioOptions), ...(voices && { voices }) };
  run("UPDATE studio_outputs SET status = 'running', error = NULL, options = ?, updated_at = ? WHERE id = ?", JSON.stringify(o), Date.now(), id);
  const ac = new AbortController();
  running.set(id, ac);
  const content = JSON.parse(row.content!);
  void (row.kind === 'video' ? recordInto(id, content as Video, o, ac.signal, narrateVideo) : recordInto(id, content as Podcast, o, ac.signal, recordPodcast)).finally(() => running.delete(id));
}

// Try again: an output that failed is made anew in its place, with the same model and choices. A podcast or video whose
// script was written is only read aloud again (recordAgain): the script is not paid for twice.
export function retryStudio(id: string) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Not found');
  if (running.has(id)) throw new HttpError(409, 'It is being made now');
  if (row.status !== 'error') throw new HttpError(400, 'Only an item that failed can be tried again');
  if ((row.kind === 'podcast' || row.kind === 'video') && hasRecordableScript(row.kind, row.content)) return recordAgain(id);
  const kind = KINDS[row.kind];
  if (!kind) throw new HttpError(400, `Unknown kind "${row.kind}"`);
  const provider = getProvider(row.provider_id); // gone: 404, and the item stays as it was
  const conv = convOf(row.conversation_id);
  assertMayUse(provider, conv);
  checkPaidRequest(provider, { kind: 'studio', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
  dropAudio(id);
  dropPictures(id);
  run("UPDATE studio_outputs SET status = 'running', error = NULL, content = NULL, progress = '', tries = 0, tokens = NULL, input_tokens = 0, cached_tokens = 0, output_tokens = 0, updated_at = ? WHERE id = ?", Date.now(), id);
  const ac = new AbortController();
  running.set(id, ac);
  void make(id, row.notebook_id, kind, JSON.parse(row.options) as StudioOptions, provider, row.model, ac.signal).finally(() => running.delete(id));
}

// One slide of a finished deck or explainer video written again as the person asks ("shorter", "a table of A and B"), by
// the model that made it, with the passages of its sources nearest to that slide: the rest stays as it was (pictures kept
// unless a new Image: line is given). For a video, its clip is re-narrated only if Note: changed, and video.mp4 is rebuilt.
// The slide it replaces is kept for Undo (undoRevise), one step back.
const REVISE_ROOM = 6000; // tokens of sources sent with the slide
export type Revised = (Deck | Video) & { undo?: { index: number; slide: DeckSlide; ms?: number; marks?: SpeechMarks | null } };
export async function reviseSlide(id: string, index: number, instruction: string, signal: AbortSignal) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Not found');
  if ((row.kind !== 'slides' && row.kind !== 'video') || row.status !== 'done' || !row.content) throw new HttpError(400, 'Only a finished slide deck or video has its slides revised');
  if (running.has(id)) throw new HttpError(409, 'It is being changed now');
  const deck = JSON.parse(row.content) as Revised;
  const old = deck.slides[index];
  if (!old) throw new HttpError(404, 'No such slide');
  const isVideo = row.kind === 'video';
  const provider = getProvider(row.provider_id);
  const conv = convOf(row.conversation_id);
  assertMayUse(provider, conv);
  checkPaidRequest(provider, { kind: 'studio', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
  const ac = new AbortController();
  signal.addEventListener('abort', () => ac.abort());
  running.set(id, ac); // deleting the deck meanwhile stops it (stopStudio)
  try {
    const o = JSON.parse(row.options) as StudioOptions;
    const docs = o.sources?.length ? notebookSources(row.notebook_id).filter((s) => o.sources!.includes(s.id) && s.text !== null) : readable(row.notebook_id);
    const sources = docs.length ? (await studioSample(docs, REVISE_ROOM, `${old.title} ${instruction}`)).text : '';
    const { picture: _p, image: _i, images: _im, more: _m, ...shown } = old;
    const visuals = docs.length ? sourceVisualsAsk(withPictures(row.notebook_id, o, docs), o) : '';
    const shape = z.object({ markdown: z.string().trim().min(1) }).transform((v, ctx) => {
      try {
        const slides = markdownDeck(v.markdown).slides;
        if (slides.length !== 1) throw new Error(`it has ${slides.length} slides: write exactly one (one ## line)`);
        const long = slides[0].body ? undefined : slides[0].bullets.find((b) => b.length > MAX_BULLET);
        if (long) throw new Error(`a bullet is longer than ${MAX_BULLET} characters ("${long.slice(0, 40)}…"): shorten it and put the rest in Note:`);
        if (isVideo && !slides[0].notes.trim()) throw new Error('a video slide needs a Note: line for what the narrator says over it');
        return slides[0];
      } catch (err) {
        ctx.addIssue({ code: 'custom', path: ['markdown'], message: (err as Error).message });
        return z.NEVER;
      }
    });
    const base: ChatCompletionMessageParam[] = [
      { role: 'system', content: STUDIO_SYSTEM },
      {
        role: 'user',
        content:
          `${sources}\n\n---\n\nThis is slide ${index + 2} of the ${isVideo ? 'video' : 'slide deck'} "${deck.title}" (slide 1 is its cover), as JSON:\n${JSON.stringify(shown)}\n\n` +
          `Write this one slide again as the user asks: ${instruction}\nChange only what that asks; keep the rest, its language and its Note: (rewritten only as far as the change needs). Use only what the sources say. ` +
          (isVideo ? `Because this is a narrated video, keep screen bullets super brief (keywords only) and make Note: clear spoken sentences.${SPOKEN.replace('Everything is', 'Every Note: is')} ` : '') +
          (visuals ? `\n${visuals}\n` : '') +
          `Write it like one slide of this format: ${SLIDES_FORMAT} One ## slide only: no # Deck title, Style:, Theme: or Icons: line.\nReply with one JSON object and nothing else: {"markdown": "## Slide title\\n…\\nNote: …"}`,
      },
    ];
    const info = (await listModels(provider).catch(() => [])).find((i) => i.id === row.model);
    const params = { ...apiParams({ ...Params.parse(settingsFor(provider.id, row.model).params), json_schema: undefined }, provider), ...effortParams(info, o.thinking ?? 'low', provider.kind) };
    const use = { kind: 'studio' as const, notebookId: row.notebook_id, conversationId: row.conversation_id, explicit: true, bypassScope: id, studioId: id };
    let messages = base;
    let tokens = 0;
    let inputTokens = 0;
    let cachedTokens = 0;
    let outputTokens = 0;
    let error = '';
    for (let tries = 1; tries <= 2; tries++) {
      const splitter = new ThinkSplitter();
      let text = '';
      const body = { model: row.model, messages, stream: true, stream_options: { include_usage: true }, ...params } as ChatCompletionCreateParamsStreaming;
      const r = await streamRound(provider, body, ac.signal, () => {}, (c) => (text += splitter.push(c).content), use);
      text += splitter.flush().content;
      const inp = r.usage?.prompt_tokens ?? 0;
      const cac = r.usage?.cached ?? 0;
      const out = r.usage?.completion_tokens ?? 0;
      inputTokens += inp;
      cachedTokens += cac;
      outputTokens += out;
      tokens += inp + out;
      const p = parseShape(text, shape);
      if (p.ok) {
        // read again: a style change may have come in while the model wrote
        let now = JSON.parse(get<{ content: string }>('SELECT content FROM studio_outputs WHERE id = ?', id)!.content) as Revised;
        const newImage = p.value.image && p.value.image !== old.image ? p.value.image : undefined;
        const newImages = p.value.images && JSON.stringify(p.value.images) !== JSON.stringify(old.images) ? p.value.images : undefined;
        const nextSlide: DeckSlide = {
          ...p.value,
          ...(newImage ? { image: newImage } : old.image ? { image: old.image, ...(old.picture && { picture: old.picture }) } : {}),
          ...(newImages ? { images: newImages } : old.images ? { images: old.images, ...(old.more && { more: old.more }) } : {}),
        };
        now.slides[index] = nextSlide;
        if (newImage || newImages) {
          now = await illustrate(id, now, o, ac.signal, new Set([index]));
        }
        const vid = now as Video & { undo?: Revised['undo'] };
        const clipIdx = index + 1;
        const oldMs = isVideo ? vid.narration?.[clipIdx] : undefined;
        const oldMarks = isVideo ? vid.marks?.[clipIdx] : undefined;
        if (isVideo && vid.audio) {
          const clipFile = path.join(audioDir(id), `${clipIdx}.${vid.audio}`);
          const needsSpeech = p.value.notes.trim() !== old.notes.trim() || !existsSync(clipFile);
          if (needsSpeech) {
            const vc = voiceChoice();
            if (!vc) throw new HttpError(400, 'Pick a voice model on Roles → Voice to re-record this slide.');
            const vp = choiceProvider(vc);
            assertMayUse(vp, conv);
            checkPaidRequest(vp, { kind: 'speech', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
            await heygenVoicesOf(vc);
            const voice = vid.voice || voiceOf(vc.model, o.voices?.[0]) || defaultVoices(vc.model, 1, spokenLanguage(o.language, narrationOf(vid).join(' ')))[0] || '';
            const speechUse = { kind: 'speech' as const, notebookId: row.notebook_id, conversationId: row.conversation_id, explicit: true, bypassScope: id, studioId: id };
            const s = await speak(vc, voice, speechText(p.value.notes, o.language), ac.signal, speechUse, conv);
            const ext = s.mime === 'audio/wav' ? 'wav' : 'mp3';
            if (ext !== vid.audio) throw new HttpError(400, 'Voice audio format changed: use Record again to re-record the full video.');
            mkdirSync(audioDir(id), { recursive: true });
            const undoClip = path.join(audioDir(id), `${clipIdx}.undo.${ext}`);
            if (existsSync(clipFile)) copyFileSync(clipFile, undoClip);
            writeFileSync(clipFile, s.bytes);
            if (vid.narration) vid.narration[clipIdx] = s.ms;
            if (vid.marks) vid.marks[clipIdx] = await speechMarksAny(s.bytes, s.mime);
          }
          rmSync(path.join(audioDir(id), 'video.mp4'), { force: true });
        }
        now.undo = { index, slide: old, ...(oldMs !== undefined && { ms: oldMs }), ...(oldMarks !== undefined && { marks: oldMarks }) };
        run(
          'UPDATE studio_outputs SET content = ?, tokens = NULLIF(COALESCE(tokens, 0) + ?, 0), input_tokens = input_tokens + ?, cached_tokens = cached_tokens + ?, output_tokens = output_tokens + ?, progress = ?, updated_at = ? WHERE id = ?',
          JSON.stringify(now),
          tokens,
          inputTokens,
          cachedTokens,
          outputTokens,
          '',
          Date.now(),
          id,
        );
        if (isVideo && vid.audio && vid.narration?.length) await filmVideo(id, vid, ac.signal);
        return;
      }
      error = p.error;
      messages = [...base, { role: 'assistant', content: text.slice(0, 4000) }, { role: 'user', content: `That answer cannot be used: ${p.error}. Reply again with only the JSON object.` }];
    }
    run(
      'UPDATE studio_outputs SET tokens = NULLIF(COALESCE(tokens, 0) + ?, 0), input_tokens = input_tokens + ?, cached_tokens = cached_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?',
      tokens,
      inputTokens,
      cachedTokens,
      outputTokens,
      id,
    );
    throw new HttpError(502, `The model's slide could not be used: ${error}`);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(ac.signal.aborted ? 499 : 502, ac.signal.aborted ? 'Stopped' : friendlyError(err, provider.name));
  } finally {
    running.delete(id);
  }
}

type InfographicData = z.infer<typeof infographic> & { undo?: unknown };
function stripCiteProof(raw: InfographicData): Record<string, unknown> {
  const dropProof = <T extends Record<string, unknown>>(obj: T): T => {
    const copy = { ...obj };
    delete copy.verified;
    delete copy.attachment_id;
    delete copy.start;
    delete copy.length;
    delete copy.page;
    return copy;
  };
  return {
    title: raw.title,
    ...(raw.subtitle && { subtitle: raw.subtitle }),
    ...(raw.style && { style: raw.style }),
    ...(raw.aspect && { aspect: raw.aspect }),
    stats: (raw.stats ?? []).map(dropProof),
    ...(raw.charts?.length && { charts: raw.charts.map(dropProof) }),
    ...(raw.pointsHeading && { pointsHeading: raw.pointsHeading }),
    points: (raw.points ?? []).map(dropProof),
    ...(raw.groups?.length && { groups: raw.groups.map((g) => ({ ...g, points: g.points.map(dropProof) })) }),
    ...(raw.steps && { steps: raw.steps }),
    ...(raw.compare && { compare: raw.compare }),
    takeaway: raw.takeaway,
  };
}

// Rewrites an existing Infographic as asked while preserving unchanged panels, style, aspect ratio, and citation checks.
export async function reviseInfographic(id: string, instruction: string, signal: AbortSignal) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Not found');
  if (row.kind !== 'infographic' || row.status !== 'done' || !row.content) throw new HttpError(400, 'Only a finished infographic can be revised');
  if (running.has(id)) throw new HttpError(409, 'It is being changed now');
  const prev = JSON.parse(row.content) as InfographicData;
  const provider = getProvider(row.provider_id);
  const conv = convOf(row.conversation_id);
  assertMayUse(provider, conv);
  checkPaidRequest(provider, { kind: 'studio', conversationId: row.conversation_id, isExplicit: true, peekBypass: true });
  const ac = new AbortController();
  signal.addEventListener('abort', () => ac.abort());
  running.set(id, ac);
  try {
    const o = JSON.parse(row.options) as StudioOptions;
    const docs = o.sources?.length ? notebookSources(row.notebook_id).filter((s) => o.sources!.includes(s.id) && s.text !== null) : readable(row.notebook_id);
    const sources = docs.length ? (await studioSample(docs, REVISE_ROOM, `${prev.title} ${instruction}`)).text : '';
    const current = stripCiteProof(prev);
    const base: ChatCompletionMessageParam[] = [
      { role: 'system', content: STUDIO_SYSTEM },
      {
        role: 'user',
        content:
          `${sources}\n\n---\n\nHere is the current infographic as JSON:\n${JSON.stringify(current)}\n\n` +
          `Revise this infographic as the user asks: ${instruction}\n` +
          `Change only what the user asked; keep the other parts, citations (source + exact quote), and language intact. Use only facts and numbers stated in the sources. Reply with one JSON object and nothing else, matching this shape:\n${KINDS.infographic.example}`,
      },
    ];
    const info = (await listModels(provider).catch(() => [])).find((i) => i.id === row.model);
    const params = { ...apiParams({ ...Params.parse(settingsFor(provider.id, row.model).params), json_schema: undefined }, provider), ...effortParams(info, o.thinking ?? 'low', provider.kind) };
    const use = { kind: 'studio' as const, notebookId: row.notebook_id, conversationId: row.conversation_id, explicit: true, bypassScope: id, studioId: id };
    let messages = base;
    let tokens = 0;
    let inputTokens = 0;
    let cachedTokens = 0;
    let outputTokens = 0;
    let error = '';
    for (let tries = 1; tries <= 2; tries++) {
      const splitter = new ThinkSplitter();
      let text = '';
      const body = { model: row.model, messages, stream: true, stream_options: { include_usage: true }, ...params } as ChatCompletionCreateParamsStreaming;
      const r = await streamRound(provider, body, ac.signal, () => {}, (c) => (text += splitter.push(c).content), use);
      text += splitter.flush().content;
      const inp = r.usage?.prompt_tokens ?? 0;
      const cac = r.usage?.cached ?? 0;
      const out = r.usage?.completion_tokens ?? 0;
      inputTokens += inp;
      cachedTokens += cac;
      outputTokens += out;
      tokens += inp + out;
      const p = parseShape(text, infographic);
      if (p.ok) {
        const checked = (await KINDS.infographic.check!(p.value, docs)) as InfographicData;
        const latest = JSON.parse(get<{ content: string }>('SELECT content FROM studio_outputs WHERE id = ?', id)!.content) as InfographicData;
        const { undo: _oldUndo, ...snapshot } = prev;
        const next: InfographicData = {
          ...checked,
          ...(latest.style && { style: latest.style }),
          ...(latest.aspect && { aspect: latest.aspect }),
          undo: snapshot,
        };
        run(
          'UPDATE studio_outputs SET title = ?, content = ?, tokens = NULLIF(COALESCE(tokens, 0) + ?, 0), input_tokens = input_tokens + ?, cached_tokens = cached_tokens + ?, output_tokens = output_tokens + ?, updated_at = ? WHERE id = ?',
          next.title,
          JSON.stringify(next),
          tokens,
          inputTokens,
          cachedTokens,
          outputTokens,
          Date.now(),
          id,
        );
        return;
      }
      error = p.error;
      messages = [...base, { role: 'assistant', content: text.slice(0, 4000) }, { role: 'user', content: `That answer cannot be used: ${p.error}. Reply again with only the JSON object.` }];
    }
    run(
      'UPDATE studio_outputs SET tokens = NULLIF(COALESCE(tokens, 0) + ?, 0), input_tokens = input_tokens + ?, cached_tokens = cached_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?',
      tokens,
      inputTokens,
      cachedTokens,
      outputTokens,
      id,
    );
    throw new HttpError(502, `The model's infographic could not be used: ${error}`);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(ac.signal.aborted ? 499 : 502, ac.signal.aborted ? 'Stopped' : friendlyError(err, provider.name));
  } finally {
    running.delete(id);
  }
}

// The slide (or infographic) the last Revise replaced, put back (once: there is no redo).
export function undoRevise(id: string) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row?.content) throw new HttpError(400, 'Nothing to undo');
  if (row.kind === 'infographic') {
    const current = JSON.parse(row.content) as InfographicData;
    if (!current.undo || typeof current.undo !== 'object') throw new HttpError(400, 'Nothing to undo');
    const restored = current.undo as InfographicData;
    run('UPDATE studio_outputs SET title = ?, content = ?, updated_at = ? WHERE id = ?', restored.title, JSON.stringify(restored), Date.now(), id);
    return;
  }
  const deck = JSON.parse(row.content) as Revised;
  if (!deck?.undo) throw new HttpError(400, 'Nothing to undo');
  deck.slides[deck.undo.index] = deck.undo.slide;
  if (row.kind === 'video') {
    const vid = deck as Video & { undo?: Revised['undo'] };
    const clipIdx = deck.undo.index + 1;
    if (vid.audio) {
      const undoClip = path.join(audioDir(id), `${clipIdx}.undo.${vid.audio}`);
      const clipFile = path.join(audioDir(id), `${clipIdx}.${vid.audio}`);
      if (existsSync(undoClip)) {
        copyFileSync(undoClip, clipFile);
        rmSync(undoClip, { force: true });
      }
      if (vid.narration && deck.undo.ms !== undefined) vid.narration[clipIdx] = deck.undo.ms;
      if (vid.marks && 'marks' in deck.undo) vid.marks[clipIdx] = deck.undo.marks ?? null;
    }
    rmSync(path.join(audioDir(id), 'video.mp4'), { force: true });
  }
  delete deck.undo;
  run('UPDATE studio_outputs SET content = ?, updated_at = ? WHERE id = ?', JSON.stringify(deck), Date.now(), id);
}

// A server stopped mid-way leaves rows marked running that nothing will finish.
run("UPDATE studio_outputs SET status = 'error', error = 'Stopped: the app was restarted while this was being made.' WHERE status = 'running'");
// the Interactive kind is gone (reports hold ```ui blocks instead); its items would show as empty lists
run("DELETE FROM studio_outputs WHERE kind = 'interactive'");

// What each item's pictures and voices cost (its words are its own tokens): per model, for the list's total to price
const mediaOf = (notebookId: string) => {
  const rows = all<{ studio_id: string; provider_id: string; model: string; requests: number; input: number; cached: number; output: number; picture: number; usd: number | null }>(
    `SELECT u.studio_id, u.provider_id, u.model, count(*) AS requests, sum(u.input) AS input, sum(u.cached) AS cached, sum(u.output) AS output, sum(u.picture) AS picture, sum(u.usd) AS usd
     FROM usage_log u JOIN studio_outputs s ON s.id = u.studio_id WHERE s.notebook_id = ? AND u.kind != 'studio' GROUP BY u.studio_id, u.provider_id, u.model`,
    notebookId,
  );
  const by = new Map<string, Omit<(typeof rows)[number], 'studio_id'>[]>();
  for (const { studio_id, ...r } of rows) by.set(studio_id, [...(by.get(studio_id) ?? []), r]);
  return by;
};
export const studioOutputs = (notebookId: string) => {
  const media = mediaOf(notebookId);
  return all<StudioOutputRow>('SELECT * FROM studio_outputs WHERE notebook_id = ? ORDER BY created_at DESC', notebookId).map(({ content, sources, options, ...o }) => ({
    ...o,
    ...(media.has(o.id) && { media: media.get(o.id) }),
    content: content ? JSON.parse(content) : null,
    options: JSON.parse(options) as StudioOptions,
    sources: JSON.parse(sources) as ReturnType<typeof studioInput>['used'],
  }));
};

// Starts making one output in the background; the row says how it went (running → done or error).
export function startStudio(notebookId: string, kind: string, provider: ProviderRow, model: string, options: StudioOptions = {}, conversationId: string | null = null) {
  const id = randomUUID();
  const now = Date.now();
  run(
    "INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, options, conversation_id, created_at, updated_at) VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?)",
    id, notebookId, kind, KINDS[kind].label, provider.id, model, JSON.stringify(options), conversationId, now, now,
  );
  const ac = new AbortController();
  running.set(id, ac);
  void make(id, notebookId, KINDS[kind], options, provider, model, ac.signal).finally(() => running.delete(id));
  return id;
}

// A notebook chat's way to start one when the person asks ("make 20 flashcards on chapter 2"): the same pipeline as the
// Studio buttons, with the chat's provider and the model answering, counted in that chat. who: read when it runs, once
// Auto has picked the model. ui: Interactive answers is on, so reports may hold ```ui blocks.
// Every choice of the Studio dialog (StudioOptions but `ui`, which follows the chat's Interactive answers), for the
// chat's studio_create and an agent's nb_studio alike, so asking the AI can do all the dialog does.
export const STUDIO_PARAMS = {
  topic: { type: 'string', description: "What to focus on, in the user's words (e.g. only chapter 2, for a beginner). Leave out for the whole sources" },
  // shortcut: these descriptions go with every notebook chat round; cut to what a name does not say. If a small model
  // starts picking the wrong option, give that one its longer wording back.
  count: { type: 'string', enum: ['brief', 'fewer', 'standard', 'more'], description: 'How many items; for podcast/video its length (video: brief ~1 min, fewer 3-4, standard ~5, more 8-9); for infographic how detailed' },
  difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'], description: 'flashcards and quiz' },
  extend: { type: 'boolean', description: 'quiz only: new applied problems built from the sources instead of questions on them, when the user asks for extend or harder problems' },
  questionTypes: { type: 'array', items: { type: 'string', enum: ['single', 'multi', 'cloze', 'match'] }, description: 'quiz only: cloze = fill the blanks, match = join pairs of two columns. Default single and multi; add cloze or match when asked or for a varied quiz' },
  extras: { type: 'array', items: { type: 'string', enum: ['summary', 'keypoints', 'faq', 'table'] }, description: 'studyguide only: parts to add, only those asked for' },
  language: { type: 'string', description: "Output language, e.g. English, Japanese, Vietnamese. Default: the sources' language" },
  sources: { type: 'array', items: { type: 'string' }, description: 'Source names as listed, ticked or not. Default: the ticked ones' },
  thinking: { type: 'string', enum: ['none', 'low', 'medium', 'high'], description: 'Default low (medium for an extend quiz); higher only when asked' },
  style: {
    type: 'string',
    enum: Object.keys(PODCAST_FORMATS),
    description: 'podcast only: talk = deep dive, 2-4 people (default); brief = one host, quick; critique = expert review of the sources; debate = sides argued; talkshow = lively, wide audience; lesson = 1-2 teachers. Length by count: fewer ~3 min, standard ~6, more ~11',
  },
  speakers: { type: 'number', description: 'podcast only: brief 1, lesson 1-2, critique 2-3, others 2-4' },
  look: { type: 'string', enum: ['auto', ...LOOKS], description: 'slides and video: only when the user asks for a look' },
  pictures: { type: 'string', enum: ['default', 'more'], description: 'slides and video: more = a drawn picture on most slides' },
  poster: { type: 'string', enum: ['auto', ...POSTER_STYLES], description: 'infographic only, when the user asks for a style: the same looks as slides (see look)' },
  aspect: { type: 'string', enum: [...POSTER_ASPECTS], description: 'infographic only: portrait (vertical poster, default), landscape (wide 16:9 board), or square (1:1)' },
  review: { type: 'boolean', description: 'slides and video: stop after writing the slides so the user checks them before pictures and voice; only when asked' },
  deckFormat: { type: 'string', enum: ['presenter', 'detailed'], description: 'slides only: presenter = few words, explanation in speaker notes; detailed = full sentences to read alone. Only when asked' },
  voices: { type: 'array', items: { type: 'string' }, description: "Only when the user names voices: podcast one per speaker in order, video the narrator; a voice id or name of the Voice tab's model, '' for a default" },
};

export function studioTool(
  notebookId: string,
  conversationId: string,
  who: () => { provider: ProviderRow; model: string },
  ui: boolean,
  conv?: Pick<ConversationRow, 'id' | 'project_id'>,
): [string, Entry] {
  const kinds = Object.keys(KINDS);
  return [
    'studio_create',
    {
      def: fn(
        'studio_create',
        `Start making a Studio item from the notebook's ticked sources when the user asks for one: ${kinds.map((k) => `${k} (${KINDS[k].label})`).join(', ')}. It is made in the background and shows in this chat when ready (and in the notebook's Studio panel), every quote checked against the sources. Prefer this over writing flashcards, a quiz or a \`\`\`ui study block yourself; after calling it, just tell the user it will show here.`,
        { kind: { type: 'string', enum: kinds }, ...STUDIO_PARAMS },
        ['kind'],
      ),
      approvalKey: () => null, // what the user asked for, from the sources this chat already reads, with the same model
      run: async (a) => {
        const kind = String(a.kind ?? '');
        if (!kinds.includes(kind)) return { ok: false, text: `Unknown kind "${kind}". Use one of: ${kinds.join(', ')}` };
        // sources by name, ticked or not (the dialog's picker); none: the ticked ones
        const all = notebookSources(notebookId);
        const names = (Array.isArray(a.sources) ? a.sources : a.sources ? [a.sources] : []).map((n) => String(n).trim().toLowerCase());
        const sources = names.map((n) => all.find((s) => s.name.toLowerCase() === n)?.id);
        if (sources.includes(undefined)) return { ok: false, text: `No source "${names[sources.indexOf(undefined)]}". Sources: ${all.map((s) => s.name).join(', ') || 'none'}` };
        const o = StudioOptions.safeParse({
          topic: a.topic || undefined,
          count: a.count || undefined,
          difficulty: a.difficulty || undefined,
          language: a.language || undefined,
          thinking: a.thinking || (a.extend === true ? 'medium' : undefined), // as the dialog: new problems take working out
          extend: a.extend === true || undefined,
          // none given: the dialog's default (client StudioDialogs DEFAULT_TYPES), not the single-only of old items
          questionTypes: Array.isArray(a.questionTypes) && a.questionTypes.length ? a.questionTypes : kind === 'quiz' ? ['single', 'multi'] : undefined,
          extras: Array.isArray(a.extras) && a.extras.length ? a.extras : undefined,
          style: a.style || undefined,
          speakers: a.speakers ? Number(a.speakers) : undefined,
          voices: Array.isArray(a.voices) && a.voices.length ? a.voices.map(String) : undefined,
          look: a.look || undefined,
          pictures: a.pictures || undefined,
          poster: a.poster || undefined,
          aspect: a.aspect || undefined,
          review: a.review === true || a.review === 'true' || undefined,
          deckFormat: a.deckFormat || undefined, // not `format`: 9Router strips an argument of that name
          sources: sources.length ? sources : undefined,
          ui: ui || undefined,
        });
        if (!o.success) return { ok: false, text: `Wrong options: ${o.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` };
        if (o.data.review && kind !== 'slides' && kind !== 'video') return { ok: false, text: 'review is for slides and video only: leave it out for this kind.' };
        if (o.data.extend && kind !== 'quiz') return { ok: false, text: 'extend is for a quiz only: leave it out for this kind.' };
        if (o.data.questionTypes && kind !== 'quiz') return { ok: false, text: 'questionTypes is for a quiz only: leave it out for this kind.' };
        if (o.data.extras && kind !== 'studyguide') return { ok: false, text: 'extras is for a studyguide only: make each of those as its part of a studyguide.' };
        if ((o.data.style || o.data.speakers) && kind !== 'podcast') return { ok: false, text: 'style and speakers are for a podcast only: leave them out for this kind.' };
        if ((o.data.look || o.data.pictures) && kind !== 'slides' && kind !== 'video') return { ok: false, text: 'look and pictures are for slides and video only: leave them out for this kind.' };
        if (o.data.poster && kind !== 'infographic') return { ok: false, text: 'poster is for an infographic only: leave it out for this kind.' };
        if (o.data.aspect && kind !== 'infographic') return { ok: false, text: 'aspect is for an infographic only: leave it out for this kind.' };
        if (o.data.deckFormat && kind !== 'slides') return { ok: false, text: 'deckFormat is for slides only: leave it out for this kind.' };
        if (o.data.count === 'brief' && kind !== 'video') return { ok: false, text: 'count brief is for a video only: use fewer, standard or more.' };
        if (o.data.voices && kind !== 'podcast' && kind !== 'video') return { ok: false, text: 'voices are for a podcast or a video only: leave them out for this kind.' };
        if (o.data.voices && kind === 'video' && o.data.voices.length > 1) return { ok: false, text: 'a video has one narrator: give one voice.' };
        if (kind === 'podcast' || kind === 'video') {
          // said before a script is written for nothing: it is read aloud with the Voice tab's model
          const vc = voiceChoice();
          if (!vc) return { ok: false, text: 'No voice model is picked yet: ask the user to pick one under Roles → Voice, then try again.' };
          const known = voicesFor(vc.model);
          if (o.data.voices && known.length) {
            // a voice as the user said it ("Hoài My", "kore") becomes its id; '' keeps that speaker's default
            const ids = o.data.voices.map((x) => (x ? known.find((k) => k.id.toLowerCase() === x.toLowerCase() || k.name.toLowerCase() === x.toLowerCase())?.id : ''));
            const bad = o.data.voices.find((_, i) => ids[i] === undefined);
            if (bad) return { ok: false, text: `${vc.model} has no voice "${bad}". Its voices: ${known.map((k) => `${k.id}${k.name !== k.id ? ` "${k.name}"` : ''}${k.gender ? ` (${k.gender})` : ''}`).join(', ')}` };
            o.data.voices = ids as string[];
          }
        }
        if (!sources.length && !readable(notebookId).length) return { ok: false, text: 'No source is ticked: ask the user to tick the sources to use in the Sources panel, or name them in sources, then try again.' };
        // a small model may call it again on the next round: the same item still being made is not started twice
        const twin = get<{ id: string }>("SELECT id FROM studio_outputs WHERE notebook_id = ? AND conversation_id = ? AND kind = ? AND options = ? AND status = 'running'", notebookId, conversationId, kind, JSON.stringify(o.data));
        if (twin) return { ok: true, text: `That ${KINDS[kind].label} is already being made (item ${twin.id}, notebook ${notebookId}): do not start it again. Tell the user it shows in this chat when it is ready.` };
        const { provider, model } = who();
        const c = conv ?? convOf(conversationId);
        assertMayUse(provider, c);
        checkPaidRequest(provider, { kind: 'studio', conversationId, isExplicit: true, peekBypass: true });
        const id = startStudio(notebookId, kind, provider, model, o.data, conversationId);
        // the ids let the chat show the item in place (client components/chat/StudioInChat.tsx)
        return { ok: true, text: `Started ${KINDS[kind].label} in Studio (item ${id}, notebook ${notebookId}). Tell the user it shows in this chat when it is ready (usually within a minute), and in the notebook's Studio panel; do not write it out in your answer.` };
      },
    },
  ];
}

// What is done once the model's answer has its shape: the look picked in Studio set, the pictures drawn, the voices
// recorded, then saved as done.
async function finishMaking(id: string, kind: Kind, made: { title: string }, o: StudioOptions, signal: AbortSignal) {
  let value = made;
  if (kind.illustrate && o.look && o.look !== 'auto') (value as Deck).style = lookName(o.look); // picked in Studio: whatever the model wrote
  if (kind === KINDS.infographic && o.poster && o.poster !== 'auto') (value as { style?: string }).style = o.poster; // likewise
  if (kind === KINDS.infographic && o.aspect) (value as { aspect?: PosterAspect }).aspect = o.aspect;
  if (kind.illustrate) value = await illustrate(id, value as Deck, o, signal);
  if (kind.record) return await recordInto(id, value as Podcast, o, signal, recordPodcast);
  if (kind.narrate) return await recordInto(id, value as Video, o, signal, narrateVideo);
  run("UPDATE studio_outputs SET status = 'done', title = ?, content = ?, error = NULL, updated_at = ? WHERE id = ?", value.title, JSON.stringify(value), Date.now(), id);
}

// Slides or a video waiting for review (StudioOptions.review): the Markdown as the person left it is read as the model's
// answer would be (the same checks: layouts, bullets, every narration line), then the pictures and voices are made.
const DeckText = z.object({ title: z.string().trim().min(1).max(200), markdown: z.string().trim().min(1).max(200_000) });
export function continueStudio(id: string, edited: z.infer<typeof DeckText>) {
  const row = get<StudioOutputRow>('SELECT * FROM studio_outputs WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Not found');
  if (running.has(id)) throw new HttpError(409, 'It is being made now');
  if (row.status !== 'outline') throw new HttpError(400, 'Only slides waiting for review can be made from here');
  const kind = KINDS[row.kind];
  const o = JSON.parse(row.options) as StudioOptions;
  const p = parseShape(JSON.stringify(DeckText.parse(edited)), kind.shapeFor?.(o) ?? kind.shape);
  if (!p.ok) throw new HttpError(400, `These slides cannot be made yet: ${p.error}`);
  run("UPDATE studio_outputs SET status = 'running', title = ?, content = ?, error = NULL, progress = '', updated_at = ? WHERE id = ?", p.value.title, JSON.stringify(edited), Date.now(), id);
  const ac = new AbortController();
  running.set(id, ac);
  void finishMaking(id, kind, p.value, o, ac.signal)
    .catch((err) => {
      // back to review with the person's text, so a failed picture or voice model loses none of it
      if (!ac.signal.aborted) run("UPDATE studio_outputs SET status = 'outline', error = ?, progress = '', updated_at = ? WHERE id = ?", (err as Error).message, Date.now(), id);
    })
    .finally(() => running.delete(id));
}

async function make(id: string, notebookId: string, kind: Kind, o: StudioOptions, provider: ProviderRow, model: string, signal: AbortSignal) {
  const fail = (error: string) => run("UPDATE studio_outputs SET status = 'error', error = ?, updated_at = ? WHERE id = ?", error, Date.now(), id);
  const docs = o.sources?.length ? notebookSources(notebookId).filter((s) => o.sources!.includes(s.id) && s.text !== null) : readable(notebookId);
  if (!docs.length) return fail(o.sources?.length ? 'None of the chosen sources has text to read.' : 'No source is ticked: tick the sources to use, then try again.');
  const info = (await listModels(provider).catch(() => [])).find((i) => i.id === model);
  const unsummarised = docs.some((s) => estTokens(s.text ?? '') > MIN_SOURCE && !freshSummaries(s.id, s.text!.length));
  const budget = studioBudget(kind, provider, info, unsummarised);
  let input = studioInput(docs, budget);
  if (input.used.some((u) => u.part !== 'all')) {
    // too big: passages spread over each source instead of the first pages of the first ones
    const sample = await studioSample(docs, budget, o.topic, !!kind.room);
    if (sample.text) input = sample;
  }
  run('UPDATE studio_outputs SET sources = ? WHERE id = ?', JSON.stringify(input.used), id);
  const shape = kind.shapeFor?.(o) ?? kind.shape;
  const example = kind.exampleFor?.(o) ?? kind.example;
  // The same system message for every kind and the sources first, what to make after them: a provider's prompt cache then
  // reuses the sources for the next item made from them and for each retry, at a fraction of the price of fresh input.
  const base: ChatCompletionMessageParam[] = [
    { role: 'system', content: STUDIO_SYSTEM },
    {
      role: 'user',
      content: `${input.text}\n\n---\n\n${request(kind, o, withPictures(notebookId, o, docs))}\nWrite in ${o.language ?? 'the language of the sources'}. Reply with one JSON object and nothing else, in this shape:\n${example}`,
    },
  ];
  // Low reasoning unless asked for more: left to its default a thinking model spent 120k tokens thinking over one quiz
  // from 12k of sources, and laying out what the sources say needs little of it. llama.cpp models only switch it off.
  const params = { ...apiParams({ ...Params.parse(settingsFor(provider.id, model).params), json_schema: undefined }, provider), ...effortParams(info, o.thinking ?? 'low', provider.kind) };
  let messages = base;
  let tokens = 0;
  let inputTokens = 0;
  let cachedTokens = 0;
  let outputTokens = 0;
  const addUsage = (u?: { prompt_tokens?: number; cached?: number; completion_tokens?: number }) => {
    const inp = u?.prompt_tokens ?? 0;
    const cac = u?.cached ?? 0;
    const out = u?.completion_tokens ?? 0;
    inputTokens += inp;
    cachedTokens += cac;
    outputTokens += out;
    tokens += inp + out;
  };
  const use = { kind: 'studio' as const, notebookId, conversationId: get<{ c: string | null }>('SELECT conversation_id AS c FROM studio_outputs WHERE id = ?', id)?.c, explicit: true, bypassScope: id, studioId: id };
  let error = '';
  let paid = 0;
  let used = 0;
  // A study guide's parts (StudioOptions.extras) its answer left out or got wrong (each is dropped rather than the
  // guide): asked for once more on their own, after the same sources, which a prompt cache reuses. Still wrong: left out.
  const missingExtras = async (value: Record<string, unknown>, answer: string): Promise<Record<string, unknown>> => {
    const missing = (o.extras ?? []).filter((e) => !value[EXTRA_KEY[e]]);
    if (!missing.length) return {};
    run('UPDATE studio_outputs SET progress = ?, updated_at = ? WHERE id = ?', `Adding ${missing.join(', ')}`, Date.now(), id);
    const ask = `${extrasRequest(missing)}\nThey were missing from your answer or not in the shape asked. Reply with one JSON object holding only ${missing.map((e) => `"${EXTRA_KEY[e]}"`).join(', ')}, and nothing else.`;
    try {
      const splitter = new ThinkSplitter();
      let more = '';
      const body = { model, messages: [...base, { role: 'assistant', content: answer }, { role: 'user', content: ask }], stream: true, stream_options: { include_usage: true }, ...params } as ChatCompletionCreateParamsStreaming;
      const r = await streamRound(provider, body, signal, () => {}, (c) => (more += splitter.push(c).content), use);
      more += splitter.flush().content;
      addUsage(r.usage);
      run("UPDATE studio_outputs SET tokens = ?, input_tokens = ?, cached_tokens = ?, output_tokens = ?, progress = '' WHERE id = ?", tokens || null, inputTokens, cachedTokens, outputTokens, id);
      const p = parseShape(more, z.object(Object.fromEntries(missing.map((e) => [EXTRA_KEY[e], (EXTRAS[e].shape as z.ZodType).optional().catch(undefined)]))));
      return p.ok ? (p.value as Record<string, unknown>) : {};
    } catch (err) {
      if (signal.aborted) throw err;
      console.warn(`Studio ${id}: the study guide goes without ${missing.join(', ')} (${friendlyError(err, provider.name)})`);
      return {};
    }
  };
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    used = tries;
    run('UPDATE studio_outputs SET tries = ?, updated_at = ? WHERE id = ?', tries, Date.now(), id);
    const splitter = new ThinkSplitter();
    let text = '';
    try {
      const body = { model, messages, stream: true, stream_options: { include_usage: true }, ...params } as ChatCompletionCreateParamsStreaming;
      const r = await streamRound(provider, body, signal, () => {}, (c) => (text += splitter.push(c).content), use);
      text += splitter.flush().content;
      addUsage(r.usage);
      run('UPDATE studio_outputs SET tokens = ?, input_tokens = ?, cached_tokens = ?, output_tokens = ? WHERE id = ?', tokens || null, inputTokens, cachedTokens, outputTokens, id);
      const cut = cutOff(r);
      if (cut) {
        // half a JSON object is no use: ask again from the start rather than to carry on
        error = cut === 'length' ? 'the answer was cut off at the output limit' : cut === 'dropped' ? `${provider.name} stopped sending the answer midway` : 'the answer was blocked by a content filter';
        messages = base;
        if (++paid >= MAX_PAID) break;
        continue;
      }
      const p = parseShape(text, shape);
      if (p.ok) {
        const raw = kind.extras && o.extras?.length ? { ...p.value, ...(await missingExtras(p.value, text)) } : p.value;
        const value = kind.check ? await kind.check(raw, docs) : raw;
        if (o.review && kind.illustrate) {
          // kept as the model wrote it, the Markdown the person edits and continueStudio reads again
          const written = parseShape(text, DeckText);
          run(
            "UPDATE studio_outputs SET status = 'outline', title = ?, content = ?, error = NULL, progress = '', updated_at = ? WHERE id = ?",
            value.title, JSON.stringify(written.ok ? written.value : { title: value.title, markdown: '' }), Date.now(), id,
          );
          return;
        }
        return await finishMaking(id, kind, value, o, signal);
      }
      error = `the answer could not be used: ${p.error}`;
      const jsonHint = p.error.startsWith('it is not valid JSON')
        ? ' Escape all backslashes inside strings (e.g. \\\\frac, \\\\underline), use \\n for line breaks, and omit trailing commas.'
        : '';
      messages = [...base, { role: 'assistant', content: text.slice(0, 4000) }, { role: 'user', content: `That answer cannot be used: ${p.error}.${jsonHint} Reply again with only the JSON object, in this shape:\n${example}` }];
      if (++paid >= MAX_PAID) break;
    } catch (err) {
      if (signal.aborted) return; // deleted while being made
      error = friendlyError(err, provider.name);
      messages = base;
      if (!transient(err)) break; // a refused key, no credit, a bad request: another try gets the same answer, so it stops here
      if (tries < MAX_TRIES) await new Promise((r) => setTimeout(r, RETRY_MS * tries)); // a busy model (503) may answer a little later
    }
  }
  fail(`Failed after ${used} tries: ${error}.`);
}
