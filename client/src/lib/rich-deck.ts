// Pure helpers to parse, inspect, edit, reorder, duplicate, and remove <section class="slide"> slides inside a
// self-contained .deck.html presentation without disturbing surrounding CSS, scripts, or unrelated markup.

export interface RichSlide {
  index: number;
  start: number;
  end: number;
  outerHtml: string;
  title: string;
  notes: string;
}

export const isRichDeckPath = (p: string) => /\.deck\.html$/i.test(p);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const decodeHtml = (s: string) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, k: string) => {
  const low = k.toLowerCase();
  if (low in ENTITIES) return ENTITIES[low];
  if (low.startsWith('#x')) return String.fromCodePoint(parseInt(low.slice(2), 16));
  if (low.startsWith('#')) return String.fromCodePoint(parseInt(low.slice(1), 10));
  return m;
});

const plainText = (html: string) =>
  decodeHtml(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const readTagEnd = (html: string, start: number) => {
  let quote: string | null = null;
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i + 1;
    }
  }
  return html.length;
};

const isSlideTag = (openTag: string) =>
  /\bclass\s*=\s*(?:"[^"]*\bslide\b[^"]*"|'[^']*\bslide\b[^']*')/i.test(openTag) || /\bdata-slide\b/i.test(openTag);

function extractMeta(outerHtml: string, index: number) {
  const openEnd = readTagEnd(outerHtml, 0);
  const openTag = outerHtml.slice(0, openEnd);
  const attrTitle = /\bdata-title\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(openTag);
  const headMatch = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(outerHtml);
  const rawTitle = attrTitle ? (attrTitle[1] ?? attrTitle[2] ?? '') : headMatch ? plainText(headMatch[1]) : '';
  const title = decodeHtml(rawTitle).replace(/\s+/g, ' ').trim() || `Slide ${index + 1}`;
  const notesMatch = /<aside\b[^>]*\bclass\s*=\s*(?:"[^"]*\bnotes\b[^"]*"|'[^']*\bnotes\b[^']*')[^>]*>([\s\S]*?)<\/aside>/i.exec(outerHtml);
  const notes = notesMatch ? plainText(notesMatch[1]) : '';
  return { title, notes };
}

export function parseRichDeck(html: string): RichSlide[] {
  const slides: RichSlide[] = [];
  let depth = 0;
  let slideStart = -1;

  for (let i = 0; i < html.length; ) {
    if (html[i] !== '<') {
      const next = html.indexOf('<', i);
      i = next < 0 ? html.length : next;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    const rawBlock = /^<(script|style)\b/i.exec(html.slice(i));
    if (rawBlock) {
      const tag = rawBlock[1].toLowerCase();
      const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
      const m = closeRe.exec(html.slice(i + rawBlock[0].length));
      i = m ? i + rawBlock[0].length + m.index + m[0].length : html.length;
      continue;
    }
    if (/^<section(?:\s|>|\/)/i.test(html.slice(i))) {
      const end = readTagEnd(html, i);
      const openTag = html.slice(i, end);
      if (!/\/\s*>$/.test(openTag)) {
        if (depth > 0) {
          depth++;
        } else if (isSlideTag(openTag)) {
          slideStart = i;
          depth = 1;
        }
      }
      i = end;
      continue;
    }
    if (/^<\/section\s*>/i.test(html.slice(i))) {
      const end = html.indexOf('>', i) + 1;
      if (depth > 0) {
        depth--;
        if (depth === 0 && slideStart >= 0) {
          const outerHtml = html.slice(slideStart, end);
          const index = slides.length;
          slides.push({ index, start: slideStart, end, outerHtml, ...extractMeta(outerHtml, index) });
          slideStart = -1;
        }
      }
      i = end > 0 ? end : html.length;
      continue;
    }
    i = readTagEnd(html, i);
  }
  return slides;
}

export function replaceSlideHtml(html: string, index: number, nextOuterHtml: string): string {
  const slides = parseRichDeck(html);
  const target = slides[index];
  if (!target) return html;
  return html.slice(0, target.start) + nextOuterHtml + html.slice(target.end);
}

export function reorderSlides(html: string, from: number, to: number): string {
  const slides = parseRichDeck(html);
  if (from === to || from < 0 || to < 0 || from >= slides.length || to >= slides.length) return html;
  const order = slides.map((s) => s.outerHtml);
  const [picked] = order.splice(from, 1);
  order.splice(to, 0, picked);
  let out = html.slice(0, slides[0].start);
  for (let i = 0; i < slides.length; i++) {
    out += order[i];
    out += i + 1 < slides.length ? html.slice(slides[i].end, slides[i + 1].start) : html.slice(slides[i].end);
  }
  return out;
}

export function duplicateSlide(html: string, index: number): string {
  const slides = parseRichDeck(html);
  const target = slides[index];
  if (!target) return html;
  return html.slice(0, target.end) + '\n' + target.outerHtml + html.slice(target.end);
}

export function deleteSlide(html: string, index: number): string {
  const slides = parseRichDeck(html);
  if (slides.length <= 1) return html;
  const target = slides[index];
  if (!target) return html;
  const after = html.slice(target.end).replace(/^[ \t]*\r?\n/, '');
  return html.slice(0, target.start) + after;
}
