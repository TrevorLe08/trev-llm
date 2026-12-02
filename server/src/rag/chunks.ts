import { all, get, run, tx } from '../core/db.ts';
import { pageAt } from '../core/documents.ts';
import { pageStarts } from '../routes/uploads.ts';

// Ranked search over the text of uploads: each file is cut once into passages of a few hundred tokens, kept in the
// rag_fts table, and a query finds the passages that match it best (BM25, accents and case ignored).
const TARGET = 1600; // characters per passage, about 400 to 500 tokens
const OVERLAP = 240; // the last lines of a passage start the next one too, so an idea cut in two is still found whole

export interface Chunk {
  text: string;
  start: number; // where it begins in the file's text
  page: number | null; // PDFs only
  heading: string; // the section it is in, when one was found
}
type Line = { text: string; start: number; page: number | null };

// "3.4. Lắp đặt ổ cứng", "Chương 2", "# Setup": a short line that names a section.
const isHeading = (l: string) =>
  l.length <= 100 && !/[.,;]$/.test(l) && /^(#{1,6}\s|(chương|chapter|phần|part|bài|mục|section)\s+[\dIVXLC]+\b|\d+(\.\d+)*\.?\s+\p{L})/iu.test(l);
// A printed page number: "12", "- 12 -", "Trang 12", "12/67".
const isPageNumber = (l: string) => /^[-–\s]*(page|trang)?\s*\d{1,4}(\s*\/\s*\d{1,4})?[-–\s]*$/i.test(l);

// A line longer than a passage (a whole paragraph on one line) is cut at sentence ends, else at spaces.
function cut(s: string) {
  const out: string[] = [];
  while (s.length > TARGET) {
    let i = Math.max(s.lastIndexOf('. ', TARGET), s.lastIndexOf('? ', TARGET), s.lastIndexOf('! ', TARGET));
    if (i < TARGET / 2) i = s.lastIndexOf(' ', TARGET);
    if (i < TARGET / 2) i = TARGET - 1;
    out.push(s.slice(0, i + 1));
    s = s.slice(i + 1);
  }
  return [...out, s];
}

// Cuts a file's text into passages. `starts` (a PDF's page starts) gives each passage its page and lets lines printed
// at the top or bottom of most pages (running headers, footers, page numbers) be left out.
export function chunkText(text: string, starts: number[] | null): Chunk[] {
  const lines: Line[] = [];
  for (let at = 0; at <= text.length; ) {
    const nl = text.indexOf('\n', at);
    const end = nl < 0 ? text.length : nl;
    let from = at;
    for (const piece of cut(text.slice(at, end))) {
      // Links (their slugs read like Vietnamese words, "cac-thanh-phan-co-ban") and dot leaders (a table of contents,
      // blank lines of a form) would match far more queries than they answer.
      const clean = piece.replace(/https?:\/\/\S+\s*/g, '').trim();
      if (clean && !/[.…_]{6,}|(\. ){5,}/.test(clean) && /[\p{L}\p{N}]{2,}/u.test(clean)) lines.push({ text: clean, start: from, page: starts ? pageAt(starts, from) : null });
      from += piece.length;
    }
    at = end + 1;
  }

  const drop = new Set<Line>();
  if (starts && starts.length >= 4) {
    const key = (l: Line) => l.text.replace(/\d+/g, '#').toLowerCase();
    const edges = new Map<number, Line[]>(); // page -> its first two and last two lines
    for (const l of lines) {
      const ls = edges.get(l.page!);
      if (ls) ls.push(l);
      else edges.set(l.page!, [l]); // push, not a copy per line: a page of thousands of lines stays linear
    }
    for (const [p, ls] of edges) edges.set(p, ls.length > 4 ? [...ls.slice(0, 2), ...ls.slice(-2)] : ls);
    const seen = new Map<string, number>(); // on how many pages a line's shape is at an edge
    for (const ls of edges.values()) for (const k of new Set(ls.map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
    // headers and footers are short; a long line repeated in shape is content (a slide template, a form)
    for (const ls of edges.values())
      for (const l of ls) if (isPageNumber(l.text) || (l.text.length <= 80 && (seen.get(key(l)) ?? 0) >= Math.max(3, starts.length / 2))) drop.add(l);
  }

  const chunks: Chunk[] = [];
  let cur: Line[] = [];
  let fresh = 0; // lines of `cur` not repeated from the previous passage
  let size = 0;
  let head = ''; // the heading in force
  let curHead = '';
  const flush = (carry: boolean) => {
    if (fresh) chunks.push({ text: cur.map((l) => l.text).join('\n'), start: cur[0].start, page: cur[cur.length - fresh].page, heading: curHead });
    const keep: Line[] = [];
    if (carry) for (let n = 0, i = cur.length - 1; i > 0 && n + cur[i].text.length <= OVERLAP; i--) (n += cur[i].text.length), keep.unshift(cur[i]);
    cur = keep;
    size = keep.reduce((n, l) => n + l.text.length + 1, 0);
    fresh = 0;
  };
  for (const l of lines) {
    if (drop.has(l)) continue;
    if (isHeading(l.text)) {
      if (size >= TARGET / 3) flush(false); // a new section starts a new passage
      head = l.text;
    }
    if (fresh && size + l.text.length > TARGET) flush(true);
    if (!fresh) curHead = head;
    cur.push(l);
    fresh++;
    size += l.text.length + 1;
  }
  flush(false);
  return chunks;
}

// Forgets an upload's passages after its text changed (a note being edited): the next search cuts it again.
export function dropIndex(id: string) {
  tx(() => {
    run('DELETE FROM rag_fts WHERE attachment_id = ?', id);
    run('DELETE FROM rag_indexed WHERE attachment_id = ?', id);
    run('DELETE FROM rag_vec WHERE attachment_id = ?', id);
  });
}

// Cuts the uploads not yet in the index into passages (a PDF gets its page starts first, which may rewrite its text).
export async function ensureIndexed(ids: string[]) {
  for (const id of ids) {
    if (get('SELECT 1 FROM rag_indexed WHERE attachment_id = ?', id)) continue;
    const starts = await pageStarts(id);
    const text = get<{ text: string | null }>('SELECT text FROM attachments WHERE id = ?', id)?.text;
    if (!text || get('SELECT 1 FROM rag_indexed WHERE attachment_id = ?', id)) continue; // gone, an image, or indexed meanwhile
    const chunks = chunkText(text, starts);
    tx(() => {
      for (const c of chunks) run('INSERT INTO rag_fts (text, heading, attachment_id, start, page) VALUES (?, ?, ?, ?, ?)', c.text, c.heading, id, c.start, c.page);
      run('INSERT INTO rag_indexed VALUES (?)', id);
    });
  }
}

export interface Passage extends Chunk {
  id: number;
  attachment_id: string;
  score: number;
}

// Model-facing, for a search tool's result: "[1] notes.pdf, page 12 · 3.4. Setup (project_read offset 840)" and the
// passage. `reader` is the tool that opens a file at that offset; `first` is the first number.
export const listPassages = (hits: Passage[], nameOf: Map<string, string>, reader: string, first = 1) =>
  hits.map(
    (c, i) =>
      `[${first + i}] ${nameOf.get(c.attachment_id)}${c.page ? `, page ${c.page}` : ''}${c.heading ? ` · ${c.heading}` : ''} (${reader} offset ${c.start})\n${c.text.length > 800 ? `${c.text.slice(0, 800)}…` : c.text}`,
  );

// All the passages of one (indexed) upload, in reading order.
export const sourceChunks = (id: string) =>
  all<Passage>('SELECT rowid AS id, attachment_id, start, page, heading, text, 0 AS score FROM rag_fts WHERE attachment_id = ?', id).sort((a, b) => a.start - b.start);

// Question words, matched as typed (with accents: "dấu" and "đâu" differ, a word typed without accents is kept).
// Rare in documents, they would outrank the words the question is about ("mainboard là gì" finding a page full of "là gì").
const MAX_QUERY_WORDS = 40;
const ASKING = /(?<!\p{L})(như thế nào|thế nào|ra sao|tại sao|vì sao|bao nhiêu)(?!\p{L})/gu;
const FILLER = new Set(
  ('là gì nào những các của được và hoặc hay cho với về một này đó thì mà hãy giúp tôi mình bạn em ơi nhé ạ cái ' +
    'what is are was were the a an how why of to in on for does do did which who when where about and or me i you please tell explain can could it this that with be')
    .split(' '),
);

// The passages of these uploads that match `query` best. Any of its words may match; rarer words and more of them
// rank higher, a word in the section heading counts too, and so do two query words side by side (a Vietnamese word is
// often two syllables: "ổ cứng", "bộ nhớ"). score: higher is better.
export function searchChunks(query: string, ids: string[], limit: number): Passage[] {
  const typed = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const kept = query.toLowerCase().replace(ASKING, ' ').match(/[\p{L}\p{N}]+/gu)?.filter((w) => !FILLER.has(w)) ?? [];
  // a question made only of such words still searches for them; a pasted page is cut to its first words, so one
  // question never becomes thousands of OR terms for SQLite to rank
  const words = [...new Set(kept.length ? kept : typed)].slice(0, MAX_QUERY_WORDS);
  if (!words.length || !ids.length) return [];
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`);
  return all<Passage>(
    `SELECT rowid AS id, attachment_id, start, page, heading, text, -bm25(rag_fts) AS score FROM rag_fts
     WHERE rag_fts MATCH ? AND attachment_id IN (${ids.map(() => '?').join(', ')}) ORDER BY bm25(rag_fts) LIMIT ?`,
    [...new Set([...words, ...pairs])].map((w) => `"${w}"`).join(' OR '),
    ...ids,
    limit,
  );
}
