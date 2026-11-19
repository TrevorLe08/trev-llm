import { createRequire } from 'node:module';
import { createCanvas, Path2D, type SKRSContext2D } from '@napi-rs/canvas';
import pptxgen from 'pptxgenjs';
import { mathAsText } from './latex-text.ts';

// pptxgenjs's types describe the CommonJS build (the class under .default); Node loads its ES build, where the import is the class.
const PptxGenJS = pptxgen as unknown as typeof pptxgen.default;

// A slide deck as a .pptx and as preview images. One layout decides where every shape goes and how big the text is
// (measured with the same font the .pptx names); the preview images draw exactly that, line breaks included, and the
// .pptx has the same shapes and sizes and lets PowerPoint break the lines. Lengths are inches in the layout, points for text.
// The looks an HTML deck can have (client HtmlSlide.tsx draws them; the .pptx keeps its theme whatever the look).
export const LOOKS = ['classic', 'whiteboard', 'neon', 'editorial', 'pop', 'chalkboard', 'blueprint', 'notebook', 'minimal', 'glass'] as const;
export type Look = (typeof LOOKS)[number];

export interface Deck {
  title: string;
  subtitle?: string;
  theme?: string; // one of THEMES; none: picked from the title, so decks differ
  icons?: string[]; // lucide icon names on its subject (Icons: line), drawn faintly around the HTML slides
  style?: Look; // how the HTML slides look (Style: line, or picked in Studio); none: classic
  slides: DeckSlide[];
}
export interface DeckSlide {
  title: string;
  bullets: string[]; // its text as lines: what a list slide shows
  notes: string;
  icon?: string; // one of ICON_NAMES
  body?: Body; // a layout of its own (found in the Markdown, office.ts); none: a list or cards, or a section divider when it has no bullets
  image?: string; // what an illustration should show (Image: line), drawn when an Image model is picked (studio.ts illustrate)
  picture?: string; // its file extension once drawn: data/studio-pictures/<output id>/<slide index>.<ext>
  callouts?: { k: 'tip' | 'warning' | 'think'; text: string }[]; // boxes at its foot (Tip: Warning: Think: lines)
}
export type Body =
  | { k: 'steps'; items: string[] }
  | { k: 'quote'; text: string; by: string }
  | { k: 'stats'; items: { value: string; label: string }[] }
  | { k: 'columns'; cols: { heading: string; items: string[] }[] }
  | { k: 'table'; rows: string[][] }
  | { k: 'code'; text: string }; // one code block: shown as it is written

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Text {
  box: Box;
  size: number; // pt
  bold: boolean;
  lines: string[][]; // paragraphs, each as its lines
  color: string;
  align: 'left' | 'center' | 'right';
  bullet?: boolean;
}
type El =
  | { k: 'rect'; box: Box; fill: string }
  | { k: 'ellipse'; box: Box; fill: string }
  | { k: 'text'; t: Text }
  | { k: 'icon'; box: Box; name: string; color: string }
  | { k: 'table'; box: Box; cells: Text[][]; colW: number[]; rowH: number[]; head: string; band: string; plain: string; line: string };
export interface SlideLayout {
  bg: string;
  els: El[];
  notes: string;
}

export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;
export const PREVIEW = { w: 1280, h: 720 };
const FONT = 'Arial'; // has the Vietnamese letters; one font for the whole deck
// Sizes keep to the usual rules for slides: titles at least 28pt, text about 24pt (lists at least 20pt); text that
// would need less is cut, so long content belongs on more slides (markdownDeck splits long lists).
const LINE = 1.2; // line height, times the font size
const GAP = 0.45; // space between bullets, times the font size
const INDENT = 22; // pt from a bullet to its text
const SAFE = 0.96; // lines are wrapped a little short of the box: another renderer may measure a little wider
const BODY = { x: 0.8, y: 2.05, w: 11.73, h: 4.65 };

