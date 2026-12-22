import { createRequire } from 'node:module';
import { createCanvas, loadImage, Path2D, type SKRSContext2D } from '@napi-rs/canvas';
import pptxgen from 'pptxgenjs';
import { mathAsText } from './latex-text.ts';

// pptxgenjs's types describe the CommonJS build (the class under .default); Node loads its ES build, where the import is the class.
const PptxGenJS = pptxgen as unknown as typeof pptxgen.default;

// A slide deck as a .pptx and as preview images. One layout decides where every shape goes and how big the text is
// (measured with the same font the .pptx names); the preview images draw exactly that, line breaks included, and the
// .pptx has the same shapes and sizes and lets PowerPoint break the lines. Lengths are inches in the layout, points for text.
// The looks a deck can have (client HtmlSlide.tsx and slides.css draw them).
export const LOOKS = ['whiteboard', 'warm', 'fresh', 'pastel', 'earthy', 'bold', 'swiss', 'neon', 'blueprint', 'chalk'] as const;
export type Look = (typeof LOOKS)[number];
// the looks decks had before, still in saved decks and options: the one each became
const OLD_LOOKS: Record<string, Look> = { classic: 'fresh', editorial: 'warm', pop: 'bold', chalkboard: 'chalk', notebook: 'whiteboard', minimal: 'swiss', glass: 'pastel' };
export const lookName = (x: string | undefined): Look | undefined => ((LOOKS as readonly string[]).includes(x ?? '') ? (x as Look) : OLD_LOOKS[x ?? '']);

// The layouts a slide asks for with a Layout: line (office.ts layoutOf says what content each needs); a slide without
// one gets the layout its content shows (steps, quote, table...).
export const LAYOUTS = ['agenda', 'timeline', 'cycle', 'hub', 'tree', 'matrix', 'chart', 'bento', 'icons', 'change', 'stack', 'quiz', 'roadmap', 'venn', 'parts', 'takeaways', 'split', 'picture', 'pictures'] as const;
export type Layout = (typeof LAYOUTS)[number];
// One item of a layout: a list line "- :icon: **head** text"; one with ==…== in it is the one drawn highlighted.
export interface Item {
  head: string;
  text: string;
  icon?: string; // a lucide name
}
export const isKey = (x: Item) => /==/.test(x.head + x.text);

export interface Deck {
  title: string;
  subtitle?: string;
  theme?: string; // a Theme: line of older decks; the look (style) decides the colours now
  icons?: string[]; // lucide icon names on its subject (Icons: line), drawn faintly around the HTML slides
  style?: Look; // how the slides look (Style: line, or picked in Studio); none: picked from the title, so decks differ
  slides: DeckSlide[];
}
export interface DeckSlide {
  title: string;
  bullets: string[]; // its text as lines: what a list slide shows
  notes: string;
  icon?: string; // one of ICON_NAMES
  layout?: Layout; // asked for by a Layout: line, and the content fits it
  body?: Body; // a layout of its own (found in the Markdown, office.ts); none: a list or cards, or a section divider when it has no bullets
  image?: string; // what an illustration should show (Image: line), drawn when an Image model is picked (studio.ts illustrate)
  picture?: string; // its file extension once drawn: data/studio-pictures/<output id>/<slide index>.<ext>
  images?: string[]; // the pictures layout: what its other items' pictures show (more Image: lines)
  more?: (string | null)[]; // their extensions once drawn: <slide index>-<k>.<ext>, k from 1; null: not drawn
  callouts?: { k: 'tip' | 'warning' | 'think'; text: string }[]; // boxes at its foot (Tip: Warning: Think: lines)
}
export type Body =
  | { k: 'steps'; items: string[] }
  | { k: 'quote'; text: string; by: string }
  | { k: 'stats'; items: { value: string; label: string }[] }
  | { k: 'columns'; cols: { heading: string; items: string[] }[] }
  | { k: 'table'; rows: string[][] } // a cell starting ✓ or ✗ is drawn as a good or bad mark
  | { k: 'code'; text: string; notes?: Item[] } // one code block: shown as it is written; notes beside it (a head that is a line number marks that line)
  | { k: 'items'; items: Item[]; root?: string; code?: string }; // what a Layout: draws; root: hub and tree's centre; code: a quiz's question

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
  mono?: boolean; // code
}
interface Shape {
  box: Box;
  fill: string;
  line?: string; // its border
  round?: boolean;
  alpha?: number; // how see-through, 0-100
}
type El =
  | ({ k: 'rect' } & Shape)
  | ({ k: 'ellipse' } & Shape)
  | { k: 'line'; a: [number, number]; b: [number, number]; color: string; w: number; arrow?: boolean; dash?: boolean } // w: pt; arrow: at b
  | { k: 'text'; t: Text }
  | { k: 'icon'; box: Box; name: string; color: string }
  | { k: 'image'; box: Box; data: Buffer; whole?: boolean } // fills the box, cut to its shape; whole: all of it shown, on white
  | { k: 'table'; box: Box; cells: Text[][]; colW: number[]; rowH: number[]; fills: string[]; line: string }; // fills: each row's
export interface SlideLayout {
  bg: string;
  els: El[];
  notes: string;
}

export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;
export const PREVIEW = { w: 1280, h: 720 };
const FONT = 'Arial'; // has the Vietnamese letters; one font for the whole deck
const MONO = 'Courier New'; // code
// Sizes keep to the usual rules for slides: titles at least 28pt, text about 24pt (lists at least 20pt); text that
// would need less is cut, so long content belongs on more slides (markdownDeck splits long lists).
const LINE = 1.2; // line height, times the font size
const GAP = 0.45; // space between bullets, times the font size
const INDENT = 22; // pt from a bullet to its text
const SAFE = 0.96; // lines are wrapped a little short of the box: another renderer may measure a little wider
const BODY = { x: 0.8, y: 2.05, w: 11.73, h: 4.65 };

// A look's colours, as the .pptx and its previews draw them (client slides.css has the look; some colours here are a
// little darker, so text keeps 4.5:1 on them). card: a card's fill, line: its border; onAccent: text on the accent;
// onDeep and deepAccent: text and marks on a dark slide; hl: a highlighted row's fill.
interface Theme {
  bg: string;
  ink: string;
  body: string;
  accent: string;
  accent2: string;
  warn: string;
  soft: string;
  card: string;
  line: string;
  deep: string;
  onDeep: string;
  deepAccent: string;
  onAccent: string;
  hl: string;
}
const look = (c: string): Theme => {
  const [bg, ink, body, accent, accent2, warn, soft, card, line, deep, onDeep, deepAccent, onAccent, hl] = c.split(' ');
  return { bg, ink, body, accent, accent2, warn, soft, card, line, deep, onDeep, deepAccent, onAccent, hl };
};
export const LOOK_COLOURS: Record<Look, Theme> = {
  whiteboard: look('FBFAF6 1F2937 4B5563 2563EB 16A34A DC2626 EEF2FF FFFFFF 1F2937 1E3A8A FFFFFF FDE68A FFFFFF FDE68A'),
  warm: look('FDF1DE 5B3415 7A4A26 B4501A C2410C B91C1C FBE2C0 FFFAF2 E0A36B 9A4416 FFF7ED FFE0B3 FFFFFF FFD29C'),
  fresh: look('F4FBF7 173F35 3F6459 1F7A5E 2F7FB3 C2410C DFF3EA FFFFFF BFE6D4 19664F F0FDF7 C6F1DC FFFFFF C6F1DC'),
  pastel: look('FFF7FB 4A3B5C 6B5C7E C0216D 3B82F6 E11D48 FDEAF5 FFFFFF F9C6E3 7E22CE FFFFFF FDE2F3 FFFFFF FDE2F3'),
  earthy: look('F1ECE4 3B3A36 5E5A52 4F6647 A0522D A0522D E4DDD1 FAF7F2 D6CDBF 4F5F49 F6F2EA E8D9C4 FFFFFF E3D5BF'),
  bold: look('FFFAF0 111111 3F3F3F D42F14 2F5CFF D42F14 FFF1C2 FFFFFF 111111 111111 FFFFFF FFE14D FFFFFF FFE14D'),
  swiss: look('F6F5F1 141414 5A5A5A 0038B8 141414 E63312 E9E8E3 FFFFFF D4D3CE 0038B8 FFFFFF FFE14D FFFFFF D6E0FF'),
  neon: look('0A0F1F E2E8F0 A3B1C6 22D3EE A78BFA FB7185 16203A 101830 22D3EE 020617 E2E8F0 22D3EE 0A0F1F 164E63'),
  blueprint: look('0F3B6B EAF3FF B9D3F0 FFD166 7CC4FF FF8A7A 164A80 124477 9CC4FF 0A2A4D EAF3FF FFD166 0F3B6B 4D5B52'),
  chalk: look('243B30 F1F5E9 C9D6C2 FDE68A 93C5FD FCA5A5 30493D 2B4337 C9D6C2 1A2B23 F1F5E9 FDE68A 243B30 5E6447'),
};
// A deck's look: the one it names, else one picked from its title (client HtmlSlide.tsx lookName picks the same).
export const deckLook = (deck: Pick<Deck, 'style' | 'title'>): Look => lookName(deck.style) ?? LOOKS[[...deck.title].reduce((n, ch) => n + ch.charCodeAt(0), 0) % LOOKS.length];

