import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { strToU8, zipSync } from 'fflate';
import { marked, type Tokens } from 'marked';
import PDFDocument from 'pdfkit';
import pptxgen from 'pptxgenjs';
import { dataDir } from '../core/config.ts';
import { OFFICE_MIME, TEXT_EXT } from '../core/documents.ts';
import { mathToText } from './latex-text.ts';
import { deckPptx, ICON_NAMES, LAYOUTS, LOOKS, lookName, type Body, type Deck, type DeckSlide, type Item, type Layout } from './slides.ts';
import { renderHtmlDeck } from './video-render.ts';

const PptxGenJS = pptxgen as unknown as typeof pptxgen.default;

// The AI writes Markdown; this builds the real .docx / .pdf / .xlsx / .pptx from it. A message thrown here goes to the model: it says how to fix the input.
const MAX_SLIDES = 60;
const MAX_BULLETS = 6; // per slide, then the list goes on on the next
const MAX_CELLS = 50_000;
const MAX_CELL = 32_767; // characters in one Excel cell; more and Excel repairs the file

// ---------- Markdown, flattened ----------

type Tk = Tokens.Generic;
interface Run {
  t: string; // '\n' is a line break
  b?: boolean;
  i?: boolean;
  s?: boolean;
  code?: boolean;
  href?: string;
  img?: string; // a picture's address; t is its alt text, which formats without pictures show
}

// A picture put in a document is a file of the app (/api/uploads/<id>): its bytes and size in pixels. PNG and JPEG
// only, which Word and pdfkit both draw; anything else (or a picture from the web) stays its alt text.
function picture(src: string | undefined) {
  const id = /^\/api\/uploads\/([\w-]+)$/.exec(src ?? '')?.[1];
  if (!id) return null;
  let b: Buffer;
  try {
    b = readFileSync(join(dataDir(), 'uploads', id));
  } catch {
    return null;
  }
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { bytes: b, type: 'png' as const, w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i < b.length; ) {
    if (b[i] !== 0xff) return null;
    while (i < b.length && b[i] === 0xff) i++;
    if (i >= b.length) return null;
    const m = b[i++];
    if (m === 0xd9 || m === 0xda) return null; // EOI or SOS before SOF
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) continue; // standalone markers
    if (i + 1 >= b.length) return null;
    const len = b.readUInt16BE(i);
    if (len < 2 || i + len > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (len < 7) return null;
      return { bytes: b, type: 'jpg' as const, w: b.readUInt16BE(i + 5), h: b.readUInt16BE(i + 3) };
    }
    i += len;
  }
  return null;
}
// the size it is drawn at: as it is, or smaller to fit the page's width and a page's height
const fit = (p: { w: number; h: number }, maxW: number, maxH: number) => {
  const k = Math.min(1, maxW / p.w, maxH / p.h);
  return { width: Math.round(p.w * k), height: Math.round(p.h * k) };
};
// Every block knows how deep it sits in lists / quotes (lv); a list item is one block, its number kept for ordered lists.
type Block = { lv: number; q: boolean } & (
  | { k: 'h'; n: number; r: Run[] }
  | { k: 'p'; r: Run[] }
  | { k: 'li'; ord: number; n: number; r: Run[] } // ord: id of the numbered list, 0 for bullets
  | { k: 'table'; rows: Run[][][] } // rows[0] is the header
  | { k: 'code'; t: string }
  | { k: 'hr' }
);

function runs(tks: Tk[] = [], st: Omit<Run, 't'> = {}): Run[] {
  return tks.flatMap((k): Run[] => {
    if (k.type === 'strong') return runs(k.tokens, { ...st, b: true });
    if (k.type === 'em') return runs(k.tokens, { ...st, i: true });
    if (k.type === 'del') return runs(k.tokens, { ...st, s: true });
    if (k.type === 'link') return runs(k.tokens, { ...st, href: /^(https?|mailto):/i.test(k.href) ? k.href : undefined });
    if (k.type === 'codespan') return [{ ...st, t: k.text, code: true }];
    if (k.type === 'br' || (k.type === 'html' && /^<br\s*\/?>$/i.test(k.text))) return [{ ...st, t: '\n' }];
    if (k.type === 'image') return [{ ...st, t: k.text ?? '', img: k.href }];
    if (k.tokens) return runs(k.tokens, st);
    return [{ ...st, t: k.text ?? k.raw }]; // text, escapes, html, images (alt) and anything unknown: its own text
  });
}
const plain = (r: Run[]) => r.map((x) => x.t).join('');