// soft: cards; faint: decoration on the deep and accent colours; onAccent: text on the accent colour
interface Theme {
  bg: string;
  ink: string;
  body: string;
  accent: string;
  deep: string;
  soft: string;
  faint: string;
  onAccent: string;
}
export const THEMES: Record<string, Theme> = {
  ocean: { bg: 'FFFFFF', ink: '0F172A', body: '334155', accent: '2563EB', deep: '1E3A8A', soft: 'EFF6FF', faint: '93C5FD', onAccent: 'FFFFFF' },
  forest: { bg: 'FFFFFF', ink: '052E16', body: '374151', accent: '047857', deep: '064E3B', soft: 'ECFDF5', faint: '6EE7B7', onAccent: 'FFFFFF' },
  sunset: { bg: 'FFFBF5', ink: '1C1917', body: '44403C', accent: 'C2410C', deep: '7C2D12', soft: 'FFEDD5', faint: 'FDBA74', onAccent: 'FFFFFF' },
  midnight: { bg: '0F172A', ink: 'F8FAFC', body: 'CBD5E1', accent: '38BDF8', deep: '020617', soft: '1E293B', faint: '7DD3FC', onAccent: '0F172A' },
  grape: { bg: 'FAF5FF', ink: '2E1065', body: '4B5563', accent: '7C3AED', deep: '4C1D95', soft: 'F3E8FF', faint: 'C4B5FD', onAccent: 'FFFFFF' },
  coral: { bg: 'FFF7F5', ink: '1F2937', body: '4B5563', accent: 'BE123C', deep: '881337', soft: 'FFE4E6', faint: 'FDA4AF', onAccent: 'FFFFFF' },
  paper: { bg: 'FAFAF9', ink: '1C1917', body: '44403C', accent: '1C1917', deep: '0C0A09', soft: 'F0EFEC', faint: 'A8A29E', onAccent: 'FAFAF9' },
  aurora: { bg: '042F2E', ink: 'F0FDFA', body: '99F6E4', accent: '2DD4BF', deep: '022C22', soft: '134E4A', faint: '5EEAD4', onAccent: '042F2E' },
}; // client/src/components/notebooks/HtmlSlide.tsx has the same list, in the same order

// A deck keeps its maths as LaTeX ($…$) for the app's HTML slides, which draw it with KaTeX; the images and the .pptx
// cannot, so there it becomes text (latex-text.ts).
const deckAsText = (deck: Deck): Deck => JSON.parse(JSON.stringify(deck), (_k, v: unknown) => (typeof v === 'string' ? mathAsText(v).replace(/==([^=\n]+)==/g, '$1') : v)); // ==x== marks a highlighted word in the HTML slides

// lucide icons (ISC), drawn as strokes on a 24 x 24 grid; client/scripts/slide-icons.mjs makes the file
const ICONS = createRequire(import.meta.url)('./slide-icons.json') as Record<string, [string, Record<string, string>][]>;
export const ICON_NAMES = Object.keys(ICONS);

