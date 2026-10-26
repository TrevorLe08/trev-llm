import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import pptxgen from 'pptxgenjs';

// pptxgenjs's types describe the CommonJS build (the class under .default); Node loads its ES build, where the import is the class.
const PptxGenJS = pptxgen as unknown as typeof pptxgen.default;

// A Studio slide deck as a .pptx and as preview images. One layout decides where everything goes and how big the text is
// (measured with the same font the .pptx names). The preview images draw exactly that, line breaks included; the .pptx
// has the same boxes and sizes and lets PowerPoint break the lines. Lengths are inches in the layout, points for text.
export interface Deck {
  title: string;
  slides: { title: string; bullets: string[]; notes: string }[];
}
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
}
export interface SlideLayout {
  title: Text;
  bullets: Text | null; // the title slide has none
  notes: string;
}

export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;
export const PREVIEW = { w: 1280, h: 720 };
const FONT = 'Arial'; // has the Vietnamese letters
const ACCENT = '2563EB';
const INK = '111827';
const BODY = '374151';
const BAR = 0.3; // width of the accent bar at the left edge
const LINE = 1.2; // line height, times the font size
const GAP = 0.45; // space between bullets, times the font size
const INDENT = 22; // pt from a bullet to its text
const SAFE = 0.96; // lines are wrapped a little short of the box: another renderer may measure a little wider

const BOXES = {
  coverTitle: { x: 0.9, y: 2.3, w: 11.5, h: 2.6 },
  title: { x: 0.9, y: 0.5, w: 11.5, h: 1.45 },
  bullets: { x: 0.9, y: 2.2, w: 11.5, h: 4.6 },
};

const ctx = createCanvas(1, 1).getContext('2d');

// The words of `text` in lines no wider than `width` pt at this size (a word wider than that is broken).
function wrap(text: string, size: number, bold: boolean, width: number) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const ch of word) {
      if (line && ctx.measureText(line + ch).width > width) lines.push(line), (line = '');
      line += ch;
    }
  }
  return line || !lines.length ? [...lines, line] : lines;
}

const height = (lines: string[][], size: number) => lines.reduce((n, l) => n + l.length * size * LINE, 0) + Math.max(0, lines.length - 1) * size * GAP;

// The biggest size from `from` down to `min` (steps of `step`) at which the paragraphs fit the box; at the smallest, lines
// that still do not fit are cut and the last one ends with "…".
function fit(paragraphs: string[], box: Box, from: number, min: number, step: number, bold: boolean, indent = 0): Text {
  let size = from;
  let lines: string[][];
  for (;;) {
    lines = paragraphs.map((p) => wrap(p, size, bold, box.w * 72 * SAFE - indent));
    if (height(lines, size) <= box.h * 72 || size - step < min) break;
    size -= step;
  }
  while (height(lines, size) > box.h * 72 && lines.some((l) => l.length)) {
    const last = lines.findLast((l) => l.length)!;
    last.pop();
    if (!last.length) lines = lines.filter((l) => l !== last);
    else last[last.length - 1] = last.at(-1)!.replace(/\s*\S?$/, '') + '…';
  }
  return { box, size, bold, lines };
}

// The title slide, then one for each slide of the deck.
export function layoutDeck(deck: Deck): SlideLayout[] {
  return [
    { title: fit([deck.title], BOXES.coverTitle, 48, 28, 2, true), bullets: null, notes: '' },
    ...deck.slides.map((s) => ({
      title: fit([s.title], BOXES.title, 40, 24, 2, true),
      bullets: fit(s.bullets, BOXES.bullets, 24, 14, 1, false, INDENT),
      notes: s.notes,
    })),
  ];
}

// ---------- preview image ----------

const px = (c: SKRSContext2D, hex: string) => (c.fillStyle = `#${hex}`);

// One slide as a 1280 x 720 PNG.
export function slidePng(slide: SlideLayout) {
  const canvas = createCanvas(PREVIEW.w, PREVIEW.h);
  const c = canvas.getContext('2d');
  c.scale(PREVIEW.w / (SLIDE_W * 72), PREVIEW.w / (SLIDE_W * 72)); // from here on: points
  px(c, 'FFFFFF');
  c.fillRect(0, 0, SLIDE_W * 72, SLIDE_H * 72);
  px(c, ACCENT);
  c.fillRect(0, 0, BAR * 72, SLIDE_H * 72);
  c.textBaseline = 'alphabetic';
  const draw = (t: Text, color: string, indent = 0) => {
    c.font = `${t.bold ? 'bold ' : ''}${t.size}px ${FONT}`;
    px(c, color);
    let y = t.box.y * 72;
    for (const para of t.lines) {
      para.forEach((line, i) => {
        if (indent && i === 0) c.fillText('•', t.box.x * 72, y + t.size * LINE * 0.8);
        c.fillText(line, t.box.x * 72 + indent, y + t.size * LINE * (i + 0.8));
      });
      y += para.length * t.size * LINE + t.size * GAP;
    }
  };
  draw(slide.title, INK);
  if (slide.bullets) draw(slide.bullets, BODY, INDENT);
  return canvas.toBuffer('image/png');
}

// ---------- .pptx ----------

export async function deckPptx(deck: Deck) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'WIDE16x9', width: SLIDE_W, height: SLIDE_H });
  pptx.layout = 'WIDE16x9';
  pptx.title = deck.title;
  for (const l of layoutDeck(deck)) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: BAR, h: SLIDE_H, fill: { color: ACCENT }, line: { color: ACCENT, width: 0 } });
    // margin 0 and no autofit: the box is the text area, and the sizes are the layout's
    const base = (t: Text, color: string) => ({ ...t.box, fontFace: FONT, fontSize: t.size, bold: t.bold, color, valign: 'top' as const, margin: 0, fit: 'none' as const, lineSpacing: Math.round(t.size * LINE * 10) / 10 });
    // Each title and bullet is one paragraph, wrapped by PowerPoint itself: a slide stays easy to edit there, and the width
    // the layout wrapped at (SAFE) leaves room for its own measuring. Only the sizes and boxes are the layout's.
    slide.addText(l.title.lines[0].join(' '), base(l.title, INK));
    if (l.bullets) slide.addText(l.bullets.lines.map((p) => ({ text: p.join(' '), options: { bullet: { indent: INDENT }, paraSpaceAfter: Math.round(l.bullets!.size * GAP * 10) / 10 } })), base(l.bullets, BODY));
    if (l.notes) slide.addNotes(l.notes);
  }
  return (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
}

// A file name for a download from the title: Vietnamese letters kept, characters a file name cannot have removed.
export const fileName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'slides'}.${ext}`;
// Content-Disposition for it: an ASCII name for old clients, the real one as filename* (RFC 5987).
export const attachment = (name: string) => `attachment; filename="${name.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w. -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;