let lists = 0; // numbered lists so far in the document being parsed: each restarts at its own number
function blocks(tks: Tk[], lv = 0, q = false): Block[] {
  const at = { lv, q };
  return tks.flatMap((t): Block[] => {
    switch (t.type) {
      case 'space':
      case 'def':
        return [];
      case 'heading':
        return [{ ...at, k: 'h', n: t.depth, r: runs(t.tokens) }];
      case 'hr':
        return [{ ...at, k: 'hr' }];
      case 'code':
        return [{ ...at, k: 'code', t: t.text }];
      case 'blockquote':
        return blocks(t.tokens as Tk[], lv + 1, true);
      case 'table':
        return [{ ...at, k: 'table', rows: [t.header, ...t.rows].map((row: Tk[]) => row.map((c) => runs(c.tokens))) }];
      case 'list': {
        const ord = t.ordered ? ++lists : 0;
        return t.items.flatMap((it: Tk, i: number): Block[] => {
          // a checklist item "- [ ] x": marked gives its box as a token of its own, which came out as a line "[ ]"
          const [head, ...rest] = (it.tokens as Tk[]).filter((k) => k.type !== 'checkbox');
          const text = head && (head.type === 'text' || head.type === 'paragraph');
          const box: Run[] = it.task ? [{ t: it.checked ? '☑ ' : '☐ ' }] : [];
          return [{ ...at, k: 'li', ord, n: (+t.start || 1) + i, r: [...box, ...(text ? runs(head.tokens ?? [head]) : [])] }, ...blocks(text ? rest : [head, ...rest].filter(Boolean), lv + 1, q)];
        });
      }
      default:
        return [{ ...at, k: 'p', r: runs(t.tokens ?? [t]) }];
    }
  });
}

// Before any format reads it: control characters out (a form feed in a quote copied from a PDF made Word and PowerPoint
// refuse the whole file; XML 1.0 has no place for them), and maths as text (latex-text.ts).
const prep = (md: string) => mathToText(md.replace(/[\f\v]/g, '\n').replace(/[\x00-\x08\x0e-\x1f\x7f￾￿]/g, ''));

// Blocks of a document; empty content is the model's mistake.
function parse(ext: string, md: string) {
  lists = 0;
  const bs = blocks(marked.lexer(prep(md)) as Tk[]);
  if (!bs.length) throw new Error(`${ext}: the content is empty; write the file as Markdown (headings, paragraphs, lists, tables)`);
  return bs;
}

// ---------- .docx ----------

// A formal document: Times New Roman 12pt, all black, justified, plain black table lines, A4 with Vietnamese office margins.
const FONT = 'Times New Roman';
const MONO = 'Courier New';
const LINE = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const HEAD = (pt: number, italics = false) => ({
  run: { font: FONT, size: pt * 2, bold: true, italics, color: '000000' },
  paragraph: { alignment: AlignmentType.LEFT, spacing: { before: 240, after: 120 }, keepNext: true },
});

function docxRun(x: Run, bold = false, italics = false) {
  if (x.t === '\n') return new TextRun({ break: 1 });
  const pic = x.img ? picture(x.img) : null;
  if (pic) return new ImageRun({ type: pic.type, data: pic.bytes, transformation: fit(pic, 600, 800), altText: { name: x.t || 'Picture', description: x.t, title: x.t } });
  const o = { text: x.t.replace(/\s*\n\s*/g, ' '), bold: x.b || bold, italics: x.i || italics, strike: x.s, font: x.code ? MONO : undefined };
  return x.href ? new ExternalHyperlink({ link: x.href, children: [new TextRun({ ...o, underline: {} })] }) : new TextRun(o);
}

function docxTable(rows: Run[][][]) {
  const cols = Math.max(...rows.map((r) => r.length));
  const lens = Array.from({ length: cols }, (_, c) => Math.min(40, Math.max(6, ...rows.map((r) => plain(r[c] ?? []).length))));
  const widths = lens.map((n) => Math.floor((9000 * n) / lens.reduce((a, b) => a + b, 0)));
  return new Table({
    width: { size: 9000, type: WidthType.DXA },
    columnWidths: widths,
    borders: { top: LINE, bottom: LINE, left: LINE, right: LINE, insideHorizontal: LINE, insideVertical: LINE },
    rows: rows.map(
      (r, i) =>
        new TableRow({
          tableHeader: i === 0,
          children: widths.map((w, c) => new TableCell({ width: { size: w, type: WidthType.DXA }, margins: { top: 40, bottom: 40, left: 100, right: 100 }, children: [new Paragraph({ alignment: i ? AlignmentType.LEFT : AlignmentType.CENTER, spacing: { after: 0 }, children: (r[c] ?? []).map((x) => docxRun(x, i === 0)) })] })),
        }),
    ),
  });
}

async function docx(md: string) {
  const bs = parse('docx', md);
  const levels = (ordered: boolean) =>
    Array.from({ length: 9 }, (_, level) => ({
      level,
      format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
      text: ordered ? `%${level + 1}.` : ['•', '◦', '▪'][level % 3],
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 360 + 360 * level, hanging: 360 } } },
    }));
  const heading = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
  const children = bs.flatMap((b, idx): (Paragraph | Table)[] => {
    const indent = b.lv ? { left: 720 * b.lv } : undefined;
    const runs = (r: Run[]) => r.map((x) => docxRun(x, false, b.q)); // a quote: indented italics
    switch (b.k) {
      case 'h':
        return [new Paragraph({ heading: idx === 0 && b.n === 1 ? HeadingLevel.TITLE : heading[Math.min(b.n, 3) - 1], children: b.r.map((x) => docxRun(x)) })];
      case 'li':
        return [new Paragraph({ numbering: { reference: b.ord ? 'ol' : 'ul', level: Math.min(b.lv, 8), instance: b.ord }, children: runs(b.r) })];
      case 'table':
        return [docxTable(b.rows), new Paragraph({})];
      case 'code':
        return b.t.split('\n').map((l) => new Paragraph({ alignment: AlignmentType.LEFT, indent: { left: 360 + 720 * b.lv }, spacing: { after: 0 }, children: [new TextRun({ text: l, font: MONO, size: 20 })] }));
      case 'hr':
        return [new Paragraph({ border: { bottom: LINE } })];
      default:
        return [new Paragraph({ indent, children: runs(b.r) })];
    }
  });
  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: FONT, size: 24, color: '000000' }, paragraph: { alignment: AlignmentType.JUSTIFIED, spacing: { after: 120, line: 312 } } },
        title: { ...HEAD(16), paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 240 } } },
        heading1: HEAD(14),
        heading2: HEAD(13),
        heading3: HEAD(12, true),
        hyperlink: { run: { color: '000000', underline: {} } },
      },
    },
    numbering: { config: [{ reference: 'ul', levels: levels(false) }, { reference: 'ol', levels: levels(true) }] },
    // A4; margins 2 cm, left 3 cm
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1701, right: 1134 } } }, children }],
  });
  return Packer.toBuffer(doc);
}

