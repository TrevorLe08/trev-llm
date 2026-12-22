import type { ChatCompletionContentPartImage } from 'openai/resources/chat/completions';
import { all } from '../core/db.ts';
import { ensureIndexed } from '../rag/chunks.ts';
import { hybridSearch } from '../rag/embed.ts';
import { pagePng } from '../rag/ocr.ts';
import { pageStarts } from '../routes/uploads.ts';
import type { Source } from './notebooks.ts';

// A PDF's text loses what a table's columns or a chart's bars say. The pages of it that hold a table or a figure, the
// nearest to the questions first, are given to a model that sees as pictures (compare.ts).
const MAX_PAGES = 4; // about 1,000 to 1,500 tokens each
const CAPTION = /^[ \t]*(?:bảng|biểu đồ|hình|table|tab\.|figure|fig\.|chart)[ \t]*(?:\d|[IVX]+\b)/im;
const NUMBER = /(?<![\p{L}\d])[-+]?\d[\d.,]*%?(?![\p{L}\d])/gu;
// A caption, or three lines of three numbers or more: a table without one.
export const holdsFigure = (page: string) => CAPTION.test(page.normalize('NFC')) || page.split('\n').filter((l) => (l.match(NUMBER)?.length ?? 0) >= 3).length >= 3;

export async function figurePages(doc: Pick<Source, 'id' | 'mime' | 'text'>, questions: string[]): Promise<number[]> {
  const starts = doc.mime === 'application/pdf' && doc.text ? await pageStarts(doc.id) : null;
  if (!starts) return [];
  const drawn = new Set(all<{ page: number }>('SELECT DISTINCT page FROM source_images WHERE attachment_id = ? AND page IS NOT NULL', doc.id).map((r) => r.page));
  const held = starts.flatMap((s, i) => (drawn.has(i + 1) || holdsFigure(doc.text!.slice(s, starts[i + 1])) ? [i + 1] : []));
  if (held.length <= MAX_PAGES) return held;
  await ensureIndexed([doc.id]);
  const best = new Map<number, number>(); // page -> its best place in the search of any question
  for (const q of questions) (await hybridSearch(q, [doc.id], 20)).forEach((p, i) => p.page && best.set(p.page, Math.min(i, best.get(p.page) ?? Infinity)));
  const rank = (p: number) => best.get(p) ?? 1000 + p;
  return held.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_PAGES).sort((a, b) => a - b);
}

export const pagePictures = (id: string, pages: number[]): Promise<ChatCompletionContentPartImage[]> =>
  Promise.all(pages.map(async (n) => ({ type: 'image_url' as const, image_url: { url: `data:image/png;base64,${Buffer.from(await pagePng(id, n, { dpi: 130, width: 1200 })).toString('base64')}` } })));