// A deck keeps its maths as LaTeX ($…$) for the app's HTML slides, which draw it with KaTeX; the images and the .pptx
// cannot, so there it becomes text (latex-text.ts).
const deckAsText = (deck: Deck): Deck => JSON.parse(JSON.stringify(deck), (_k, v: unknown) => (typeof v === 'string' ? mathAsText(v).replace(/==([^=\n]+)==/g, '$1') : v)); // ==x== marks a highlighted word in the HTML slides

// lucide icons (ISC), drawn as strokes on a 24 x 24 grid; client/scripts/slide-icons.mjs makes the file
const ICONS = createRequire(import.meta.url)('./slide-icons.json') as Record<string, [string, Record<string, string>][]>;
export const ICON_NAMES = Object.keys(ICONS);

const ctx = createCanvas(1, 1).getContext('2d');
// the previews fall back to a symbol font for marks Arial lacks (✓ ✗); PowerPoint does the same by itself
const fontOf = (size: number, bold: boolean, mono?: boolean) => `${bold ? 'bold ' : ''}${size}px ${mono ? MONO : FONT}, "Segoe UI Symbol", "DejaVu Sans"`;
const measure = (s: string, size: number, bold: boolean, mono?: boolean) => ((ctx.font = fontOf(size, bold, mono)), ctx.measureText(s).width);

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
// code: each paragraph is a line of code, kept as written (its indent too), in a fixed-width font, cut at the box's width.
function text(paragraphs: string[], box: Box, from: number, min: number, o: { color: string; bold?: boolean; align?: Text['align']; bullet?: boolean; middle?: boolean; code?: boolean }): Text {
  const bold = !!o.bold;
  const indent = o.bullet ? INDENT : 0;
  const step = from > 30 ? 2 : 1;
  const cut1 = (l: string, size: number) => {
    while (l.length > 1 && measure(l, size, bold, true) > box.w * 72 * SAFE) l = l.slice(0, -2) + '…';
    return l;
  };
  let size = from;
  let lines: string[][];
  for (;;) {
    lines = o.code ? paragraphs.map((p) => [cut1(p.replace(/\t/g, '  ') || ' ', size)]) : paragraphs.map((p) => wrap(p, size, bold, box.w * 72 * SAFE - indent));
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
  return { box: at, size, bold, lines, color: o.color, align: o.align ?? 'left', bullet: o.bullet, mono: o.code };
}
const T = (t: Text): El => ({ k: 'text', t });
const rect = (box: Box, fill: string, k: 'rect' | 'ellipse' = 'rect', more: { line?: string; round?: boolean; alpha?: number } = {}): El => ({ k, box, fill, ...more });
const line = (a: [number, number], b: [number, number], color: string, w = 2, more: { arrow?: boolean; dash?: boolean } = {}): El => ({ k: 'line', a, b, color, w, ...more });
const card = (th: Theme, box: Box, key = false): El => rect(box, key ? th.soft : th.card, 'rect', { line: key ? th.accent : th.line, round: true });
const tall = (t: Text) => height(t.lines, t.size) / 72; // how tall its lines are, in inches
const joined = (x: Item) => [x.head, x.text].filter(Boolean).join(' ');

// An item: its bold head, its text under it, in the box (centred across when `center`, down when `middle`).
function itemEls(th: Theme, x: Item, b: Box, size = 22, o: { center?: boolean; middle?: boolean } = {}): El[] {
  const align = o.center ? 'center' : 'left';
  const head = x.head ? text([x.head], { ...b, h: Math.min(b.h, (size * LINE * 2) / 72) }, size, 12, { color: th.ink, bold: true, align }) : null;
  const top = head ? b.y + tall(head) + 0.06 : b.y;
  // an item without a head is one line of text: as big as a head would be, a little bigger
  const rest = x.text && b.y + b.h - top > 0.25 ? text([x.text], { x: b.x, y: top, w: b.w, h: b.y + b.h - top }, head ? Math.round(size * 0.8) : size + 2, 11, { color: head ? th.body : th.ink, align }) : null;
  if (o.middle) {
    const h = (head ? tall(head) + 0.06 : 0) + (rest ? tall(rest) : 0);
    const dy = Math.max(0, (b.h - h) / 2);
    for (const t of [head, rest]) if (t) t.box = { ...t.box, y: t.box.y + dy };
  }
  return [head, rest].flatMap((t) => (t ? [T(t)] : []));
}

// The title of a content slide with a short accent rule under it, its icon before it, the deck's title and the slide's number.
function frame(th: Theme, s: DeckSlide, n: number, deck: string, ink = th.ink, accent = th.accent, faint = th.body): El[] {
  const icon = s.icon && ICONS[s.icon] ? s.icon : undefined;
  const x = icon ? 1.45 : 0.8;
  const title = text([s.title], { x, y: 0.45, w: SLIDE_W - x - 0.8, h: 1.2 }, 40, 28, { color: ink, bold: true, middle: true });
  return [
    ...(icon ? [{ k: 'icon' as const, box: { x: 0.8, y: title.box.y + title.box.h / 2 - 0.26, w: 0.52, h: 0.52 }, name: icon, color: accent }] : []),
    T(title),
    rect({ x: 0.8, y: title.box.y + title.box.h + 0.14, w: 0.9, h: 0.07 }, accent),
    T(text([deck], { x: 0.8, y: 6.95, w: 9, h: 0.3 }, 11, 11, { color: faint })),
    T(text([String(n)], { x: 11.73, y: 6.95, w: 0.8, h: 0.3 }, 11, 11, { color: faint, align: 'right' })),
  ];
}

// Side by side: n boxes with `gap` inches between them, across the body unless x and w say otherwise.
const across = (n: number, gap: number, y = BODY.y, h = BODY.h, x = BODY.x, w = BODY.w) => Array.from({ length: n }, (_, i) => ({ x: x + i * ((w + gap) / n), y, w: (w - gap * (n - 1)) / n, h }));
const numDot = (th: Theme, c: Box, n: string, key = false): El[] => [rect(c, th.accent, 'ellipse', key ? { line: th.ink } : {}), T(text([n], c, Math.round(c.h * 30), 10, { color: th.onAccent, bold: true, align: 'center', middle: true }))];

// ---------- the layouts ----------

// cards: numbered, with an icon when an item has one, else plain; `cols` across, more go on the next row
function cards(th: Theme, items: Item[], keys: boolean[], o: { numbered?: boolean; cols?: number } = {}): El[] {
  const cols = o.cols ?? items.length;
  const rows = Math.ceil(items.length / cols);
  const h = Math.min(2.6, (BODY.h - 0.3 * (rows - 1)) / rows);
  const y0 = BODY.y + (BODY.h - (h * rows + 0.3 * (rows - 1))) / 2;
  return items.flatMap((x, i) => {
    const b = across(cols, 0.3, y0 + Math.floor(i / cols) * (h + 0.3), h)[i % cols];
    const icon = !o.numbered && x.icon && ICONS[x.icon] ? x.icon : undefined;
    const mark: El[] = o.numbered ? numDot(th, { x: b.x + 0.25, y: b.y + 0.25, w: 0.5, h: 0.5 }, String(i + 1)) : icon ? [rect({ x: b.x + 0.25, y: b.y + 0.25, w: 0.7, h: 0.7 }, th.soft, 'rect', { round: true }), { k: 'icon', box: { x: b.x + 0.37, y: b.y + 0.37, w: 0.46, h: 0.46 }, name: icon, color: th.accent }] : [];
    const top = mark.length ? (o.numbered ? 0.95 : 1.15) : 0.3;
    return [card(th, b, keys[i]), ...mark, ...itemEls(th, x, { x: b.x + 0.25, y: b.y + top, w: b.w - 0.5, h: b.h - top - 0.2 }, cols > 3 ? 20 : 24)];
  });
}

function steps(th: Theme, items: string[], keys: boolean[]): El[] {
  const cols = across(items.length, 0.6, BODY.y + 0.6, 3.2);
  return items.flatMap((it, i) => {
    const b = cols[i];
    return [
      ...(i ? [line([cols[i - 1].x + cols[i - 1].w + 0.1, b.y + b.h / 2], [b.x - 0.1, b.y + b.h / 2], th.accent, 2.5, { arrow: true })] : []),
      card(th, b, keys[i]),
      ...numDot(th, { x: b.x + 0.25, y: b.y + 0.25, w: 0.5, h: 0.5 }, String(i + 1)),
      T(text([it], { x: b.x + 0.25, y: b.y + 0.95, w: b.w - 0.5, h: b.h - 1.15 }, 24, 14, { color: th.ink, bold: true })),
    ];
  });
}

function quote(th: Theme, q: { text: string; by: string }): El[] {
  return [
    T(text(['“'], { x: 1.2, y: 2.05, w: 1.5, h: 1.5 }, 110, 110, { color: th.accent, bold: true })),
    T(text([q.text], { x: 1.9, y: 2.75, w: 10, h: q.by ? 2.8 : 3.6 }, 34, 20, { color: th.ink, middle: true })),
    ...(q.by ? [T(text([`— ${q.by}`], { x: 1.9, y: 5.85, w: 10, h: 0.5 }, 18, 14, { color: th.body }))] : []),
  ];
}

function stats(th: Theme, items: { value: string; label: string }[]): El[] {
  if (items.length === 1)
    return [
      T(text([items[0].value], { x: BODY.x, y: 2.3, w: BODY.w, h: 2.6 }, 150, 60, { color: th.accent, bold: true, align: 'center', middle: true })),
      T(text([items[0].label], { x: BODY.x + 1, y: 5.1, w: BODY.w - 2, h: 1.2 }, 28, 18, { color: th.ink, align: 'center' })),
    ];
  return across(items.length, 0.35, 2.6, 3.4).flatMap((b, i) => [
    card(th, b),
    T(text([items[i].value], { x: b.x + 0.2, y: b.y + 0.35, w: b.w - 0.4, h: 1.6 }, 60, 28, { color: th.accent, bold: true, align: 'center', middle: true })),
    T(text([items[i].label], { x: b.x + 0.3, y: b.y + 2.1, w: b.w - 0.6, h: 1.1 }, 20, 14, { color: th.body, align: 'center' })),
  ]);
}

// two or three cards of a heading and its points; two have a VS between them
function columns(th: Theme, cols: { heading: string; items: string[] }[], keys: boolean[]): El[] {
  const two = cols.length === 2;
  const boxes = across(cols.length, two ? 1.2 : 0.4, BODY.y + 0.2, BODY.h - 0.4);
  return [
    ...boxes.flatMap((b, i) => [
      card(th, b, keys[i]),
      T(text([cols[i].heading], { x: b.x + 0.3, y: b.y + 0.25, w: b.w - 0.6, h: 0.7 }, 28, 18, { color: th.ink, bold: true })),
      T(text(cols[i].items, { x: b.x + 0.3, y: b.y + 1.1, w: b.w - 0.6, h: b.h - 1.3 }, 24, 16, { color: th.body, bullet: true })),
    ]),
    ...(two ? numDot(th, { x: SLIDE_W / 2 - 0.4, y: BODY.y + BODY.h / 2 - 0.4, w: 0.8, h: 0.8 }, 'VS') : []),
  ];
}

// Columns as wide as their text asks (within limits); the biggest size from 22 to 14 at which the rows fit. A cell
// starting ✓ or ✗ is green or red; a row with ==…== in it is filled with the highlight.
const GOOD = '15803D';
const MARK = /^[✓✔✗✘]/;
function table(th: Theme, rows: string[][], keys: boolean[]): El[] {
  const n = Math.max(...rows.map((r) => r.length));
  const lens = Array.from({ length: n }, (_, c) => Math.min(40, Math.max(6, ...rows.map((r) => (r[c] ?? '').length))));
  const colW = lens.map((l) => (BODY.w * l) / lens.reduce((a, b) => a + b, 0));
  const PAD = 0.08;
  const dark = th.ink > '9'; // a light ink: a dark look, where the marks take its own colours
  const colour = (c: string, i: number) => (i === 0 ? th.onAccent : /^[✓✔]/.test(c) ? (dark ? th.accent2 : GOOD) : /^[✗✘]/.test(c) ? th.warn : th.ink);
  const lay = (size: number) => {
    let y = BODY.y;
    const cells = rows.map((r, i) =>
      colW.map((w, c) => {
        const bold = i === 0 || MARK.test(r[c] ?? '');
        const lines = wrap(r[c] ?? '', size, bold, (w - 2 * PAD) * 72 * SAFE);
        return { box: { x: BODY.x + colW.slice(0, c).reduce((a, b) => a + b, 0) + PAD, y: 0, w: w - 2 * PAD, h: (lines.length * size * LINE) / 72 }, size, bold, lines: [lines], color: colour(r[c] ?? '', i), align: 'left' as const };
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
  const fills = t.cells.map((_, i) => (i === 0 ? th.accent : keys[i] ? th.hl : i % 2 ? th.card : th.soft));
  return [{ k: 'table', box: { ...BODY, h: t.h }, cells: t.cells, colW, rowH: t.rowH, fills, line: th.line }];
}

// A code block on a dark panel, its notes beside it (on the side `flip` says); a note whose head is a line number marks
// that line. wide: the panel's width, when something else takes the rest.
function code(th: Theme, src: string, notes: Item[] | undefined, flip: boolean, wide?: number): El[] {
  const w = wide ?? (notes?.length ? BODY.w * 0.56 : BODY.w);
  const box = { x: w < BODY.w && flip ? BODY.x + BODY.w - w : BODY.x, y: BODY.y, w, h: BODY.h };
  const t = text(src.split('\n'), { x: box.x + 0.3, y: box.y + 0.3, w: box.w - 0.6, h: box.h - 0.6 }, 22, 10, { color: 'E2E8F0', code: true });
  const marked = new Set((notes ?? []).map((x) => Number(x.head)).filter((k) => Number.isInteger(k) && k > 0 && k <= t.lines.length));
  const lineH = (t.size * (LINE + GAP)) / 72;
  const nb = { x: flip ? BODY.x : box.x + box.w + 0.4, y: BODY.y, w: BODY.w - w - 0.4, h: BODY.h };
  const nn = notes?.length ?? 0;
  const nh = nn ? Math.min(1.5, (nb.h - 0.25 * (nn - 1)) / nn) : 0;
  return [
    rect(box, '0F172A', 'rect', { round: true }),
    ...[...marked].map((k) => rect({ x: box.x, y: t.box.y + (k - 1) * lineH - 0.03, w: box.w, h: (t.size * LINE) / 72 + 0.06 }, '3B3A1E')),
    T(t),
    ...(notes ?? []).flatMap((x, i) => {
      const b = { x: nb.x, y: nb.y + (nb.h - (nh * nn + 0.25 * (nn - 1))) / 2 + i * (nh + 0.25), w: nb.w, h: nh };
      const k = Number(x.head);
      return [card(th, b, marked.has(k)), ...itemEls(th, marked.has(k) ? { head: `Line ${k}`, text: x.text } : x, { x: b.x + 0.2, y: b.y + 0.15, w: b.w - 0.4, h: b.h - 0.3 }, 18, { middle: true })];
    }),
  ];
}

function timeline(th: Theme, items: Item[], keys: boolean[]): El[] {
  const cols = across(items.length, 0.3);
  const y = 3.6;
  return [
    rect({ x: BODY.x, y: y - 0.04, w: BODY.w, h: 0.08 }, th.accent, 'rect', { alpha: 55 }),
    ...items.flatMap((x, i) => {
      const b = cols[i];
      const d = keys[i] ? 0.5 : 0.32;
      return [
        T(text([x.head || String(i + 1)], { x: b.x, y: 2.45, w: b.w, h: 0.8 }, 36, 18, { color: keys[i] ? th.accent : th.ink, bold: true, align: 'center', middle: true })),
        rect({ x: b.x + b.w / 2 - d / 2, y: y - d / 2, w: d, h: d }, th.accent, 'ellipse', keys[i] ? { line: th.ink } : {}),
        T(text([x.text], { x: b.x, y: 4.1, w: b.w, h: 2.4 }, 20, 12, { color: th.ink, align: 'center' })),
      ];
    }),
  ];
}

// points along a cubic curve from a to d, to draw a road or an arc as short lines
const bezier = (a: number[], b: number[], c: number[], d: number[], n = 12) =>
  Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n;
    const u = 1 - t;
    return [0, 1].map((j) => u ** 3 * a[j] + 3 * u * u * t * b[j] + 3 * u * t * t * c[j] + t ** 3 * d[j]) as [number, number];
  });
// shortcut: a curve is many straight lines in the .pptx (one shape each); use a freeform shape if people edit them there
const polyline = (pts: [number, number][], color: string, w: number, o: { arrow?: boolean; dash?: boolean } = {}): El[] => pts.slice(1).map((p, i) => line(pts[i], p, color, w, { dash: o.dash, arrow: o.arrow && i === pts.length - 2 }));

function roadmap(th: Theme, items: Item[], keys: boolean[]): El[] {
  const n = items.length;
  const pts = items.map((_, i) => [BODY.x + 0.4 + ((BODY.w - 0.8) * i) / (n - 1), i % 2 ? 3.4 : 5.0]);
  const road = pts.slice(1).flatMap((p, i) => {
    const a = pts[i];
    const dx = (p[0] - a[0]) / 2.2;
    return bezier(a, [a[0] + dx, a[1]], [p[0] - dx, p[1]], p).slice(i ? 1 : 0);
  });
  return [
    ...polyline(road, th.soft, 18),
    ...polyline(road, th.accent, 2, { dash: true }),
    ...items.flatMap((x, i) => {
      const [cx, cy] = pts[i];
      const d = keys[i] ? 0.62 : 0.44;
      const w = 2.6;
      const bx = i === 0 ? cx - 0.3 : i === n - 1 ? cx - w + 0.3 : cx - w / 2;
      const by = i % 2 ? cy - d / 2 - 1.15 : cy + d / 2 + 0.1;
      return [...numDot(th, { x: cx - d / 2, y: cy - d / 2, w: d, h: d }, String(i + 1), keys[i]), ...itemEls(th, x, { x: bx, y: by, w, h: 1.05 }, 18, { center: i > 0 && i < n - 1 })];
    }),
  ];
}

function cycle(th: Theme, items: Item[], keys: boolean[]): El[] {
  const n = items.length;
  const [cx, cy, rx, ry] = [SLIDE_W / 2, 4.35, 3.3, 1.75];
  const at = (i: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const p = (a: number): [number, number] => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  const gap = 0.45;
  return [
    ...items.flatMap((_, i) => {
      const [a0, a1] = [at(i) + gap, at(i + 1) - gap];
      return polyline(Array.from({ length: 13 }, (_, k) => p(a0 + ((a1 - a0) * k) / 12)), th.accent, 3, { arrow: true });
    }),
    ...items.flatMap((x, i) => {
      const [x0, y0] = p(at(i));
      const b = { x: x0 - 1.45, y: y0 - 0.5, w: 2.9, h: 1 };
      return [card(th, b, keys[i]), ...itemEls(th, x, { x: b.x + 0.12, y: b.y + 0.08, w: b.w - 0.24, h: b.h - 0.16 }, 18, { center: true, middle: true })];
    }),
  ];
}

// layers, the top one first and narrowest; the base is filled
function stack(th: Theme, items: Item[], keys: boolean[]): El[] {
  const n = items.length;
  const h = Math.min(0.85, (BODY.h - 0.15 * (n - 1)) / n);
  const y0 = BODY.y + (BODY.h - (h * n + 0.15 * (n - 1))) / 2;
  return items.flatMap((x, i) => {
    const w = BODY.w * (0.46 + (0.54 * i) / Math.max(1, n - 1));
    const b = { x: SLIDE_W / 2 - w / 2, y: y0 + i * (h + 0.15), w, h };
    const base = i === n - 1;
    return [
      base ? rect(b, th.accent, 'rect', { round: true }) : card(th, b, keys[i]),
      T(text([[x.head, x.text].filter(Boolean).join('  ·  ')], { x: b.x + 0.2, y: b.y, w: b.w - 0.4, h: b.h }, 22, 12, { color: base ? th.onAccent : th.ink, bold: true, align: 'center', middle: true })),
    ];
  });
}

function hub(th: Theme, root: string, items: Item[], keys: boolean[], icon?: string): El[] {
  const left = items.slice(0, Math.ceil(items.length / 2));
  const right = items.slice(left.length);
  const c = { x: SLIDE_W / 2 - 1.15, y: BODY.y + BODY.h / 2 - 1.15, w: 2.3, h: 2.3 };
  const w = 3.9;
  const place = (side: Item[], s: number) =>
    side.map((x, i) => {
      const h = Math.min(1.25, (BODY.h - 0.25 * (side.length - 1)) / side.length);
      const y = BODY.y + (BODY.h - (h * side.length + 0.25 * (side.length - 1))) / 2 + i * (h + 0.25);
      return { x, b: { x: s ? BODY.x + BODY.w - w : BODY.x, y, w, h }, key: keys[s ? left.length + i : i] };
    });
  const all = [...place(left, 0), ...place(right, 1)];
  const ic = icon && ICONS[icon] ? icon : undefined;
  return [
    ...all.map(({ b }) => line([c.x + c.w / 2, c.y + c.h / 2], [b.x + (b.x < c.x ? b.w : 0), b.y + b.h / 2], th.accent, 2, { dash: true })),
    rect(c, th.accent, 'ellipse'),
    ...(ic ? [{ k: 'icon' as const, box: { x: c.x + c.w / 2 - 0.3, y: c.y + 0.35, w: 0.6, h: 0.6 }, name: ic, color: th.onAccent }] : []),
    T(text([root], { x: c.x + 0.2, y: c.y + (ic ? 1 : 0.3), w: c.w - 0.4, h: ic ? 0.9 : 1.7 }, 24, 12, { color: th.onAccent, bold: true, align: 'center', middle: true })),
    ...all.flatMap(({ x, b, key }) => [card(th, b, key), ...itemEls(th, x, { x: b.x + 0.2, y: b.y + 0.1, w: b.w - 0.4, h: b.h - 0.2 }, 20, { middle: true })]),
  ];
}

function tree(th: Theme, root: string, items: Item[], keys: boolean[]): El[] {
  const r = { x: SLIDE_W / 2 - 2.2, y: BODY.y + 0.3, w: 4.4, h: 0.8 };
  const kids = across(items.length, 0.25, 4.2, 1.9);
  const mid = (b: Box) => b.x + b.w / 2;
  return [
    line([SLIDE_W / 2, r.y + r.h], [SLIDE_W / 2, 3.65], th.body, 2),
    line([mid(kids[0]), 3.65], [mid(kids.at(-1)!), 3.65], th.body, 2),
    ...kids.map((b) => line([mid(b), 3.65], [mid(b), b.y], th.body, 2)),
    card(th, r),
    T(text([root], r, 24, 14, { color: th.ink, bold: true, align: 'center', middle: true })),
    ...items.flatMap((x, i) => [card(th, kids[i], keys[i]), ...itemEls(th, x, { x: kids[i].x + 0.15, y: kids[i].y + 0.15, w: kids[i].w - 0.3, h: kids[i].h - 0.3 }, 20, { center: true, middle: true })]),
  ];
}

function matrix(th: Theme, items: Item[], keys: boolean[]): El[] {
  const [w, h] = [(BODY.w - 0.25) / 2, (BODY.h - 0.25) / 2];
  return items.flatMap((x, i) => {
    const b = { x: BODY.x + (i % 2) * (w + 0.25), y: BODY.y + Math.floor(i / 2) * (h + 0.25), w, h };
    return [card(th, b, keys[i]), ...itemEls(th, x, { x: b.x + 0.35, y: b.y + 0.2, w: b.w - 0.7, h: b.h - 0.4 }, 26, { middle: true })];
  });
}

const value = (x: string) => Number(/-?\d+(?:[.,]\d+)?/.exec(x)?.[0].replace(',', '.')) || 0;

// bars of the items' figures; the highlighted one (else the biggest) in the accent
function chart(th: Theme, items: Item[], keys: boolean[]): El[] {
  const max = Math.max(...items.map((x) => value(x.head)), 1);
  const top = keys.some(Boolean) ? keys.indexOf(true) : items.findIndex((x) => value(x.head) === max);
  const cols = across(items.length, items.length > 5 ? 0.3 : 0.8, BODY.y, BODY.h, BODY.x + 0.5, BODY.w - 1);
  const base = 6.0;
  return [
    line([BODY.x, base], [BODY.x + BODY.w, base], th.line, 1.5),
    ...items.flatMap((x, i) => {
      const b = cols[i];
      const h = Math.max(0.1, (3.1 * Math.max(0, value(x.head))) / max);
      return [
        rect({ x: b.x, y: base - h, w: b.w, h }, i === top ? th.accent : th.accent2, 'rect', i === top ? {} : { alpha: 45 }),
        T(text([x.head], { x: b.x - 0.2, y: base - h - 0.6, w: b.w + 0.4, h: 0.55 }, 26, 14, { color: i === top ? th.accent : th.ink, bold: true, align: 'center', middle: true })),
        T(text([x.text], { x: b.x - 0.2, y: base + 0.08, w: b.w + 0.4, h: 0.6 }, 16, 10, { color: th.ink, align: 'center' })),
      ];
    }),
  ];
}

// the shares of one whole as one bar
function parts(th: Theme, items: Item[], keys: boolean[]): El[] {
  const total = items.reduce((n, x) => n + Math.max(value(x.head), 0), 0) || 1;
  const fills = [th.accent, th.accent2, th.warn, th.body, th.ink];
  let x0 = BODY.x;
  return items.flatMap((x, i) => {
    const w = Math.max(0.6, (BODY.w * Math.max(value(x.head), 0)) / total);
    const b = { x: x0, y: 3.2, w: Math.max(0.1, Math.min(w, BODY.x + BODY.w - x0)), h: 1.9 };
    x0 += b.w;
    return [
      rect(b, fills[i % fills.length], 'rect', keys[i] ? { line: th.ink } : {}),
      T(text([x.text || x.head], { x: b.x + 0.08, y: b.y + 0.35, w: b.w - 0.16, h: 0.7 }, 24, 10, { color: th.bg, bold: true, align: 'center', middle: true })),
      ...(x.text ? [T(text([x.head], { x: b.x + 0.08, y: b.y + 1.05, w: b.w - 0.16, h: 0.5 }, 18, 9, { color: th.bg, align: 'center', middle: true }))] : []),
    ];
  });
}

// the first item big on the left, the others in smaller cards beside it
function bento(th: Theme, items: Item[], keys: boolean[]): El[] {
  const [main, ...rest] = items;
  const mainW = BODY.w * 0.4;
  const cols = rest.length <= 2 ? 1 : 2;
  const cw = (BODY.w - mainW - 0.25 - 0.25 * (cols - 1)) / cols;
  const ch = (BODY.h - 0.25) / 2;
  const mb = { ...BODY, w: mainW };
  const icon = main.icon && ICONS[main.icon] ? main.icon : undefined;
  return [
    rect(mb, th.soft, 'rect', { line: keys[0] ? th.accent : th.line, round: true }),
    ...(icon ? [{ k: 'icon' as const, box: { x: mb.x + 0.4, y: mb.y + 0.4, w: 0.9, h: 0.9 }, name: icon, color: th.accent }] : []),
    ...itemEls(th, main, { x: mb.x + 0.4, y: mb.y + 1.4, w: mb.w - 0.8, h: mb.h - 1.7 }, 32),
    ...rest.flatMap((x, i) => {
      const wide = rest.length === 3 && i === 0;
      const slot = rest.length === 3 && i > 0 ? i + 1 : i;
      const b = { x: BODY.x + mainW + 0.25 + (slot % cols) * (cw + 0.25), y: BODY.y + Math.floor(slot / cols) * (ch + 0.25), w: wide ? cw * 2 + 0.25 : cw, h: rest.length === 1 ? BODY.h : ch };
      return [card(th, b, keys[i + 1]), ...itemEls(th, x, { x: b.x + 0.25, y: b.y + 0.2, w: b.w - 0.5, h: b.h - 0.4 }, 22, { middle: true })];
    }),
  ];
}

// the question's code (if any) on one side, the lettered answers on the other; the right one (ending ✓) picked out
function quiz(th: Theme, items: Item[], src: string | undefined, flip: boolean): El[] {
  const w = src ? BODY.w * 0.5 : 0;
  const ob = { x: src && !flip ? BODY.x + w + 0.4 : BODY.x, y: BODY.y, w: BODY.w - (src ? w + 0.4 : 0), h: BODY.h };
  const cols = items.length > 2 || src ? 2 : 1;
  const rows = Math.ceil(items.length / cols);
  const bh = Math.min(1.4, (ob.h - 0.3 * (rows - 1)) / rows);
  const y0 = ob.y + (ob.h - (bh * rows + 0.3 * (rows - 1))) / 2;
  return [
    ...(src ? code(th, src, undefined, flip, w) : []),
    ...items.flatMap((x, i) => {
      const b = across(cols, 0.3, y0 + Math.floor(i / cols) * (bh + 0.3), bh, ob.x, ob.w)[i % cols];
      return [card(th, b, /✓\s*$/.test(joined(x))), ...numDot(th, { x: b.x + 0.25, y: b.y + b.h / 2 - 0.25, w: 0.5, h: 0.5 }, 'ABCD'[i]), T(text([joined(x)], { x: b.x + 0.95, y: b.y, w: b.w - 1.15, h: b.h }, 26, 14, { color: th.ink, bold: true, middle: true }))];
    }),
  ];
}

// on a dark slide: big numbers over the points to remember
function takeaways(th: Theme, items: Item[]): El[] {
  return across(items.length, 0.5, 2.6, 4).flatMap((b, i) => [
    rect({ x: b.x, y: b.y, w: b.w, h: 0.04 }, th.onDeep, 'rect', { alpha: 60 }),
    T(text([String(i + 1)], { x: b.x, y: b.y + 0.2, w: b.w, h: 1.2 }, 72, 40, { color: th.deepAccent, bold: true })),
    T(text([joined(items[i])], { x: b.x, y: b.y + 1.5, w: b.w, h: b.h - 1.6 }, 24, 14, { color: th.onDeep })),
  ]);
}

// each state as a chain of boxes: what the second adds is filled, what the first has and the second drops is faint
function change(th: Theme, cols: { heading: string; items: string[] }[]): El[] {
  return cols.slice(0, 2).flatMap((c, r) => {
    const other = cols[1 - r].items;
    const y = r ? 4.6 : 2.6;
    const pill = { x: BODY.x, y: y + 0.15, w: 1.9, h: 0.6 };
    const boxes = across(c.items.length, 0.55, y, 0.9, BODY.x + 2.3, Math.min(BODY.w - 2.3, c.items.length * 2.2));
    return [
      rect(pill, r ? th.accent : th.soft, 'rect', { round: true }),
      T(text([c.heading], pill, 20, 12, { color: r ? th.onAccent : th.ink, bold: true, align: 'center', middle: true })),
      ...boxes.flatMap((b, i) => {
        const odd = !other.includes(c.items[i]);
        return [
          ...(i ? [line([boxes[i - 1].x + boxes[i - 1].w + 0.05, b.y + b.h / 2], [b.x - 0.05, b.y + b.h / 2], th.accent, 2.5, { arrow: true })] : []),
          odd && r ? rect(b, th.accent, 'rect', { round: true }) : rect(b, th.card, 'rect', { line: th.line, round: true, ...(odd && { alpha: 50 }) }),
          T(text([c.items[i]], { x: b.x + 0.1, y: b.y, w: b.w - 0.2, h: b.h }, 22, 12, { color: odd && r ? th.onAccent : odd ? th.body : th.ink, bold: true, align: 'center', middle: true })),
        ];
      }),
    ];
  });
}

// two circles that overlap: the first thing, what both share (in the middle), the second thing
function venn(th: Theme, cols: { heading: string; items: string[] }[]): El[] {
  const d = 4.4;
  const [lx, rx] = [SLIDE_W / 2 - 1.4, SLIDE_W / 2 + 1.4];
  const y = BODY.y + 0.1;
  const part = (c: { heading: string; items: string[] }, x: number, w: number, shared = false) => [
    T(text([c.heading], { x: x - w / 2, y: 3.3, w, h: 0.55 }, shared ? 16 : 26, 12, { color: shared ? th.body : th.ink, bold: true, align: 'center', middle: true })),
    T(text(c.items.slice(0, 3), { x: x - w / 2, y: 3.9, w, h: 1.6 }, 17, 10, { color: th.ink, align: 'center' })),
  ];
  return [
    rect({ x: lx - d / 2, y, w: d, h: d }, th.accent2, 'ellipse', { alpha: 82, line: th.accent2 }),
    rect({ x: rx - d / 2, y, w: d, h: d }, th.accent, 'ellipse', { alpha: 82, line: th.accent }),
    ...part(cols[0], lx - 1.15, 2.2),
    ...part(cols[1], SLIDE_W / 2, 1.5, true),
    ...part(cols[2], rx + 1.15, 2.2),
  ];
}

// A source's own figure (studio.ts illustrate), not a drawn picture: shown whole, as a cut edge loses its labels.
const isFigure = (scene?: string) => /^\s*(source|page):/i.test(scene ?? '');

// a picture over each item; a box of the soft colour where one was not drawn
function pictures(th: Theme, items: Item[], keys: boolean[], pic: (k: number) => Buffer | null, whole: (k: number) => boolean): El[] {
  const cols = across(items.length, 0.35);
  return items.flatMap((x, i) => {
    const b = cols[i];
    const ph = Math.min((b.w * 3) / 4, 3.2);
    const box = { x: b.x, y: BODY.y + 0.2, w: b.w, h: ph };
    const p = pic(i);
    return [
      p ? { k: 'image' as const, box, data: p, whole: whole(i) } : rect(box, th.soft, 'rect', { round: true }),
      ...(keys[i] ? [rect({ x: box.x, y: box.y + ph + 0.04, w: box.w, h: 0.06 }, th.accent)] : []),
      ...itemEls(th, x, { x: b.x, y: box.y + ph + 0.18, w: b.w, h: BODY.y + BODY.h - box.y - ph - 0.18 }, 22),
    ];
  });
}

// the body's shapes moved into one side, to leave the other for a picture
const ROOM = 5.3;
function squeeze(els: El[], flip: boolean): El[] {
  const k = (BODY.w - ROOM) / BODY.w;
  const x = (v: number) => BODY.x + (v - BODY.x) * k + (flip ? ROOM : 0);
  const box = (b: Box) => ({ ...b, x: x(b.x), w: b.w * k });
  return els.map((e) => {
    if (e.k === 'text') return T(text(e.t.lines.map((p) => p.join(' ')), box(e.t.box), e.t.size, Math.min(e.t.size, 12), { color: e.t.color, bold: e.t.bold, align: e.t.align, bullet: e.t.bullet }));
    if (e.k === 'line') return { ...e, a: [x(e.a[0]), e.a[1]], b: [x(e.b[0]), e.b[1]] };
    if (e.k === 'table') return e;
    return { ...e, box: box(e.box) };
  });
}

// The cover, then one slide for each of the deck's: its own layout, or cards for 2 to 4 short bullets, a list for more,
// a section divider for none. picture(slide, k): a slide's drawn picture (k: a pictures slide's other items'), if any.
export type Pictures = (slide: number, k: number) => Buffer | null;
export function layoutDeck(deck: Deck, picture: Pictures = () => null): SlideLayout[] {
  const raw = deck.slides;
  deck = deckAsText(deck);
  const th = LOOK_COLOURS[deckLook(deck)];
  let section = 0;
  const coverIcons = (deck.icons?.length ? deck.icons : deck.slides.map((s) => s.icon)).filter((x): x is string => !!x && !!ICONS[x]);
  const cover: SlideLayout = {
    bg: th.deep,
    notes: '',
    els: [
      rect({ x: 9.2, y: 1.2, w: 3.4, h: 3.4 }, th.deepAccent, 'ellipse'),
      rect({ x: 8.3, y: 4.6, w: 1.6, h: 1.6 }, th.onDeep, 'ellipse', { alpha: 88 }),
      rect({ x: 11.1, y: 4.9, w: 1.3, h: 1.3 }, th.onDeep, 'ellipse', { alpha: 88 }),
      ...coverIcons.slice(0, 3).map((name, k): El => ({ k: 'icon', box: [{ x: 10.15, y: 2.15, w: 1.5, h: 1.5 }, { x: 8.75, y: 5.05, w: 0.7, h: 0.7 }, { x: 11.42, y: 5.22, w: 0.66, h: 0.66 }][k], name, color: k ? th.deepAccent : th.deep })),
      T(text([deck.title], { x: 0.8, y: 1.6, w: 7.3, h: 2.9 }, 54, 32, { color: th.onDeep, bold: true, middle: true })),
      ...(deck.subtitle ? [T(text([deck.subtitle], { x: 0.8, y: 4.7, w: 7.3, h: 1.1 }, 22, 16, { color: th.onDeep }))] : []),
      rect({ x: 0.8, y: 6.0, w: 1.1, h: 0.08 }, th.deepAccent),
    ],
  };
  return [
    cover,
    ...deck.slides.map((s, i): SlideLayout => {
      const b = s.body;
      const flip = i % 2 === 1; // as the HTML slides (slide n = i + 1, flipped when even): the side a picture or the notes go
      const rb = raw[i].body; // ==…== is gone from the text by now: what is highlighted is read here
      const keys =
        rb?.k === 'items' ? rb.items.map(isKey)
        : rb?.k === 'columns' ? rb.cols.map((c) => /==/.test(c.heading))
        : rb?.k === 'table' ? rb.rows.map((r) => r.some((c) => /==/.test(c)))
        : rb?.k === 'steps' ? rb.items.map((x) => /==/.test(x))
        : [];
      // shortcut: the callout boxes go in the .pptx's notes, not on its slide; draw them if people miss them in PowerPoint
      const notes = [s.notes, ...(s.callouts ?? []).map((c) => `${c.k[0].toUpperCase()}${c.k.slice(1)}: ${c.text}`)].filter(Boolean).join('\n');
      const pic = s.picture ? picture(i, 0) : null;
      const whole = isFigure(s.image);
      const dark = (els: El[]): SlideLayout => ({ bg: th.deep, notes, els });
      const page = (els: El[]): SlideLayout => ({ bg: th.bg, notes, els });
      if (s.layout === 'picture' && pic && whole)
        return dark([
          { k: 'image', box: { x: 0, y: 0, w: SLIDE_W, h: 5.1 }, data: pic, whole },
          T(text([s.title.toUpperCase()], { x: 0.8, y: 5.3, w: 11.7, h: 0.4 }, 14, 12, { color: th.onDeep, bold: true })),
          T(text([s.bullets[0] ?? ''], { x: 0.8, y: 5.7, w: 11.7, h: 1.5 }, 32, 20, { color: th.onDeep, bold: true })),
        ]);
      if (s.layout === 'picture' && pic)
        return dark([
          { k: 'image', box: { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H }, data: pic },
          rect({ x: 0, y: 4.4, w: SLIDE_W, h: 3.1 }, '000000', 'rect', { alpha: 35 }),
          T(text([s.title.toUpperCase()], { x: 0.8, y: 4.7, w: 11.7, h: 0.4 }, 14, 12, { color: 'FFFFFF', bold: true })),
          T(text([s.bullets[0] ?? ''], { x: 0.8, y: 5.15, w: 11.7, h: 1.6 }, 40, 24, { color: 'FFFFFF', bold: true })),
        ]);
      if (!b && !s.bullets.length && /\?\s*$/.test(s.title))
        return dark([
          ...(pic ? [{ k: 'image' as const, box: { x: flip ? 0.8 : 7.6, y: 1.9, w: 4.9, h: 3.7 }, data: pic, whole }] : []),
          T(text([s.title], pic ? { x: flip ? 6.1 : 0.8, y: 1.2, w: 6.3, h: 5 } : { x: 1.2, y: 1.2, w: 10.9, h: 5 }, 48, 28, { color: th.onDeep, bold: true, align: pic ? 'left' : 'center', middle: true })),
        ]);
      if (!b && !s.bullets.length) {
        section++;
        return dark([
          T(text([String(section).padStart(2, '0')], { x: 0.8, y: 1.6, w: 4.2, h: 3.4 }, 200, 96, { color: th.deepAccent, bold: true, middle: true })),
          T(text([s.title], { x: 5.2, y: 1.6, w: 7.4, h: 3.4 }, 48, 28, { color: th.onDeep, bold: true, middle: true })),
        ]);
      }
      if (s.layout === 'split' && b?.k === 'items') {
        const [big, ...rest] = b.items;
        const block = { x: flip ? SLIDE_W * 0.58 : 0, y: 0, w: SLIDE_W * 0.42, h: SLIDE_H };
        const tx = flip ? 0.8 : block.w + 0.8;
        return page([
          rect(block, th.accent),
          T(text([big.head], { x: block.x + 0.6, y: 1.4, w: block.w - 1.2, h: 2.8 }, 160, 48, { color: th.onAccent, bold: true, middle: true })),
          T(text([big.text], { x: block.x + 0.6, y: 4.4, w: block.w - 1.2, h: 1.2 }, 28, 16, { color: th.onAccent, bold: true })),
          T(text([s.title], { x: tx, y: 1.2, w: SLIDE_W * 0.58 - 1.6, h: 2 }, 40, 24, { color: th.ink, bold: true, middle: true })),
          T(text(rest.map(joined), { x: tx, y: 3.4, w: SLIDE_W * 0.58 - 1.6, h: 3.2 }, 24, 14, { color: th.body })),
        ]);
      }
      if (pic && s.bullets.length === 1 && !b) {
        const half = { x: flip ? SLIDE_W * 0.53 : 0, y: 0, w: SLIDE_W * 0.47, h: SLIDE_H };
        const tx = flip ? 0.8 : half.w + 0.7;
        return page([
          { k: 'image', box: half, data: pic, whole },
          T(text([s.title.toUpperCase()], { x: tx, y: 2, w: SLIDE_W * 0.53 - 1.5, h: 0.4 }, 14, 11, { color: th.accent, bold: true })),
          T(text([s.bullets[0]], { x: tx, y: 2.5, w: SLIDE_W * 0.53 - 1.5, h: 3.2 }, 40, 22, { color: th.ink, bold: true })),
        ]);
      }
      const it = b?.k === 'items' ? b.items : [];
      const short = s.bullets.length >= 2 && s.bullets.length <= 4 && s.bullets.every((x) => x.length <= 110);
      const content: El[] =
        s.layout === 'pictures' ? pictures(th, it, keys, (k) => (k ? (s.more?.[k - 1] ? picture(i, k) : null) : pic), (k) => isFigure(k ? s.images?.[k - 1] : s.image))
        : s.layout === 'agenda' ? cards(th, it, keys, { numbered: true })
        : s.layout === 'icons' ? cards(th, it, keys, { cols: it.length === 4 ? 2 : Math.min(3, it.length) })
        : s.layout === 'timeline' ? timeline(th, it, keys)
        : s.layout === 'roadmap' ? roadmap(th, it, keys)
        : s.layout === 'cycle' ? cycle(th, it, keys)
        : s.layout === 'stack' ? stack(th, it, keys)
        : s.layout === 'hub' && b?.k === 'items' ? hub(th, b.root ?? '', it, keys, s.icon)
        : s.layout === 'tree' && b?.k === 'items' ? tree(th, b.root ?? '', it, keys)
        : s.layout === 'matrix' ? matrix(th, it, keys)
        : s.layout === 'chart' ? chart(th, it, keys)
        : s.layout === 'parts' ? parts(th, it, keys)
        : s.layout === 'bento' ? bento(th, it, keys)
        : s.layout === 'quiz' && b?.k === 'items' ? quiz(th, it, b.code, flip)
        : s.layout === 'takeaways' ? takeaways(th, it)
        : b?.k === 'items' ? cards(th, it, keys, { cols: Math.min(3, it.length) })
        : b?.k === 'columns' && s.layout === 'change' ? change(th, b.cols)
        : b?.k === 'columns' && s.layout === 'venn' && b.cols.length === 3 ? venn(th, b.cols)
        : b?.k === 'steps' ? steps(th, b.items, keys)
        : b?.k === 'quote' ? quote(th, b)
        : b?.k === 'stats' ? stats(th, b.items)
        : b?.k === 'columns' ? columns(th, b.cols, keys)
        : b?.k === 'table' ? table(th, b.rows, keys)
        : b?.k === 'code' ? code(th, b.text, b.notes, flip)
        : s.bullets.length === 1 ? [T(text(s.bullets, BODY, 44, 24, { color: th.ink, bold: true, middle: true }))]
        : short ? cards(th, s.bullets.map((x) => ({ head: '', text: x })), [], { numbered: true })
        : [T(text(s.bullets, BODY, 26, 20, { color: th.body, bullet: true }))];
      if (s.layout === 'takeaways') return dark([...frame(th, s, i + 2, deck.title, th.onDeep, th.deepAccent, th.onDeep), ...content]);
      // a picture beside what leaves room for it (the HTML slides put it beside any list; here not beside the layouts)
      const side = pic && !s.layout && (!b || ['steps', 'quote', 'stats'].includes(b.k));
      if (!side) return page([...frame(th, s, i + 2, deck.title), ...content]);
      return page([...frame(th, s, i + 2, deck.title), ...squeeze(content, flip), { k: 'image', box: { x: flip ? BODY.x : BODY.x + BODY.w - (ROOM - 0.4), y: BODY.y + 0.4, w: ROOM - 0.4, h: (ROOM - 0.4) * 0.75 }, data: pic, whole }]);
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
  c.font = fontOf(t.size, t.bold, t.mono);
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

// A picture cut to the box's shape and filling it (as CSS object-fit: cover), or `whole` on white (contain), at most
// 1600 px wide.
async function cover({ data, box, whole }: Extract<El, { k: 'image' }>) {
  const img = await loadImage(data);
  const w = Math.min(1600, Math.round(box.w * 120));
  const h = Math.round((w * box.h) / box.w);
  const canvas = createCanvas(w, h);
  const s = Math[whole ? 'min' : 'max'](w / img.width, h / img.height);
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  if (whole) c.fillRect(0, 0, w, h);
  c.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
  return canvas;
}

const ROUND = 0.12; // inches: a rounded card's corner

// One slide as a 1280 x 720 PNG.
export async function slidePng(slide: SlideLayout) {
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
      c.beginPath();
      if (e.k === 'ellipse') c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
      else if (e.round) c.roundRect(x, y, w, h, ROUND * 72);
      else c.rect(x, y, w, h);
      c.globalAlpha = 1 - (e.alpha ?? 0) / 100;
      c.fillStyle = hex(e.fill);
      c.fill();
      c.globalAlpha = 1;
      if (e.line) Object.assign(c, { strokeStyle: hex(e.line), lineWidth: 1.5 }), c.stroke();
    } else if (e.k === 'line') {
      const [x1, y1, x2, y2] = [...e.a, ...e.b].map((v) => v * 72);
      Object.assign(c, { strokeStyle: hex(e.color), lineWidth: e.w, lineCap: e.dash ? 'butt' : 'round' });
      c.setLineDash(e.dash ? [e.w * 3, e.w * 2.5] : []);
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
      c.setLineDash([]);
      if (e.arrow) {
        const a = Math.atan2(y2 - y1, x2 - x1);
        const s = 4 + e.w * 2;
        c.fillStyle = hex(e.color);
        c.beginPath();
        c.moveTo(x2, y2);
        c.lineTo(x2 - s * Math.cos(a - 0.45), y2 - s * Math.sin(a - 0.45));
        c.lineTo(x2 - s * Math.cos(a + 0.45), y2 - s * Math.sin(a + 0.45));
        c.fill();
      }
    } else if (e.k === 'text') drawText(c, e.t);
    else if (e.k === 'icon') drawIcon(c, e.name, e.box.x * 72, e.box.y * 72, e.box.w * 72, e.color);
    else if (e.k === 'image') c.drawImage(await cover(e), ...pt(e.box));
    else {
      let y = e.box.y;
      e.rowH.forEach((h, i) => {
        c.fillStyle = hex(e.fills[i]);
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

export async function deckPptx(deck: Deck, picture?: Pictures) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'WIDE16x9', width: SLIDE_W, height: SLIDE_H });
  pptx.layout = 'WIDE16x9';
  pptx.title = deck.title;
  const round = (n: number) => Math.round(n * 10) / 10;
  for (const l of layoutDeck(deck, picture)) {
    const slide = pptx.addSlide();
    slide.background = { color: l.bg };
    for (const e of l.els) {
      if (e.k === 'rect' || e.k === 'ellipse')
        slide.addShape(e.k === 'ellipse' ? pptx.ShapeType.ellipse : e.round ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
          ...e.box,
          fill: { color: e.fill, transparency: e.alpha ?? 0 },
          line: e.line ? { color: e.line, width: 1.5 } : { type: 'none' },
          ...(e.round && { rectRadius: ROUND }),
        });
      else if (e.k === 'line') {
        const [[x1, y1], [x2, y2]] = [e.a, e.b];
        slide.addShape(pptx.ShapeType.line, {
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          w: Math.abs(x2 - x1),
          h: Math.abs(y2 - y1),
          flipH: x2 < x1,
          flipV: y2 < y1,
          line: { color: e.color, width: e.w, dashType: e.dash ? 'dash' : 'solid', ...(e.arrow && { endArrowType: 'triangle' as const }) },
        });
      } else if (e.k === 'icon') slide.addImage({ data: iconPng(e.name, e.color), ...e.box });
      else if (e.k === 'image') slide.addImage({ data: `image/jpeg;base64,${(await cover(e)).toBuffer('image/jpeg', 88).toString('base64')}`, ...e.box });
      else if (e.k === 'text') {
        const t = e.t;
        // Each paragraph is wrapped by PowerPoint itself: a slide stays easy to edit there, and the width the layout
        // wrapped at (SAFE) leaves room for its own measuring. Margin 0 and no autofit: the sizes and boxes are the layout's.
        slide.addText(
          t.lines.map((p) => ({ text: p.join(' '), options: { breakLine: true, paraSpaceAfter: round(t.size * GAP), ...(t.bullet && { bullet: { indent: INDENT } }) } })),
          { ...t.box, fontFace: t.mono ? MONO : FONT, fontSize: t.size, bold: t.bold, color: t.color, align: t.align, valign: 'top', margin: 0, fit: 'none', lineSpacing: round(t.size * LINE) },
        );
      } else
        slide.addTable(
          e.cells.map((r, i) => r.map((t) => ({ text: t.lines[0].join(' '), options: { bold: t.bold, color: t.color, fill: { color: e.fills[i] } } }))),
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