// ---------- .pdf ----------

// Noto Sans (OFL) comes from npm packages and is read from node_modules, not from the repo.
const need = createRequire(import.meta.url);
const FONTS = { r: 'noto-sans/400Regular/NotoSans_400Regular.ttf', b: 'noto-sans/700Bold/NotoSans_700Bold.ttf', i: 'noto-sans/400Regular_Italic/NotoSans_400Regular_Italic.ttf', bi: 'noto-sans/700Bold_Italic/NotoSans_700Bold_Italic.ttf', m: 'noto-sans-mono/400Regular/NotoSansMono_400Regular.ttf' };

// What Noto Sans lacks (maths symbols like ∀ ∧ →, Chinese, Japanese, Korean) comes from a font of the computer that has
// it; [file, the font's name inside a collection]. shortcut: with none of them, those characters show as empty boxes.
const FALLBACKS = (
  [
    ['C:/Windows/Fonts/seguisym.ttf'],
    ['C:/Windows/Fonts/cambria.ttc', 'CambriaMath'],
    ['C:/Windows/Fonts/msyh.ttc', 'MicrosoftYaHei'],
    ['C:/Windows/Fonts/YuGothR.ttc', 'YuGothic-Regular'],
    ['C:/Windows/Fonts/malgun.ttf'],
    ['/System/Library/Fonts/Apple Symbols.ttf'],
    ['/System/Library/Fonts/PingFang.ttc', 'PingFangSC-Regular'],
    ['/System/Library/Fonts/AppleSDGothicNeo.ttc', 'AppleSDGothicNeo-Regular'],
    ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'],
    ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'NotoSansCJKsc-Regular'],
  ] as [string, string?][]
).filter(([file]) => existsSync(file));
// pdfkit's own fontkit font, to ask which characters it has (pdfkit has no public way)
const glyphs = (doc: PDFKit.PDFDocument) => (doc as unknown as { _font: { font: { hasGlyphForCodePoint(c: number): boolean } } })._font.font;