const ctx = createCanvas(1, 1).getContext('2d');
const measure = (s: string, size: number, bold: boolean) => ((ctx.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`), ctx.measureText(s).width);

// The words of `text` in lines no wider than `width` pt at this size (a word wider than that is broken).
function wrap(text: string, size: number, bold: boolean, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, size, bold) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const ch of word) {
      if (line && measure(line + ch, size, bold) > width) lines.push(line), (line = '');
      line += ch;
    }
  }
  return line || !lines.length ? [...lines, line] : lines;
}

const height = (lines: string[][], size: number) => lines.reduce((n, l) => n + l.length * size * LINE, 0) + Math.max(0, lines.length - 1) * size * GAP;

// The biggest size from `from` down to `min` at which the paragraphs fit the box; at the smallest, lines that still do
// not fit are cut and the last one ends with "…". `middle`: the box shrinks to the text, centred where it was.
function text(paragraphs: string[], box: Box, from: number, min: number, o: { color: string; bold?: boolean; align?: Text['align']; bullet?: boolean; middle?: boolean }): Text {
  const bold = !!o.bold;
  const indent = o.bullet ? INDENT : 0;
  const step = from > 30 ? 2 : 1;
  let size = from;
  let lines: string[][];
  for (;;) {
    lines = paragraphs.map((p) => wrap(p, size, bold, box.w * 72 * SAFE - indent));
    if (height(lines, size) <= box.h * 72 || size - step < min) break;
    size -= step;
  }
  let cut = false;
  while (height(lines, size) > box.h * 72 && lines.some((l) => l.length)) {
    const last = lines.findLast((l) => l.length)!;
    last.pop();
    if (!last.length) lines = lines.filter((l) => l !== last);
    cut = true;
  }
  const end = lines.at(-1);
  if (cut && end?.length) end[end.length - 1] = end.at(-1)!.replace(/\s*\S?$/, '') + '…';
  const h = height(lines, size) / 72;
  const at = o.middle ? { ...box, y: box.y + (box.h - h) / 2, h } : box;
  return { box: at, size, bold, lines, color: o.color, align: o.align ?? 'left', bullet: o.bullet };
}
const T = (t: Text): El => ({ k: 'text', t });
const rect = (box: Box, fill: string, k: 'rect' | 'ellipse' = 'rect'): El => ({ k, box, fill });

// The title of a content slide with a short accent rule under it, an icon at the right, and the slide's number.
function frame(th: Theme, s: DeckSlide, n: number, deck: string): El[] {
  const w = s.icon ? 10.25 : BODY.w;
  const title = text([s.title], { x: 0.8, y: 0.45, w, h: 1.2 }, 40, 28, { color: th.ink, bold: true, middle: true });
  return [
    T(title),
    rect({ x: 0.8, y: title.box.y + title.box.h + 0.14, w: 0.9, h: 0.07 }, th.accent),
    ...(s.icon ? [rect({ x: 11.55, y: 0.5, w: 1, h: 1 }, th.soft, 'ellipse'), { k: 'icon' as const, box: { x: 11.77, y: 0.72, w: 0.56, h: 0.56 }, name: s.icon, color: th.accent }] : []),
    T(text([deck], { x: 0.8, y: 6.95, w: 9, h: 0.3 }, 11, 11, { color: th.body })),
    T(text([String(n)], { x: 11.73, y: 6.95, w: 0.8, h: 0.3 }, 11, 11, { color: th.body, align: 'right' })),
  ];
}

// Side by side in the body: n boxes with `gap` inches between them.
const across = (n: number, gap: number, y = BODY.y, h = BODY.h) => Array.from({ length: n }, (_, i) => ({ x: BODY.x + i * ((BODY.w + gap) / n), y, w: (BODY.w - gap * (n - 1)) / n, h }));

function cards(th: Theme, items: string[]): El[] {
  const grid = items.length === 4 ? [...across(2, 0.3, BODY.y, 2.2), ...across(2, 0.3, BODY.y + 2.45, 2.2)] : across(items.length, 0.3, BODY.y + 0.35, 3.4);
  return items.flatMap((it, i) => {
    const b = grid[i];
    return [
      rect(b, th.soft),
      rect({ ...b, h: 0.07 }, th.accent),
      T(text([String(i + 1).padStart(2, '0')], { x: b.x + 0.3, y: b.y + 0.3, w: 1, h: 0.45 }, 20, 20, { color: th.accent, bold: true })),
      T(text([it], { x: b.x + 0.3, y: b.y + 0.85, w: b.w - 0.6, h: b.h - 1.1 }, 26, 18, { color: th.ink })),
    ];
  });
}

function steps(th: Theme, items: string[]): El[] {
  const cols = across(items.length, 0.25);
  const mid = (b: Box) => b.x + b.w / 2;
  return [
    rect({ x: mid(cols[0]), y: 3.35 - 0.025, w: mid(cols.at(-1)!) - mid(cols[0]), h: 0.05 }, th.faint),
    ...items.flatMap((it, i) => {
      const c = { x: mid(cols[i]) - 0.5, y: 2.85, w: 1, h: 1 };
      return [
        rect(c, th.accent, 'ellipse'),
        T(text([String(i + 1)], c, 28, 28, { color: th.onAccent, bold: true, align: 'center', middle: true })),
        T(text([it], { x: cols[i].x, y: 4.15, w: cols[i].w, h: 2.5 }, 22, 16, { color: th.ink, align: 'center' })),
      ];
    }),
  ];
}

function quote(th: Theme, q: { text: string; by: string }): El[] {
  return [
    rect(BODY, th.soft),
    rect({ ...BODY, w: 0.1 }, th.accent),
    T(text(['“'], { x: 1.2, y: 2.05, w: 1.5, h: 1.5 }, 110, 110, { color: th.accent, bold: true })),
    T(text([q.text], { x: 1.9, y: 2.75, w: 10, h: q.by ? 2.8 : 3.6 }, 32, 20, { color: th.ink, middle: true })),
    ...(q.by ? [T(text([`— ${q.by}`], { x: 1.9, y: 5.85, w: 10, h: 0.5 }, 18, 14, { color: th.body }))] : []),
  ];
}

function stats(th: Theme, items: { value: string; label: string }[]): El[] {
  return across(items.length, 0.35, 2.35, 3.9).flatMap((b, i) => [
    rect(b, th.soft),
    rect({ ...b, y: b.y + b.h - 0.07, h: 0.07 }, th.accent),
    T(text([items[i].value], { x: b.x + 0.2, y: b.y + 0.35, w: b.w - 0.4, h: 1.6 }, 60, 28, { color: th.accent, bold: true, align: 'center', middle: true })),
    T(text([items[i].label], { x: b.x + 0.3, y: b.y + 2.1, w: b.w - 0.6, h: 1.5 }, 20, 14, { color: th.body, align: 'center' })),
  ]);
}

function columns(th: Theme, cols: { heading: string; items: string[] }[]): El[] {
  return across(cols.length, 0.4).flatMap((b, i) => [
    rect(b, th.soft),
    rect({ ...b, h: 0.8 }, th.accent),
    T(text([cols[i].heading], { x: b.x + 0.3, y: b.y, w: b.w - 0.6, h: 0.8 }, 24, 18, { color: th.onAccent, bold: true, middle: true })),
    T(text(cols[i].items, { x: b.x + 0.3, y: b.y + 1.05, w: b.w - 0.6, h: b.h - 1.3 }, 24, 18, { color: th.ink, bullet: true })),
  ]);
}

// Columns as wide as their text asks (within limits); the biggest size from 22 to 14 at which the rows fit.
function table(th: Theme, rows: string[][]): El[] {
  const n = Math.max(...rows.map((r) => r.length));
  const lens = Array.from({ length: n }, (_, c) => Math.min(40, Math.max(6, ...rows.map((r) => (r[c] ?? '').length))));
  const colW = lens.map((l) => (BODY.w * l) / lens.reduce((a, b) => a + b, 0));
  const PAD = 0.08;
  const lay = (size: number) => {
    let y = BODY.y;
    const cells = rows.map((r, i) =>
      colW.map((w, c) => {
        const lines = wrap(r[c] ?? '', size, i === 0, (w - 2 * PAD) * 72 * SAFE);
        return { box: { x: BODY.x + colW.slice(0, c).reduce((a, b) => a + b, 0) + PAD, y: 0, w: w - 2 * PAD, h: (lines.length * size * LINE) / 72 }, size, bold: i === 0, lines: [lines], color: i ? th.ink : th.onAccent, align: 'left' as const };
      }),
    );
    const rowH = cells.map((r) => Math.max(...r.map((t) => t.box.h)) + 2 * PAD);
    for (const [i, r] of cells.entries()) {
      for (const t of r) t.box.y = y + PAD;
      y += rowH[i];
    }
    return { cells, rowH, h: y - BODY.y };
  };
  let size = 22;
  let t = lay(size);
  while (t.h > BODY.h && size > 14) t = lay(--size);
  // shortcut: rows that still do not fit at 14pt are left out; split a long table over slides if that happens much
  while (t.h > BODY.h && t.cells.length > 2) t.cells.pop(), (t.h -= t.rowH.pop()!);
  return [{ k: 'table', box: { ...BODY, h: t.h }, cells: t.cells, colW, rowH: t.rowH, head: th.accent, band: th.soft, plain: th.bg, line: th.faint }];
}

const pick = (title: string) => {
  const names = Object.keys(THEMES);
  return THEMES[names[[...title].reduce((n, ch) => n + ch.charCodeAt(0), 0) % names.length]];
};

// The cover, then one slide for each of the deck's: its own layout, or cards for 2 to 4 short bullets, a list for more,
// a section divider for none.
export function layoutDeck(deck: Deck): SlideLayout[] {
  deck = deckAsText(deck);
  const th = THEMES[deck.theme ?? ''] ?? pick(deck.title);
  let section = 0;
  const cover: SlideLayout = {
    bg: th.deep,
    notes: '',
    els: [
      rect({ x: 8.9, y: -1.7, w: 6.4, h: 6.4 }, th.accent, 'ellipse'),
      rect({ x: 10.9, y: 4.7, w: 3.4, h: 3.4 }, th.faint, 'ellipse'),
      rect({ x: 0.8, y: 1.75, w: 1, h: 0.08 }, th.accent),
      T(text([deck.title], { x: 0.8, y: 2.05, w: 7.7, h: 2.6 }, 48, 32, { color: 'FFFFFF', bold: true, middle: true })),
      ...(deck.subtitle ? [T(text([deck.subtitle], { x: 0.8, y: 4.85, w: 7.7, h: 1.1 }, 22, 16, { color: th.faint }))] : []),
    ],
  };
  return [
    cover,
    ...deck.slides.map((s, i): SlideLayout => {
      const b = s.body;
      if (!b && !s.bullets.length) {
        section++;
        return {
          bg: th.accent,
          notes: s.notes,
          els: [
            T(text([String(section).padStart(2, '0')], { x: 0.8, y: 1.2, w: 4, h: 1.8 }, 96, 96, { color: th.onAccent, bold: true })),
            rect({ x: 0.8, y: 3.15, w: 1.2, h: 0.08 }, th.onAccent),
            T(text([s.title], { x: 0.8, y: 3.5, w: 11.7, h: 2.4 }, 44, 32, { color: th.onAccent, bold: true })),
          ],
        };
      }
      const short = s.bullets.length >= 2 && s.bullets.length <= 4 && s.bullets.every((x) => x.length <= 110);
      const content =
        b?.k === 'steps' ? steps(th, b.items)
        : b?.k === 'quote' ? quote(th, b)
        : b?.k === 'stats' ? stats(th, b.items)
        : b?.k === 'columns' ? columns(th, b.cols)
        : b?.k === 'table' ? table(th, b.rows)
        : b?.k === 'code' ? [T(text(b.text.split('\n'), BODY, 18, 12, { color: th.ink }))]
        : short ? cards(th, s.bullets)
        : [T(text(s.bullets, BODY, 26, 20, { color: th.body, bullet: true }))];
      // shortcut: the callout boxes go in the .pptx's notes, not on its slide; draw them if people miss them in PowerPoint
      const notes = [s.notes, ...(s.callouts ?? []).map((c) => `${c.k[0].toUpperCase()}${c.k.slice(1)}: ${c.text}`)].filter(Boolean).join('\n');
      return { bg: th.bg, notes, els: [...frame(th, s, i + 2, deck.title), ...content] };
    }),
  ];
}

// ---------- drawing ----------

const hex = (c: string) => `#${c}`;

function drawIcon(c: SKRSContext2D, name: string, x: number, y: number, size: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(size / 24, size / 24);
  Object.assign(c, { strokeStyle: hex(color), lineWidth: 2, lineCap: 'round', lineJoin: 'round' });
  for (const [tag, a] of ICONS[name] ?? ICONS.lightbulb) {
    const v = (k: string) => Number(a[k] ?? 0);
    if (tag === 'path') {
      c.stroke(new Path2D(a.d));
      continue;
    }
    c.beginPath();
    if (tag === 'rect') c.roundRect(v('x'), v('y'), v('width'), v('height'), v('rx'));
    else if (tag === 'circle') c.arc(v('cx'), v('cy'), v('r'), 0, 2 * Math.PI);
    else if (tag === 'ellipse') c.ellipse(v('cx'), v('cy'), v('rx'), v('ry'), 0, 0, 2 * Math.PI);
    else if (tag === 'line') c.moveTo(v('x1'), v('y1')), c.lineTo(v('x2'), v('y2'));
    c.stroke();
  }
  c.restore();
}

function drawText(c: SKRSContext2D, t: Text) {
  c.font = `${t.bold ? 'bold ' : ''}${t.size}px ${FONT}`;
  c.fillStyle = hex(t.color);
  const x = t.box.x * 72;
  const w = t.box.w * 72 - (t.bullet ? INDENT : 0);
  let y = t.box.y * 72;
  for (const para of t.lines) {
    para.forEach((line, i) => {
      const base = y + t.size * LINE * (i + 0.8);
      if (t.bullet && i === 0) c.fillText('•', x, base);
      const free = w - c.measureText(line).width;
      c.fillText(line, x + (t.bullet ? INDENT : 0) + (t.align === 'center' ? free / 2 : t.align === 'right' ? free : 0), base);
    });
    y += para.length * t.size * LINE + t.size * GAP;
  }
}

// One slide as a 1280 x 720 PNG.
export function slidePng(slide: SlideLayout) {
  const canvas = createCanvas(PREVIEW.w, PREVIEW.h);
  const c = canvas.getContext('2d');
  c.scale(PREVIEW.w / (SLIDE_W * 72), PREVIEW.w / (SLIDE_W * 72)); // from here on: points
  c.fillStyle = hex(slide.bg);
  c.fillRect(0, 0, SLIDE_W * 72, SLIDE_H * 72);
  c.textBaseline = 'alphabetic';
  const pt = (b: Box) => [b.x * 72, b.y * 72, b.w * 72, b.h * 72] as const;
  for (const e of slide.els) {
    if (e.k === 'rect' || e.k === 'ellipse') {
      const [x, y, w, h] = pt(e.box);
      c.fillStyle = hex(e.fill);
      c.beginPath();
      if (e.k === 'rect') c.rect(x, y, w, h);
      else c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
      c.fill();
    } else if (e.k === 'text') drawText(c, e.t);
    else if (e.k === 'icon') drawIcon(c, e.name, e.box.x * 72, e.box.y * 72, e.box.w * 72, e.color);
    else {
      let y = e.box.y;
      e.rowH.forEach((h, i) => {
        c.fillStyle = hex(i === 0 ? e.head : i % 2 ? e.plain : e.band);
        c.fillRect(...pt({ x: e.box.x, y, w: e.box.w, h }));
        y += h;
      });
      c.strokeStyle = hex(e.line);
      c.lineWidth = 0.75;
      c.strokeRect(...pt(e.box));
      e.rowH.slice(0, -1).reduce((at, h) => (c.beginPath(), c.moveTo(e.box.x * 72, (at + h) * 72), c.lineTo((e.box.x + e.box.w) * 72, (at + h) * 72), c.stroke(), at + h), e.box.y);
      e.colW.slice(0, -1).reduce((at, w) => (c.beginPath(), c.moveTo((at + w) * 72, e.box.y * 72), c.lineTo((at + w) * 72, (e.box.y + e.box.h) * 72), c.stroke(), at + w), e.box.x);
      for (const t of e.cells.flat()) drawText(c, t);
    }
  }
  return canvas.toBuffer('image/png');
}

const iconPng = (name: string, color: string) => {
  const canvas = createCanvas(192, 192);
  drawIcon(canvas.getContext('2d'), name, 0, 0, 192, color);
  return `image/png;base64,${canvas.toBuffer('image/png').toString('base64')}`;
};

// ---------- .pptx ----------

export async function deckPptx(deck: Deck) {
  deck = deckAsText(deck);
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'WIDE16x9', width: SLIDE_W, height: SLIDE_H });
  pptx.layout = 'WIDE16x9';
  pptx.title = deck.title;
  const round = (n: number) => Math.round(n * 10) / 10;
  for (const l of layoutDeck(deck)) {
    const slide = pptx.addSlide();
    slide.background = { color: l.bg };
    for (const e of l.els) {
      if (e.k === 'rect' || e.k === 'ellipse') slide.addShape(e.k === 'rect' ? pptx.ShapeType.rect : pptx.ShapeType.ellipse, { ...e.box, fill: { color: e.fill }, line: { type: 'none' } });
      else if (e.k === 'icon') slide.addImage({ data: iconPng(e.name, e.color), ...e.box });
      else if (e.k === 'text') {
        const t = e.t;
        // Each paragraph is wrapped by PowerPoint itself: a slide stays easy to edit there, and the width the layout
        // wrapped at (SAFE) leaves room for its own measuring. Margin 0 and no autofit: the sizes and boxes are the layout's.
        slide.addText(
          t.lines.map((p) => ({ text: p.join(' '), options: { breakLine: true, paraSpaceAfter: round(t.size * GAP), ...(t.bullet && { bullet: { indent: INDENT } }) } })),
          { ...t.box, fontFace: FONT, fontSize: t.size, bold: t.bold, color: t.color, align: t.align, valign: 'top', margin: 0, fit: 'none', lineSpacing: round(t.size * LINE) },
        );
      } else
        slide.addTable(
          e.cells.map((r, i) => r.map((t) => ({ text: t.lines[0].join(' '), options: { bold: t.bold, color: t.color, fill: { color: i === 0 ? e.head : i % 2 ? e.plain : e.band } } }))),
          { x: e.box.x, y: e.box.y, w: e.box.w, colW: e.colW, rowH: e.rowH, fontFace: FONT, fontSize: e.cells[0][0].size, margin: 0.08, valign: 'top', border: { type: 'solid', pt: 0.75, color: e.line } },
        );
    }
    if (l.notes) slide.addNotes(l.notes);
  }
  return (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
}

// A file name for a download from the title: Vietnamese letters kept, characters a file name cannot have removed.
export const fileName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'slides'}.${ext}`;
// Content-Disposition for it: an ASCII name for old clients, the real one as filename* (RFC 5987).
export const attachment = (name: string) => `attachment; filename="${name.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w. -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;
