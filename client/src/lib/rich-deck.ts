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

export interface RectBox {
  left: number;
  top: number;
  w: number;
  h: number;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
}

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

function findAxisSnap(
  anchors: number[],
  refs: { pos: number; from: number; to: number }[],
  selfFrom: number,
  selfTo: number,
  tol: number,
): { delta: number; guides: { pos: number; from: number; to: number }[] } {
  let bestDelta = 0;
  let bestDist = tol + 0.001;
  for (const a of anchors) {
    for (const r of refs) {
      const d = r.pos - a;
      const abs = Math.abs(d);
      if (abs < bestDist) {
        bestDist = abs;
        bestDelta = d;
      }
    }
  }
  if (bestDist > tol) return { delta: 0, guides: [] };
  const byPos = new Map<number, { from: number; to: number }>();
  for (const a of anchors) {
    const shifted = a + bestDelta;
    for (const r of refs) {
      if (Math.abs(r.pos - shifted) <= 0.5) {
        const cur = byPos.get(r.pos);
        const f = Math.min(r.from, selfFrom);
        const t = Math.max(r.to, selfTo);
        byPos.set(r.pos, cur ? { from: Math.min(cur.from, f), to: Math.max(cur.to, t) } : { from: f, to: t });
      }
    }
  }
  return { delta: bestDelta, guides: [...byPos.entries()].map(([pos, span]) => ({ pos, ...span })) };
}

export function computeMoveSnap(
  moving: RectBox,
  targets: RectBox[],
  slideW = 1280,
  slideH = 720,
  tol = 6,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const xRefs = [
    { pos: 0, from: 0, to: slideH },
    { pos: slideW / 2, from: 0, to: slideH },
    { pos: slideW, from: 0, to: slideH },
    ...targets.flatMap((t) => [
      { pos: t.left, from: t.top, to: t.top + t.h },
      { pos: t.left + t.w / 2, from: t.top, to: t.top + t.h },
      { pos: t.left + t.w, from: t.top, to: t.top + t.h },
    ]),
  ];
  const yRefs = [
    { pos: 0, from: 0, to: slideW },
    { pos: slideH / 2, from: 0, to: slideW },
    { pos: slideH, from: 0, to: slideW },
    ...targets.flatMap((t) => [
      { pos: t.top, from: t.left, to: t.left + t.w },
      { pos: t.top + t.h / 2, from: t.left, to: t.left + t.w },
      { pos: t.top + t.h, from: t.left, to: t.left + t.w },
    ]),
  ];
  const sx = findAxisSnap([moving.left, moving.left + moving.w / 2, moving.left + moving.w], xRefs, moving.top, moving.top + moving.h, tol);
  const sy = findAxisSnap([moving.top, moving.top + moving.h / 2, moving.top + moving.h], yRefs, moving.left, moving.left + moving.w, tol);
  const guides: SnapGuide[] = [
    ...sx.guides.map((g): SnapGuide => ({ axis: 'x', pos: g.pos, from: Math.min(g.from, moving.top + sy.delta), to: Math.max(g.to, moving.top + sy.delta + moving.h) })),
    ...sy.guides.map((g): SnapGuide => ({ axis: 'y', pos: g.pos, from: Math.min(g.from, moving.left + sx.delta), to: Math.max(g.to, moving.left + sx.delta + moving.w) })),
  ];
  return { dx: sx.delta, dy: sy.delta, guides };
}

export function computeResize(
  start: RectBox,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  opts: { lockAspect?: boolean; minSize?: number; targets?: RectBox[]; slideW?: number; slideH?: number; tol?: number; snap?: boolean } = {},
): { box: RectBox; guides: SnapGuide[] } {
  const minSize = opts.minSize ?? 24;
  const slideW = opts.slideW ?? 1280;
  const slideH = opts.slideH ?? 720;
  const tol = opts.tol ?? 6;
  const targets = opts.targets ?? [];
  const hasE = handle.includes('e');
  const hasW = handle.includes('w');
  const hasS = handle.includes('s');
  const hasN = handle.includes('n');

  let left = start.left;
  let top = start.top;
  let right = start.left + start.w;
  let bottom = start.top + start.h;

  if (hasE) right = Math.max(left + minSize, right + dx);
  if (hasW) left = Math.min(right - minSize, left + dx);
  if (hasS) bottom = Math.max(top + minSize, bottom + dy);
  if (hasN) top = Math.min(bottom - minSize, top + dy);

  const guides: SnapGuide[] = [];
  if (opts.snap && !opts.lockAspect) {
    const xRefs = [
      { pos: 0, from: 0, to: slideH },
      { pos: slideW / 2, from: 0, to: slideH },
      { pos: slideW, from: 0, to: slideH },
      ...targets.flatMap((t) => [
        { pos: t.left, from: t.top, to: t.top + t.h },
        { pos: t.left + t.w / 2, from: t.top, to: t.top + t.h },
        { pos: t.left + t.w, from: t.top, to: t.top + t.h },
      ]),
    ];
    const yRefs = [
      { pos: 0, from: 0, to: slideW },
      { pos: slideH / 2, from: 0, to: slideW },
      { pos: slideH, from: 0, to: slideW },
      ...targets.flatMap((t) => [
        { pos: t.top, from: t.left, to: t.left + t.w },
        { pos: t.top + t.h / 2, from: t.left, to: t.left + t.w },
        { pos: t.top + t.h, from: t.left, to: t.left + t.w },
      ]),
    ];
    if (hasE || hasW) {
      const edge = hasE ? right : left;
      const s = findAxisSnap([edge], xRefs, top, bottom, tol);
      if (s.guides.length) {
        if (hasE && right + s.delta >= left + minSize) right += s.delta;
        else if (hasW && left + s.delta <= right - minSize) left += s.delta;
        for (const g of s.guides) guides.push({ axis: 'x', pos: g.pos, from: Math.min(g.from, top), to: Math.max(g.to, bottom) });
      }
    }
    if (hasN || hasS) {
      const edge = hasS ? bottom : top;
      const s = findAxisSnap([edge], yRefs, left, right, tol);
      if (s.guides.length) {
        if (hasS && bottom + s.delta >= top + minSize) bottom += s.delta;
        else if (hasN && top + s.delta <= bottom - minSize) top += s.delta;
        for (const g of s.guides) guides.push({ axis: 'y', pos: g.pos, from: Math.min(g.from, left), to: Math.max(g.to, right) });
      }
    }
  }

  if (opts.lockAspect && (hasE || hasW) && (hasN || hasS) && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    let w = right - left;
    let h = bottom - top;
    if (w / h > ratio) h = Math.max(minSize, w / ratio);
    else w = Math.max(minSize, h * ratio);
    w = Math.max(minSize, w);
    h = Math.max(minSize, w / ratio);
    if (h < minSize) {
      h = minSize;
      w = h * ratio;
    }
    if (hasW) left = right - w;
    else right = left + w;
    if (hasN) top = bottom - h;
    else bottom = top + h;
  }

  return {
    box: {
      left: Math.round(left),
      top: Math.round(top),
      w: Math.round(right - left),
      h: Math.round(bottom - top),
    },
    guides,
  };
}