function pdf(md: string) {
  const bs = parse('pdf', md);
  return new Promise<Buffer>((done, fail) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56 });
    const out: Buffer[] = [];
    doc.on('data', (c: Buffer) => out.push(c));
    doc.on('end', () => done(Buffer.concat(out)));
    doc.on('error', fail);
    for (const [k, p] of Object.entries(FONTS)) doc.registerFont(k, need.resolve(`@expo-google-fonts/${p}`));
    FALLBACKS.forEach(([file, name], i) => doc.registerFont(`f${i}`, file, name));
    const has = new Map<string, boolean>();
    const covers = (font: string, ch: string) => {
      const key = `${font}:${ch}`;
      if (!has.has(key)) has.set(key, glyphs(doc.font(font)).hasGlyphForCodePoint(ch.codePointAt(0)!));
      return has.get(key)!;
    };
    // a run cut where its font lacks a character, that part in the first fallback font that has it
    const withFallbacks = (v: Run & { font: string }) => {
      const parts: (Run & { font: string })[] = [];
      for (const ch of v.t) {
        const font = /\s/.test(ch) || covers(v.font, ch) ? v.font : (FALLBACKS.map((_, i) => `f${i}`).find((f) => covers(f, ch)) ?? v.font);
        const last = parts.at(-1);
        if (last?.font === font) last.t += ch;
        else parts.push({ ...v, t: ch, font });
      }
      return parts;
    };
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const room = (h: number) => doc.y + h > doc.page.height - doc.page.margins.bottom && doc.addPage();
    // A line of runs at x, y (continued text keeps the first call's width).
    const write = (r: Run[], x: number, y: number, w: number, size: number, o: { bold?: boolean; color?: string } = {}): void => {
      const br = r.findIndex((v) => v.t === '\n'); // pdfkit mangles a continued run that is only a line break: write each line on its own
      if (br >= 0) return write(r.slice(0, br), x, y, w, size, o), write(r.slice(br + 1), x, doc.y, w, size, o);
      const rs = r
        .filter((v) => v.t)
        .flatMap((v) => withFallbacks({ ...v, t: v.t.replace(/\s*\n\s*/g, ' '), font: v.code ? 'm' : `${v.b || o.bold ? 'b' : ''}${v.i ? 'i' : ''}` || 'r' })); // a soft break is a space
      rs.forEach((v, i) => {
        doc
          .font(v.font)
          .fontSize(v.code ? size * 0.9 : size)
          .fillColor(v.href ? '#1D4ED8' : (o.color ?? '#111827'));
        const opt = { continued: i < rs.length - 1, width: w, link: v.href ?? null, underline: !!v.href, strike: !!v.s }; // set every time: continued text keeps the last run's options
        if (i) doc.text(v.t, opt); // x and y only on the first run: undefined there would drop the options
        else doc.text(v.t, x, y, opt);
      });
    };
    const size = [22, 18, 15, 13];
    for (const b of bs) {
      const x = left + b.lv * 20;
      if (b.k === 'h') {
        room(size[Math.min(b.n, 4) - 1] * 3);
        write(b.r, x, doc.y + 6, width - b.lv * 20, size[Math.min(b.n, 4) - 1], { bold: true });
        doc.moveDown(0.4);
      } else if (b.k === 'li') {
        room(24);
        const y = doc.y;
        doc.font('r').fontSize(11).fillColor('#111827').text(b.ord ? `${b.n}.` : b.lv % 2 ? '–' : '•', x, y, { width: 14, align: 'right', lineBreak: false });
        write(b.r, x + 20, y, width - b.lv * 20 - 20, 11);
        doc.moveDown(0.2);
      } else if (b.k === 'p' && b.r.some((v) => picture(v.img))) {
        // pdfkit has no pictures inside a line: the text before a picture, the picture on a line of its own, the rest
        const w0 = width - b.lv * 20;
        let text: Run[] = [];
        const flush = () => {
          if (text.some((v) => v.t.trim())) room(24), write(text, x, doc.y, w0, 11, { color: b.q ? '#4B5563' : undefined }), doc.moveDown(0.3);
          text = [];
        };
        for (const v of b.r) {
          const pic = picture(v.img);
          if (!pic) {
            text.push(v);
            continue;
          }
          flush();
          const { width: w, height: h } = fit(pic, w0, 600);
          room(h);
          const y = doc.y;
          doc.image(pic.bytes, x, y, { width: w, height: h });
          doc.y = y + h;
          doc.moveDown(0.3);
        }
        flush();
        doc.moveDown(0.2);
      } else if (b.k === 'p') {
        room(24);
        write(b.r, x, doc.y, width - b.lv * 20, 11, { color: b.q ? '#4B5563' : undefined });
        doc.moveDown(0.5);
      } else if (b.k === 'code') {
        for (const l of b.t.split('\n')) {
          doc.font('m').fontSize(9);
          const h = doc.heightOfString(l || ' ', { width: width - 12 });
          room(h);
          doc.rect(left, doc.y, width, h).fill('#F3F4F6');
          write([{ t: l || ' ', code: true }], left + 6, doc.y, width - 12, 10); // 10 × 0.9: the 9pt of code
        }
        doc.moveDown(0.6);
      } else if (b.k === 'hr') {
        room(20);
        doc.moveTo(left, doc.y + 6).lineTo(left + width, doc.y + 6).strokeColor('#D1D5DB').stroke();
        doc.moveDown(1);
      } else {
        const cols = Math.max(...b.rows.map((r) => r.length));
        const lens = Array.from({ length: cols }, (_, c) => Math.min(40, Math.max(6, ...b.rows.map((r) => plain(r[c] ?? []).length))));
        const sum = lens.reduce((a, c) => a + c, 0);
        doc.moveDown(0.3);
        b.rows.forEach((row, ri) => {
          const ws = lens.map((n) => (width * n) / sum);
          doc.font(ri ? 'r' : 'b').fontSize(10);
          // shortcut: a row taller than a page is not split and runs off it; split cells across pages if long cells show up
          const h = Math.max(...ws.map((w, c) => doc.heightOfString(plain(row[c] ?? []) || ' ', { width: w - 8 }))) + 8;
          room(h);
          let cx = left;
          const y = doc.y;
          ws.forEach((w, c) => {
            doc.rect(cx, y, w, h).fillAndStroke(ri ? '#FFFFFF' : '#E5E7EB', '#9CA3AF');
            write(row[c] ?? [], cx + 4, y + 4, w - 8, 10, { bold: !ri });
            cx += w;
          });
          doc.y = y + h;
        });
        doc.moveDown(0.8);
      }
    }
    doc.end();
  });
}

// ---------- .xlsx ----------

const esc = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letters = (i: number): string => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';

