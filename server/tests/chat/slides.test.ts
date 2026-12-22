import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { strFromU8, unzipSync } from 'fflate';
import { markdownDeck } from '../../src/chat/office.ts';
import { attachment, deckLook, deckPptx, fileName, layoutDeck, LOOK_COLOURS, LOOKS, slidePng, type Deck, type SlideLayout } from '../../src/chat/slides.ts';

// Measures a line the way the layout does.
const ctx = createCanvas(1, 1).getContext('2d');
const width = (line: string, size: number, bold: boolean, mono?: boolean) => ((ctx.font = `${bold ? 'bold ' : ''}${size}px ${mono ? 'Courier New' : 'Arial'}`), ctx.measureText(line).width);
type T = { box: { x: number; y: number; w: number; h: number }; size: number; bold: boolean; lines: string[][]; bullet?: boolean; mono?: boolean };
const texts = (l: SlideLayout) => l.els.flatMap((e) => (e.k === 'text' ? [e.t as T] : e.k === 'table' ? (e.cells.flat() as T[]) : []));
const inside = (t: T) => {
  assert.ok(t.lines.flat().every((l) => width(l, t.size, t.bold, t.mono) <= t.box.w * 72 - (t.bullet ? 22 : 0) + 0.01), `a line is wider than its box: ${t.lines}`);
  assert.ok(t.lines.reduce((n, p) => n + p.length, 0) * t.size * 1.2 <= t.box.h * 72 + 0.01, `the lines are taller than the box: ${t.lines}`);
};
const all = (d: Deck) => layoutDeck(d).flatMap(texts);

const LONG = 'có rất nhiều chữ để phải xuống dòng '.repeat(4);
const deck: Deck = {
  title: 'Bộ nhớ đệm',
  subtitle: 'Vì sao CPU cần cache',
  style: 'whiteboard',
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
  const th = LOOK_COLOURS.whiteboard;
  assert.equal(cover.bg, th.deep);
  assert.ok(texts(cover).some((t) => t.lines.flat().join(' ') === 'Vì sao CPU cần cache'));
  assert.equal(section.bg, th.deep);
  assert.deepEqual(texts(section)[0].lines, [['01']]);
  assert.equal(cards.bg, th.bg);
  assert.ok(cards.els.some((e) => e.k === 'icon' && e.name === 'cpu'));
  assert.ok(texts(cards).some((t) => t.lines.flat().join('') === '2')); // numbered cards, not a list
  assert.ok(!texts(cards).some((t) => t.bullet));
  assert.ok(texts(list).some((t) => t.bullet));
  const tbl = table.els.find((e) => e.k === 'table')!;
  assert.ok(tbl.k === 'table' && tbl.cells.length > 2 && tbl.cells.length < 31 && tbl.box.y + tbl.box.h <= 6.7 + 0.01);
  assert.equal(list.notes, 'n');
});

test('looks: the one asked for (an old name as the look it became), else one picked from the title (the same every time)', () => {
  const bg = (d: Deck) => layoutDeck(d)[3].bg; // a content slide
  assert.equal(bg({ ...deck, style: 'neon' }), LOOK_COLOURS.neon.bg);
  assert.equal(bg({ ...deck, style: 'chalkboard' as never }), LOOK_COLOURS.chalk.bg);
  const picked = deckLook({ title: deck.title });
  assert.ok(LOOKS.includes(picked));
  assert.equal(bg({ ...deck, style: 'nope' as never }), LOOK_COLOURS[picked].bg);
});

