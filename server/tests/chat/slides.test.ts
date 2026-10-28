import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { strFromU8, unzipSync } from 'fflate';
import { attachment, deckPptx, fileName, layoutDeck, slidePng, THEMES, type Deck, type SlideLayout } from '../../src/chat/slides.ts';

// Measures a line the way the layout does.
const ctx = createCanvas(1, 1).getContext('2d');
const width = (line: string, size: number, bold: boolean) => ((ctx.font = `${bold ? 'bold ' : ''}${size}px Arial`), ctx.measureText(line).width);
type T = { box: { w: number; h: number }; size: number; bold: boolean; lines: string[][]; bullet?: boolean };
const texts = (l: SlideLayout) => l.els.flatMap((e) => (e.k === 'text' ? [e.t as T] : e.k === 'table' ? (e.cells.flat() as T[]) : []));
const inside = (t: T) => {
  assert.ok(t.lines.flat().every((l) => width(l, t.size, t.bold) <= t.box.w * 72 - (t.bullet ? 22 : 0) + 0.01), `a line is wider than its box: ${t.lines}`);
  assert.ok(t.lines.reduce((n, p) => n + p.length, 0) * t.size * 1.2 <= t.box.h * 72 + 0.01, `the lines are taller than the box: ${t.lines}`);
};
const all = (d: Deck) => layoutDeck(d).flatMap(texts);

const LONG = 'có rất nhiều chữ để phải xuống dòng '.repeat(4);
const deck: Deck = {
  title: 'Bộ nhớ đệm',
  subtitle: 'Vì sao CPU cần cache',
  theme: 'ocean',
  slides: [
    { title: 'Phần một', bullets: [], notes: '' },
    { title: 'Cache là gì?', bullets: ['Nằm giữa CPU và RAM', 'Giảm thời gian chờ'], notes: '', icon: 'cpu' },
    { title: 'Một tiêu đề rất dài '.repeat(7).trim(), bullets: Array.from({ length: 6 }, (_, i) => `Điểm ${i} ${LONG}`.slice(0, 160)), notes: 'n' },
    { title: 'Các bước', bullets: ['a', 'b', 'c'], notes: '', body: { k: 'steps', items: ['Đọc', 'Tìm trong L1', `Tìm trong L2 ${LONG}`] } },
    { title: 'Số', bullets: ['x'], notes: '', body: { k: 'stats', items: [{ value: '95%', label: 'trúng cache' }, { value: '100 ns', label: LONG }] } },
    { title: 'Trích', bullets: ['x'], notes: '', body: { k: 'quote', text: LONG.repeat(3), by: 'Ai đó' } },
    { title: 'So sánh', bullets: ['x'], notes: '', body: { k: 'columns', cols: [{ heading: 'SRAM', items: ['nhanh', LONG] }, { heading: 'DRAM', items: ['rẻ'] }] } },
    { title: 'Bảng', bullets: ['x'], notes: '', body: { k: 'table', rows: [['Cấp', 'Dung lượng'], ...Array.from({ length: 30 }, (_, i) => [`L${i}`, LONG])] } },
  ],
};

test('layout: every text stays inside its box, whatever the slide holds', () => {
  for (const t of all(deck)) inside(t);
  const [, , , long] = layoutDeck(deck);
  const [title] = texts(long);
  assert.ok(title.size < 40 && title.size >= 28, `${title.size}`);
  const list = texts(long).find((t) => t.bullet)!;
  assert.ok(list.size < 26 && list.size >= 20 && list.lines.some((p) => p.length > 1), `${list.size}`);
});

test('layout: a word wider than the box is broken, and text that cannot fit even at the smallest size is cut with an ellipsis', () => {
  const [, s] = layoutDeck({ title: 'T', slides: [{ title: 'W'.repeat(150), bullets: ['M'.repeat(400), ...Array(5).fill('word '.repeat(80).trim())], notes: '' }] });
  for (const t of texts(s)) inside(t);
  const [title, ...rest] = texts(s);
  assert.ok(title.lines[0].length > 1);
  const list = rest.find((t) => t.bullet)!;
  assert.equal(list.size, 20);
  assert.ok(list.lines.flat().at(-1)!.endsWith('…'));
});