// One cell: formula, number, percent (style 2), date (style 3) or text; the header row is always bold text.
function cell(ref: string, value: string, head: boolean, formula: boolean) {
  if (!value) return '';
  const v = value.slice(0, MAX_CELL);
  if (head) return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  if (formula) return `<c r="${ref}"><f>${esc(v.slice(1))}</f></c>`;
  // a leading 0 (phone, code) or more than 15 digits (an ID) stays text
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v)) return `<c r="${ref}"><v>${v}</v></c>`;
  if (/^-?\d+(\.\d+)?%$/.test(v)) return `<c r="${ref}" s="2"><v>${+(parseFloat(v) / 100).toFixed(10)}</v></c>`;
  const d = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v);
  const ms = d && Date.UTC(+d[1], +d[2] - 1, +d[3]);
  // before 1 March 1900 Excel counts a 29 February 1900 that never was, and before 1900 it has no dates: kept as text
  if (ms !== null && ms !== undefined && ms >= Date.UTC(1900, 2, 1) && new Date(ms).toISOString().startsWith(v)) return `<c r="${ref}" s="3"><v>${ms / 86400000 + 25569}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

function xlsx(md: string) {
  const sheets: { name: string; rows: string[][]; formulas: boolean[][] }[] = [];
  let title = '';
  for (const t of marked.lexer(prep(md)) as Tk[]) {
    if (t.type === 'heading') title = plain(runs(t.tokens));
    if (t.type !== 'table') continue;
    // a formula keeps its source text: `*` and `_` in it must not turn into emphasis; `\=` is text that starts with =
    // (a Studio export's cell, components/notebooks/StudyViews.tsx), so a pasted "=1+1" stays what was written
    const cells: Tk[][] = [t.header, ...t.rows];
    const formulas = cells.map((r) => r.map((c) => c.text.startsWith('='))); // c.text keeps the backslash of \=
    const rows = cells.map((r, y) => r.map((c, x) => (formulas[y][x] ? c.text : plain(runs(c.tokens))).trim()));
    let name = (title || `Sheet${sheets.length + 1}`).replace(/[[\]:*?/\\]|^'+|'+$/g, '').trim().slice(0, 31) || `Sheet${sheets.length + 1}`;
    // "History" is Excel's own: a sheet of that name makes it repair the file
    const base = name;
    for (let n = 2; sheets.some((s) => s.name.toLowerCase() === name.toLowerCase()) || name.toLowerCase() === 'history'; n++) name = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
    sheets.push({ name, rows, formulas });
    title = '';
  }
  if (!sheets.length) throw new Error('xlsx: put each sheet as a Markdown table under a "## Sheet name" heading (first row = column names, a cell starting with = is a formula)');
  if (sheets.reduce((n, s) => n + s.rows.reduce((m, r) => m + r.length, 0), 0) > MAX_CELLS) throw new Error(`xlsx: more than ${MAX_CELLS} cells; split the data into fewer rows or leave some columns out`);
  const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`)),
    '_rels/.rels': strToU8(xml(`<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)),
    'xl/workbook.xml': strToU8(xml(`<workbook xmlns="${NS}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`)),
    'xl/_rels/workbook.xml.rels': strToU8(xml(`<Relationships xmlns="${PKG}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`)),
    // cellXfs: 0 normal, 1 bold header, 2 percent (0.00%), 3 date
    'xl/styles.xml': strToU8(xml(`<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`)),
  };
  sheets.forEach(({ rows, formulas }, i) => {
    const cols = Math.max(...rows.map((r) => r.length));
    const wide = Array.from({ length: cols }, (_, c) => Math.min(50, Math.max(8, ...rows.map((r) => [...(r[c] ?? '')].length + 2))));
    const data = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(`${letters(x)}${y + 1}`, v, !y, formulas[y][x])).join('')}</row>`).join('');
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(xml(`<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${wide.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData></worksheet>`));
  });
  return Buffer.from(zipSync(files));
}

// ---------- .pptx ----------

const firstLine = (r: Run[]) => plain(r).split('\n')[0].trim();

// "- :icon: **head** text" as an item of a layout; each part may be left out.
function itemOf(r: Run[]): Item {
  const rs = [...r];
  const icon = !rs[0]?.code ? /^\s*:([a-z0-9-]{2,40}):\s*/.exec(rs[0]?.t ?? '') : null;
  if (icon) rs[0] = { ...rs[0], t: rs[0].t.slice(icon[0].length) };
  while (rs.length && !rs[0].t.trim()) rs.shift();
  const bold = rs.findIndex((x) => x.t.trim() && !x.b);
  const head = rs[0]?.b ? firstLine(rs.slice(0, bold < 0 ? rs.length : bold)) : '';
  const text = firstLine(head ? rs.slice(bold < 0 ? rs.length : bold) : rs).replace(/^[:–—-]\s*/, '');
  return { head, text, ...(icon && { icon: icon[1] }) };
}
const number = (x: string) => Number(/-?\d+(?:[.,]\d+)?/.exec(x)?.[0].replace(',', '.'));

// What each Layout: needs, as items (how many) or as columns; content that does not fit gets the layout it shows instead.
const ITEMS: Partial<Record<Layout, [number, number]>> = { agenda: [2, 6], icons: [3, 6], bento: [3, 5], takeaways: [2, 4], timeline: [3, 6], roadmap: [3, 6], stack: [3, 5], cycle: [3, 5], matrix: [4, 4], quiz: [2, 4], pictures: [2, 4], split: [1, 4], chart: [2, 8], parts: [2, 5] };
function layoutOf(want: Layout, bs: Block[], body: Body | undefined): { layout: Layout; body?: Body } | undefined {
  if (want === 'picture') return body ? undefined : { layout: want };
  if (want === 'change' || want === 'venn') return body?.k === 'columns' && body.cols.length === (want === 'venn' ? 3 : 2) ? { layout: want, body } : undefined;
  const code = bs[0]?.k === 'code' && want === 'quiz' ? bs[0].t.replace(/\s+$/, '') : undefined;
  const lis = (code ? bs.slice(1) : bs).filter((b): b is Extract<Block, { k: 'li' }> => b.k === 'li');
  if (lis.length !== (code ? bs.length - 1 : bs.length)) return;
  if (want === 'hub' || want === 'tree') {
    const kids = lis.filter((b) => b.lv === 1);
    if (lis[0]?.lv !== 0 || lis.slice(1).some((b) => b.lv !== 1) || kids.length < 2 || kids.length > 6) return;
    return { layout: want, body: { k: 'items', root: firstLine(lis[0].r), items: kids.map((b) => itemOf(b.r)) } };
  }
  const [min, max] = ITEMS[want] ?? [0, 0];
  const items = lis.filter((b) => b.lv === 0).map((b) => itemOf(b.r));
  if (items.length < min || items.length > max) return;
  if ((want === 'chart' || want === 'parts') && !items.every((x) => Number.isFinite(number(x.head)) && number(x.head) >= 0)) return; // "- **24 B** label"
  if (want === 'split' && !items[0].head) return;
  return { layout: want, body: { k: 'items', items, ...(code && { code }) } };
}

// A layout of its own when the slide's content asks for one (see FORMATS); none: bullets.
function bodyOf(bs: Block[]): Body | undefined {
  if (bs.length === 1 && bs[0].k === 'table') return { k: 'table', rows: bs[0].rows.map((r) => r.map((c) => plain(c).trim())) };
  if (bs[0]?.k === 'code' && bs.slice(1).every((b) => b.k === 'li' && b.lv === 0)) {
    const notes = bs.slice(1, 5).map((b) => itemOf((b as { r: Run[] }).r)); // code, then notes on it
    return { k: 'code', text: bs[0].t.replace(/\s+$/, ''), ...(notes.length && { notes }) };
  }
  if (bs.length && bs.every((b) => b.q && (b.k === 'p' || b.k === 'li'))) {
    const lines = bs.flatMap((b) => ('r' in b ? plain(b.r).split('\n') : [])).map((l) => l.trim()).filter((l) => l && !META.test(l)); // a Note: under the quote joins it
    const by = lines.length > 1 ? /^[—–-]\s*(.+)$/.exec(lines.at(-1)!) : null;
    return { k: 'quote', text: (by ? lines.slice(0, -1) : lines).join(' '), by: by?.[1] ?? '' };
  }
  const heads = bs.flatMap((b, i) => (b.k === 'h' ? [i] : []));
  if ((heads.length === 2 || heads.length === 3) && heads[0] === 0) {
    const cols = heads.map((h, i) => bs.slice(h, heads[i + 1])).map(([h, ...rest]) => ({ heading: firstLine((h as { r: Run[] }).r), items: rest.flatMap((b) => (b.k === 'li' || b.k === 'p' ? [firstLine(b.r)] : [])).filter(Boolean) }));
    if (cols.every((c) => c.items.length)) return { k: 'columns', cols };
  }
  if (!bs.length || !bs.every((b) => b.k === 'li' && b.lv === 0)) return;
  const items = bs as Extract<Block, { k: 'li' }>[];
  if (items.length >= 2 && items.length <= 6 && items.every((b) => b.ord)) return { k: 'steps', items: items.map((b) => firstLine(b.r)) };
  // "- **95%** of users": a bold number first
  if (items.length <= 4 && items.every((b) => b.r[0]?.b && /\d/.test(b.r[0].t) && b.r[0].t.trim().length <= 14))
    return { k: 'stats', items: items.map((b) => ({ value: b.r[0].t.trim(), label: firstLine(b.r.slice(1)).replace(/^[:–—-]\s*/, '') })) };
}

// The lines a slide's Markdown holds for the app rather than the screen: the speaker notes, its icon and picture, and
// boxes at its foot (a tip, a common mistake, a question to think about).
const META = /^(notes?|icon|image|layout|tip|warning|think):\s*(.*)$/i;
const CALLOUTS = 3;

// One slide from what follows its "## " heading: the META lines are taken out, every other line is a bullet.
function slideOf(title: string, raw: Block[]): DeckSlide {
  const s: DeckSlide = { title, bullets: [], notes: '' };
  const keep: Block[] = [];
  let want: Layout | undefined;
  // a Note: line written right under a table, with no blank line, is read by Markdown as one more row of it
  const bs = raw.flatMap((b): Block[] => {
    if (b.k !== 'table') return [b];
    const isMeta = (r: Run[][], i: number) => i > 0 && META.test(plain(r[0] ?? []).trim()) && r.slice(1).every((c) => !plain(c).trim());
    return [{ ...b, rows: b.rows.filter((r, i) => !isMeta(r, i)) }, ...b.rows.filter(isMeta).map((r): Block => ({ lv: 0, q: false, k: 'p', r: r[0] }))];
  });
  for (const b of bs) {
    const lines = b.k === 'h' || b.k === 'p' || b.k === 'li' ? plain(b.r).split('\n') : b.k === 'code' ? b.t.split('\n') : b.k === 'table' ? b.rows.map((r) => r.map(plain).join(' | ')) : [];
    let own = b.k === 'table';
    for (const [j, line] of lines.map((l) => l.trim()).filter(Boolean).entries()) {
      // "- Note: x" is a bullet, but a Note: line right under a bullet (no blank line) joins that item: it is still the notes
      const meta = b.k !== 'code' && (b.k !== 'li' || j > 0) ? META.exec(line) : null;
      const what = meta?.[1].toLowerCase() ?? '';
      const value = meta?.[2] ?? '';
      if (what === 'icon') s.icon = value.trim().toLowerCase();
      else if (what === 'image' && value.trim()) {
        if (!s.image) s.image = value.trim().slice(0, 600);
        else if ((s.images ??= []).length < 3) s.images.push(value.trim().slice(0, 600)); // the pictures layout: one for each item
      } else if (what === 'layout') want = value.trim().toLowerCase() as Layout;
      else if (what === 'tip' || what === 'warning' || what === 'think') {
        if (value.trim() && (s.callouts ??= []).length < CALLOUTS) s.callouts.push({ k: what, text: value.trim().slice(0, 200) });
      } else if (meta) s.notes = `${s.notes}${s.notes ? '\n' : ''}${value}`;
      else s.bullets.push(line), (own = true);
    }
    if (own) keep.push(b);
  }
  let body = bodyOf(keep);
  // hub and tree are nested lists, which are not a body of their own; a heading alone is not two columns
  const asked = want && (LAYOUTS as readonly string[]).includes(want) ? layoutOf(want, keep, body) : undefined;
  if (asked) body = asked.body;
  if (asked?.layout !== 'pictures') delete s.images;
  return { ...s, ...(asked && { layout: asked.layout }), ...(body && { body }) };
}

// Also used to preview a created deck (its slide images), so both read the Markdown the same way.
export function markdownDeck(md: string): Deck {
  // the maths is kept as LaTeX (layoutDeck and deckPptx make it text): held out of the Markdown parser, whose _ and *
  // would read parts of it as emphasis, and put back in the deck's strings after
  const maths: string[] = [];
  const deck = readDeck(md.replace(MATH, (m) => `${maths.push(m) - 1}`));
  return JSON.parse(JSON.stringify(deck), (_k, v: unknown) => (typeof v === 'string' ? v.replace(/(\d+)/g, (_, i: string) => maths[Number(i)]) : v));
}
const MATH = /\$\$[\s\S]+?\$\$|(?<![\\$\w])\$(?![\s$])[^$\n]+?(?<![\s\\])\$(?![\d$])/g;

function readDeck(md: string) {
  const deck: Deck = { title: '', slides: [] };
  const groups: { title: string; bs: Block[] }[] = [];
  for (const b of parse('pptx', md)) {
    if (b.k === 'h' && b.n === 1 && !deck.title) deck.title = plain(b.r).trim();
    else if (b.k === 'h' && b.n === 2) groups.push({ title: plain(b.r).trim() || '-', bs: [] });
    else if (groups.length) groups.at(-1)!.bs.push(b);
    else if (b.k === 'p')
      // before the first slide: the theme, and a line for the cover
      for (const t of plain(b.r).split('\n').map((l) => l.trim()).filter(Boolean)) {
        const theme = /^theme:\s*([\w-]+)/i.exec(t);
        const icons = /^icons:\s*(.+)$/i.exec(t);
        const look = /^style:\s*([\w-]+)/i.exec(t)?.[1].toLowerCase();
        if (look) deck.style = lookName(look);
        else if (theme) deck.theme = theme[1].toLowerCase();
        else if (icons) deck.icons = [...new Set(icons[1].toLowerCase().split(/[,\s]+/).filter((x) => /^[a-z0-9-]{2,40}$/.test(x)))].slice(0, 8);
        else deck.subtitle = deck.subtitle ? `${deck.subtitle} ${t}` : t;
      }
  }
  if (!groups.length) throw new Error('pptx: start every slide with a "## Slide title" heading, then "- " bullet lines; a line "Note: ..." is the speaker notes');
  if (groups.length > MAX_SLIDES) throw new Error(`pptx: ${groups.length} slides; the limit is ${MAX_SLIDES}, so merge or drop some`);
  // a list longer than 6 bullets (the 7x6 rule) goes on as many slides as it needs, "Title (1/2)", "Title (2/2)"
  deck.slides = groups.flatMap((g) => {
    const s = slideOf(g.title, g.bs);
    if (s.body || s.bullets.length <= MAX_BULLETS) return [s];
    const n = Math.ceil(s.bullets.length / MAX_BULLETS);
    const per = Math.ceil(s.bullets.length / n);
    return Array.from({ length: n }, (_, i) => ({ ...s, title: `${s.title} (${i + 1}/${n})`, bullets: s.bullets.slice(i * per, (i + 1) * per), notes: i ? '' : s.notes }));
  });
  if (deck.slides.length > MAX_SLIDES) throw new Error(`pptx: ${deck.slides.length} slides once long lists are split; the limit is ${MAX_SLIDES}, so merge or drop some`);
  deck.title ||= deck.slides[0].title;
  return deck;
}

export async function renderFile(ext: 'docx' | 'xlsx' | 'pptx' | 'pdf', markdown: string): Promise<Buffer> {
  if (ext === 'xlsx') return xlsx(markdown);
  if (ext === 'pptx') return deckPptx(markdownDeck(markdown));
  if (ext === 'docx') return docx(markdown);
  if (ext === 'pdf') return pdf(markdown);
  throw new Error(`.${ext as string} files cannot be created; use docx, xlsx, pptx or pdf`);
}

export async function renderHtmlDeckExport(format: 'pdf' | 'pptx', html: string, signal: AbortSignal): Promise<Buffer> {
  const { images, notes } = await renderHtmlDeck(html, signal);
  if (format === 'pdf') {
    return new Promise<Buffer>((done, fail) => {
      const doc = new PDFDocument({ size: [960, 540], margin: 0, autoFirstPage: false });
      const out: Buffer[] = [];
      doc.on('data', (c: Buffer) => out.push(c));
      doc.on('end', () => done(Buffer.concat(out)));
      doc.on('error', fail);
      for (const img of images) {
        doc.addPage({ size: [960, 540], margin: 0 });
        doc.image(img, 0, 0, { width: 960, height: 540 });
      }
      doc.end();
    });
  }
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'WIDE16x9', width: 13.333, height: 7.5 });
  pptx.layout = 'WIDE16x9';
  images.forEach((img, k) => {
    const slide = pptx.addSlide();
    slide.addImage({ data: `data:image/jpeg;base64,${img.toString('base64')}`, x: 0, y: 0, w: '100%', h: '100%' });
    if (notes[k]) slide.addNotes(notes[k]);
  });
  return Buffer.from((await pptx.write({ outputType: 'nodebuffer' })) as Uint8Array);
}

const MAX_CREATE = 500_000; // characters per file the AI creates

// How a deck is written, for create_file and for Studio's slides alike: both read it with markdownDeck.
export const SLIDES_FORMAT = `\`# Deck title\`, then optionally a subtitle line, \`Style: ${LOOKS.join('|')}\` (how the slides look) and \`Icons: name, name, …\` (4 to 8 lucide icon names on the subject, drawn faintly around the slides, e.g. for counting: dice-5, shuffle, hash, grid-3x3, layers); each \`## \` starts a slide. Under a slide: \`- \` bullets (2-4 short ones show as cards), or a numbered list (steps), or \`> quote\` (last line \`— who\`), or one table, or two \`### \` headings with bullets (two columns), or \`- **95%** label\` items (big numbers), or one fenced code block (shown as written), or one short sentence alone (a big statement). Or a \`Layout: name\` line under the slide picks a layout for its list: agenda (the parts of the talk, 2-6 items), timeline (dated events in order, 3-6, \`- **1998** what happened\`), roadmap (the stages of a journey, 3-6), cycle (steps that repeat, 3-5), stack (layers, the top one first, 3-5), hub (one \`- centre\` line and 2-6 indented \`  - **part** what it is\` lines under it), tree (the same, for a whole and its kinds), matrix (exactly 4 items: the quadrants of two criteria, top left, top right, bottom left, bottom right), chart (2-8 \`- **24** label\` items, real figures drawn as bars), parts (2-5 \`- **4 B** label\` items, the shares of one whole drawn as one bar), bento (3-5 items, the first the main one), icons (3-6 short examples), takeaways (2-4 points to remember), quiz (an optional code block, then 2-4 answers, the right one ending with ✓), split (a \`- **16 B** label\` item then 1-3 short lines: one figure and what it means), change (two ### columns, Before and After), venn (three ### columns: the first thing, what both share, the second thing), picture (one short sentence over its picture, which fills the slide), pictures (2-4 items, each with its own Image: line, in order). Items are \`- **head** text\`; \`- :lucide-name: **head** text\` gives one an icon; ==…== in an item draws it highlighted. A code block followed by 1-4 \`- **4** note\` lines shows the notes beside the code (a head that is a line number highlights that line). In a table, a cell starting with ✓ or ✗ shows as a good or a bad mark. A \`## \` with nothing under it is a section divider, or a big question when its title ends with "?". \`==word==\` highlights a key word or two in a title or a line. A \`Tip: …\`, \`Warning: …\` or \`Think: …\` line adds a box at the slide's foot (a hint, a common mistake, a question to think about): one short sentence, at most 2 a slide. Put a blank line before Note:, Tip: and the like after a table or a quote. \`Icon: name\` adds an icon by its title (a lucide name; PowerPoint draws only ${ICON_NAMES.join(', ')}); \`Note: …\` is the speaker notes. Maths goes in LaTeX between $…$ (never Unicode like x² or ⁄), so it is drawn properly. A good deck: the first slide gives the goal or the problem, the last concludes (key points, next step); one idea per slide; at most 6 bullets of about 7 words each (keywords, not sentences), the details in Note:.`;

// For the tools' descriptions: how the AI writes each format.
export const FORMATS =
  `.docx/.pdf/.xlsx/.pptx are built from Markdown content. docx/pdf: normal Markdown (headings, lists, tables, code). xlsx: each \`## Sheet name\` then a Markdown table, first row = column names, a cell starting with \`=\` is a formula. pptx: ${SLIDES_FORMAT}`;

// A file the AI wrote, as it is stored: text as is, Word/Excel/PowerPoint/PDF built from its Markdown.
export async function buildFile(name: string, content: string) {
  const ext = /\.(docx|xlsx|pptx|pdf)$/i.exec(name)?.[1].toLowerCase() as 'docx' | 'xlsx' | 'pptx' | 'pdf' | undefined;
  if (!ext && !TEXT_EXT.test(name)) throw new Error('Only text and code files (e.g. .md .txt .csv .json .html .py .ts) and .docx .xlsx .pptx .pdf files can be created');
  if (content.length > MAX_CREATE) throw new Error(`Too long: a created file holds up to ${MAX_CREATE / 1000}k characters`);
  if (!ext) return { bytes: Buffer.from(content), mime: 'text/plain' };
  return { bytes: await renderFile(ext, content), mime: ext === 'pdf' ? 'application/pdf' : OFFICE_MIME[ext] };
}