test('pptx and previews: every slide draws, icons are pictures, a table is a real table, notes are kept', async () => {
  for (const l of layoutDeck(deck)) assert.equal((await slidePng(l)).subarray(1, 4).toString(), 'PNG');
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

test('looks: every text colour reads on what it is drawn on (WCAG AA, 4.5:1)', () => {
  for (const [name, t] of Object.entries(LOOK_COLOURS))
    for (const [fg, bg] of [[t.ink, t.bg], [t.body, t.bg], [t.ink, t.card], [t.body, t.card], [t.ink, t.soft], [t.body, t.soft], [t.accent, t.bg], [t.accent, t.card], [t.onAccent, t.accent], [t.onDeep, t.deep], [t.deepAccent, t.deep], [t.ink, t.hl]])
      assert.ok(contrast(fg, bg) >= 4.5, `${name}: ${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}`);
});

// One slide of each layout, as the slide prompt asks for them (office.ts SLIDES_FORMAT).
const EVERY = `# Linked lists
Style: bold

## Plan
Layout: agenda
- **Why** arrays fall short
- **Node** value and pointer
- **==Insert==** step by step

## History
Layout: timeline
- **1955** IPL
- **1972** C pointers
- **==1998==** std::list

## Your path
Layout: roadmap
- **Pointers** first
- **Node** next
- **==List==** you are here
- **LRU** cache

## Walking
Layout: cycle
- **check** p == nullptr
- **read** p->v
- **step** p = p->next

## Layers
Layout: stack
- **App** code
- **std::list** wrapper
- **Heap** memory

## What a node owns
Layout: hub
- Node
  - **value** the data
  - **next** the following node
  - **heap** made with new

## Containers
Layout: tree
- sequence containers
  - **array** fixed
  - **vector** grows
  - **==list==** two-way

## Trade-offs
Layout: matrix
- **Fast reach** vector
- **Fast insert** list
- **Neither** none
- **==Both==** none

## Memory
Layout: chart
- **4 B** int
- **==24 B==** node
- **8 B** pointer

## One node
Layout: parts
- **4 B** value
- **4 B** padding
- **8 B** next

## Why lists
Layout: bento
- :link: **Cheap insert** change two pointers
- **Stable** iterators stay valid
- **Splice** in O(1)

## Examples
Layout: icons
- :music: **Playlist** next song
- :history: **Undo** steps back
- :train-front: **Train** cars

## Arrays vs lists
Layout: change
### Before
- 1
- 2
- 3
### After
- 1
- 9
- 2
- 3

## Shared
Layout: venn
### vector
- one block
### both
- a sequence
### list
- stable iterators

## Quick check
Layout: quiz
\`\`\`cpp
Node c{3, nullptr};
std::cout << c.v;
\`\`\`
- 1
- 3 ✓
- crash

## Size
Layout: split
- **16 B** a node on the heap
- twice an int pair

## Remember
Layout: takeaways
- A node is a value and a pointer
- Insert by relinking
- Prefer vector first

## A picture
Layout: picture
Image: lockers in a row
- An array is a row of lockers.

## Three ways
Layout: pictures
Image: lockers
Image: a treasure hunt
- **Array** side by side
- **List** clues

## The code
\`\`\`cpp
Node* n = new Node{v, head};
head = n;
\`\`\`
- **1** make the node
- **2** move the head

## Costs
| Op | vector | list |
|---|---|---|
| insert front | ✗ O(n) | ✓ O(1) |
| ==reach i== | ✓ O(1) | ✗ O(n) |
`;

test('layouts: each one lays out in every look with its text inside its box and on the slide, draws, and goes into the .pptx', async () => {
  const d = markdownDeck(EVERY);
  assert.deepEqual(
    d.slides.map((s) => s.layout ?? s.body?.k),
    ['agenda', 'timeline', 'roadmap', 'cycle', 'stack', 'hub', 'tree', 'matrix', 'chart', 'parts', 'bento', 'icons', 'change', 'venn', 'quiz', 'split', 'takeaways', 'picture', 'pictures', 'code', 'table'],
  );
  const png = await (await import('@napi-rs/canvas')).createCanvas(40, 30).encode('png');
  const pictured = { ...d, slides: d.slides.map((s) => (s.image ? { ...s, picture: 'png', more: s.images?.map(() => 'png') } : s)) };
  for (const style of LOOKS) {
    const ls = layoutDeck({ ...pictured, style }, () => png);
    for (const t of ls.flatMap(texts)) {
      inside(t);
      assert.ok(t.box.x >= -0.01 && t.box.y >= -0.01 && t.box.x + t.box.w <= 13.34 && t.box.y + t.box.h <= 7.5, `off the slide: ${t.lines}`);
    }
    if (style === 'bold') for (const l of ls) assert.equal((await slidePng(l)).subarray(1, 4).toString(), 'PNG');
  }
  const ls = layoutDeck(pictured, () => png);
  assert.ok(ls[18].els.some((e) => e.k === 'image' && e.box.w > 13)); // the picture fills its slide
  assert.equal(ls[19].els.filter((e) => e.k === 'image').length, 2);
  assert.ok(ls[4].els.some((e) => e.k === 'line' && e.arrow)); // the cycle's arrows
  assert.ok(texts(ls[20]).some((t) => t.mono)); // code in a fixed-width font
  const parts = unzipSync(await deckPptx(pictured, () => png));
  const xml = Object.entries(parts).filter(([n]) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map(([, x]) => strFromU8(x)).join('');
  assert.ok(xml.includes('prst="line"') && xml.includes('<a:tailEnd type="triangle"') && xml.includes('prst="roundRect"'));
  assert.ok(Object.keys(parts).filter((n) => n.startsWith('ppt/media/') && /\.jpe?g$/.test(n)).length >= 3);
});

test('a figure taken from a source is shown whole, a drawn picture fills its box', async () => {
  const wide = createCanvas(400, 50);
  const g = wide.getContext('2d');
  g.fillStyle = '#ff0000';
  g.fillRect(0, 0, 400, 50);
  const png = wide.toBuffer('image/png');
  const redAt = async (image: string, x: number, y: number) => {
    const [, s] = layoutDeck({ title: 'T', slides: [{ title: 'Hình', bullets: ['Một ý'], notes: '', layout: 'picture', image, picture: 'png' }] }, () => png);
    const c = createCanvas(1280, 720).getContext('2d');
    c.drawImage(await loadImage(await slidePng(s)), 0, 0, 1280, 720);
    const [r, green] = c.getImageData(x, y, 1, 1).data;
    return r > 200 && green < 60;
  };
  assert.equal(await redAt('a red bar', 640, 20), true); // cut to fill
  assert.equal(await redAt('source:x', 640, 20), false); // white above it
  assert.equal(await redAt('page:x:1', 4, 245), true); // its left edge is there
});