test('layout: a slide without bullets divides sections, 2 to 4 short bullets are cards, a long table loses the rows that do not fit', () => {
  const [cover, section, cards, list, , , , , table] = layoutDeck(deck);
  const th = THEMES.ocean;
  assert.equal(cover.bg, th.deep);
  assert.ok(texts(cover).some((t) => t.lines.flat().join(' ') === 'Vì sao CPU cần cache'));
  assert.equal(section.bg, th.accent);
  assert.deepEqual(texts(section)[0].lines, [['01']]);
  assert.equal(cards.bg, th.bg);
  assert.ok(cards.els.some((e) => e.k === 'icon' && e.name === 'cpu'));
  assert.ok(texts(cards).some((t) => t.lines.flat().join('') === '02')); // numbered cards, not a list
  assert.ok(!texts(cards).some((t) => t.bullet));
  assert.ok(texts(list).some((t) => t.bullet));
  const tbl = table.els.find((e) => e.k === 'table')!;
  assert.ok(tbl.k === 'table' && tbl.cells.length > 2 && tbl.cells.length < 31 && tbl.box.y + tbl.box.h <= 6.7 + 0.01);
  assert.equal(list.notes, 'n');
});

test('themes: the one asked for, else one picked from the title (the same every time)', () => {
  const bg = (d: Deck) => layoutDeck(d)[2].bg; // a content slide
  assert.equal(bg({ ...deck, theme: 'midnight' }), THEMES.midnight.bg);
  const picked = layoutDeck({ ...deck, theme: undefined })[0].bg;
  assert.ok(Object.values(THEMES).some((t) => t.deep === picked));
  assert.equal(layoutDeck({ ...deck, theme: 'nope' })[0].bg, picked);
});

test('pptx and previews: every slide draws, icons are pictures, a table is a real table, notes are kept', async () => {
  for (const l of layoutDeck(deck)) assert.equal(slidePng(l).subarray(1, 4).toString(), 'PNG');
  const parts = unzipSync(await deckPptx(deck));
  const slides = Object.keys(parts).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  assert.equal(slides.length, 9);
  assert.ok(Object.keys(parts).some((n) => n.startsWith('ppt/media/') && n.endsWith('.png')));
  assert.ok(slides.some((n) => strFromU8(parts[n]).includes('<a:tbl>')));
  assert.ok(Object.entries(parts).some(([n, d]) => n.includes('notesSlide') && strFromU8(d).includes('>n<')));
});

test('file names: the title kept with its Vietnamese letters; the header also has an ASCII name', () => {
  assert.equal(fileName('Bài: giảng/Bộ  nhớ?', 'pptx'), 'Bài giảng Bộ nhớ.pptx');
  assert.equal(fileName('///', 'pptx'), 'slides.pptx');
  assert.equal(attachment('Đồ án.pptx'), `attachment; filename="Do an.pptx"; filename*=UTF-8''%C4%90%E1%BB%93%20%C3%A1n.pptx`);
});

// WCAG contrast of two colours, 1 to 21.
const contrast = (a: string, b: string) => {
  const lum = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('themes: every text colour reads on what it is drawn on (WCAG AA, 4.5:1)', () => {
  for (const [name, t] of Object.entries(THEMES))
    for (const [fg, bg] of [[t.ink, t.bg], [t.body, t.bg], [t.ink, t.soft], [t.body, t.soft], [t.accent, t.soft], [t.accent, t.bg], [t.onAccent, t.accent], ['FFFFFF', t.deep], [t.faint, t.deep]])
      assert.ok(contrast(fg, bg) >= 4.5, `${name}: ${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}`);
});
