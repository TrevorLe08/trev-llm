import assert from 'node:assert/strict';
import { test } from 'node:test';
import { THEMES, WIDTH, contrast, layoutInfographic, wrap, type Item } from '../../src/lib/infographic.ts';
import { antvData, antvTemplates } from '../../src/lib/antv.ts';

// A monospace font: every character is half the font size wide.
const measure = (text: string, size: number) => text.length * size * 0.5;
const cite = { source: 'a.pdf', quote: 'q', page: 2, verified: true };
const point = (i: number, text = 'Một câu ngắn.') => ({ icon: 'cpu', heading: `Ý ${i}`, text, ...cite });
const minimal = { title: 'Bộ nhớ đệm', stats: [], points: [point(1), point(2), point(3)], takeaway: 'Nhớ điều này.' };
const full = {
  ...minimal,
  subtitle: 'Vì sao CPU không chờ RAM',
  stats: [{ value: '32 bit', label: 'độ rộng', ...cite }, { value: '1971', label: 'năm ra đời', ...cite, verified: false }],
  points: [point(1), point(2, 'Một câu dài hơn nhiều, '.repeat(12)), point(3), point(4)],
  steps: { heading: 'Cách hoạt động', items: [{ label: 'Tra', text: 'Tìm trong cache.' }, { label: 'Trượt', text: 'Đọc từ RAM.' }, { label: 'Nạp', text: 'Chép vào cache.' }] },
  compare: { heading: 'SRAM và DRAM', columns: ['SRAM', 'DRAM'] as [string, string], rows: [{ label: 'Tốc độ', cells: ['nhanh', 'chậm hơn'] as [string, string] }, { label: 'Giá', cells: ['đắt', 'rẻ'] as [string, string] }] },
};
const bottom = (i: Item) => (i.kind === 'text' ? i.y + i.lines.length * i.lh : i.kind === 'line' ? Math.max(i.y1, i.y2) : i.kind === 'mark' ? i.y + 10 : i.y + (i.kind === 'icon' ? i.size : i.h));
const rects = (items: Item[]) => items.filter((i): i is Extract<Item, { kind: 'rect' }> => i.kind === 'rect');

test('wrap: greedy lines no wider than the width; a word wider than the width is broken', () => {
  assert.deepEqual(wrap('aaa bbb ccc ddd', 50, 10, false, measure), ['aaa bbb', 'ccc ddd']); // 10 characters of 5 px
  assert.deepEqual(wrap('  one   two ', 100, 10, false, measure), ['one two']);
  assert.deepEqual(wrap('x'.repeat(25), 50, 10, false, measure), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  assert.deepEqual(wrap('', 50, 10, false, measure), []);
});

test('the colour themes keep every text on its background at a contrast of 4.5 or more', () => {
  for (const [name, c] of Object.entries(THEMES))
    for (const [fg, bg] of [['ink', 'bg'], ['ink', 'card'], ['ink', 'accentSoft'], ['muted', 'bg'], ['muted', 'card'], ['onAccent', 'accent'], ['accent', 'bg'], ['accent', 'card']] as const)
      assert.ok(contrast(c[fg], c[bg]) >= 4.5, `${name}: ${fg} on ${bg} is ${contrast(c[fg], c[bg]).toFixed(2)}`);
  assert.equal(contrast('#000000', '#ffffff'), 21);
});

test('layout: everything is inside the poster, which is as tall as its content', () => {
  const a = layoutInfographic(minimal, measure);
  const b = layoutInfographic(full, measure);
  assert.equal(a.width, WIDTH);
  assert.ok(b.height > a.height);
  for (const l of [a, b]) {
    assert.equal(l.height, Math.ceil(Math.max(...l.items.map(bottom)) + 40)); // a bottom margin of 40
    assert.ok(l.items.every((i) => (i.kind === 'rect' ? i.x >= 0 && i.x + i.w <= WIDTH : i.kind === 'line' ? Math.max(i.x1, i.x2) <= WIDTH : i.x <= WIDTH)));
  }
  // more text, more height
  const longer = layoutInfographic({ ...minimal, points: [point(1, 'chữ '.repeat(80)), point(2), point(3)] }, measure);
  assert.ok(longer.height > a.height);
  assert.ok(layoutInfographic({ ...minimal, points: [...minimal.points, point(4), point(5), point(6)] }, measure).height > a.height);
});

test('layout: the cards of a row are as tall as the tallest; the cards of another row are not', () => {
  const l = layoutInfographic({ ...minimal, points: [point(1), point(2, 'Một câu dài hơn nhiều, '.repeat(12)), point(3), point(4)] }, measure);
  const cards = rects(l.items).filter((r) => r.fill === 'card' && r.r === 16);
  assert.equal(cards.length, 4);
  assert.equal(cards[0].h, cards[1].h);
  assert.equal(cards[2].h, cards[3].h);
  assert.ok(cards[0].h > cards[2].h);
  assert.equal(cards[0].y, cards[1].y);
  assert.ok(cards[2].y > cards[0].y + cards[0].h); // a gap between the rows

  // the headline numbers are a row of their own, above the ideas
  const all = rects(layoutInfographic(full, measure).items).filter((r) => r.fill === 'card' && r.r === 16);
  assert.equal(all.length, 6);
  assert.deepEqual([all[0].y === all[1].y, all[0].h === all[1].h, all[2].y > all[0].y + all[0].h], [true, true, true]);
});

test('layout: a section that is not there leaves no gap', () => {
  const header = (l: ReturnType<typeof layoutInfographic>) => rects(l.items)[0].h; // the accent band
  const firstCard = (l: ReturnType<typeof layoutInfographic>) => rects(l.items).find((r) => r.fill === 'accentSoft')!.y; // the icon box of the first point
  const a = layoutInfographic(minimal, measure);
  assert.equal(firstCard(a), header(a) + 32 + 24); // straight under the header, no empty stats row
  const withStats = layoutInfographic({ ...minimal, stats: full.stats }, measure);
  assert.ok(firstCard(withStats) > firstCard(a) + 60);
  // steps and comparison: nothing of them without
  const types = (l: ReturnType<typeof layoutInfographic>) => l.items.filter((i) => i.kind === 'line' && i.color === 'accentSoft').length;
  assert.equal(types(a), 0);
  assert.equal(types(layoutInfographic({ ...minimal, steps: full.steps }, measure)), 2); // a connector between each two steps
  // no subtitle: a shorter header
  assert.ok(header(layoutInfographic({ ...minimal, subtitle: 'Một dòng' }, measure)) > header(a));
});

test('layout: an item that was not found in its source is marked; the sources are listed once each', () => {
  const l = layoutInfographic(full, measure);
  const marks = l.items.filter((i) => i.kind === 'mark');
  assert.equal(marks.length, 1);
  assert.match((marks[0] as { tip: string }).tip, /not found in a\.pdf/);
  const footer = l.items.filter((i) => i.kind === 'text' && i.size === 14);
  assert.equal(footer.length, 1);
  assert.deepEqual((footer[0] as { lines: string[] }).lines, ['a.pdf, page 2']);
  const two = layoutInfographic({ ...full, points: [{ ...point(1), page: 5 }, { ...point(2), page: 3 }, { ...point(3), page: null }, { ...point(4), source: 'b.md', page: null }] }, measure);
  assert.deepEqual((two.items.find((i) => i.kind === 'text' && i.size === 14) as { lines: string[] }).lines, ['a.pdf, pages 2, 3, 5 · b.md']);
});

test('layout: the ideas as a list (one wide card each) or in three columns; short steps in a row', () => {
  const cards = (layout: 'grid' | 'list' | 'trio') => rects(layoutInfographic({ ...minimal, layout }, measure).items).filter((r) => r.fill === 'card' && r.r === 16);
  const list = cards('list');
  assert.deepEqual([list.length, list.every((c) => c.w === WIDTH - 96), list[1].y > list[0].y + list[0].h], [3, true, true]);
  const trio = cards('trio');
  assert.deepEqual([trio.length, new Set(trio.map((c) => c.y)).size, trio[0].w < (WIDTH - 96) / 2], [3, 1, true]); // one row of three
  assert.equal(cards('grid')[0].w, (WIDTH - 96 - 24) / 2);

  const across = layoutInfographic({ ...minimal, steps: { ...full.steps, flow: 'across' } }, measure).items;
  const circles = rects(across).filter((r) => r.fill === 'accent' && r.r === 24);
  const links = across.filter((i): i is Extract<Item, { kind: 'line' }> => i.kind === 'line' && i.color === 'accentSoft');
  assert.deepEqual([circles.length, new Set(circles.map((c) => c.y)).size, links.length, links.every((l) => l.y1 === l.y2)], [3, 1, 2, true]);
  // too many steps for a row: top to bottom anyway
  const six = { ...full.steps, flow: 'across' as const, items: [...full.steps.items, ...full.steps.items] };
  assert.equal(new Set(rects(layoutInfographic({ ...minimal, steps: six }, measure).items).filter((r) => r.fill === 'accent' && r.r === 24).map((c) => c.y)).size, 6);
});

test('layout: a timeline zigzags along one line; numbered has no cards; spotlight puts the first point in a wide accent card', () => {
  const five = { ...minimal, points: [point(1), point(2, 'chữ '.repeat(60)), point(3), point(4), point(5)] };
  const inside = (l: ReturnType<typeof layoutInfographic>) =>
    l.items.every((i) => (i.kind === 'rect' ? i.x >= 0 && i.x + i.w <= WIDTH : i.kind === 'line' ? Math.max(i.x1, i.x2) <= WIDTH : i.x <= WIDTH)) && l.height === Math.ceil(Math.max(...l.items.map(bottom)) + 40);

  const t = layoutInfographic({ ...five, layout: 'timeline' }, measure);
  const cards = rects(t.items).filter((r) => r.fill === 'card' && r.r === 16);
  assert.equal(cards.length, 5);
  assert.deepEqual(cards.map((c) => c.x > WIDTH / 2), [false, true, false, true, false]); // alternate sides
  for (let i = 2; i < 5; i++) assert.ok(cards[i].y >= cards[i - 2].y + cards[i - 2].h); // never over the card before on its side
  for (let i = 1; i < 5; i++) assert.ok(cards[i].y > cards[i - 1].y);
  assert.equal(rects(t.items).filter((r) => r.fill === 'accent' && r.r === 26).length, 5); // a dot each
  assert.ok(inside(t));

  const n = layoutInfographic({ ...five, layout: 'numbered' }, measure);
  assert.equal(rects(n.items).filter((r) => r.fill === 'card').length, 0);
  assert.deepEqual(n.items.filter((i) => i.kind === 'text' && i.size === 48).map((i) => (i as { lines: string[] }).lines[0]), ['01', '02', '03', '04', '05']);
  assert.ok(inside(n));

  const s = layoutInfographic({ ...five, layout: 'spotlight' }, measure);
  const hero = rects(s.items).filter((r) => r.fill === 'accent' && r.r === 16);
  const rest = rects(s.items).filter((r) => r.fill === 'card' && r.r === 16);
  assert.deepEqual([hero.length, hero[0].w, rest.length, rest.every((r) => r.y > hero[0].y + hero[0].h)], [1, WIDTH - 96, 4, true]);
  assert.equal(rest[0].w, (WIDTH - 96 - 24) / 2); // 4 left: two columns
  assert.equal(rects(layoutInfographic({ ...minimal, points: [...five.points.slice(0, 4)], layout: 'spotlight' }, measure).items).filter((r) => r.fill === 'card' && r.r === 16)[0].w, (WIDTH - 96 - 48) / 3); // 3 left: three
  assert.ok(inside(s));
});

test('antv: the ideas with icons and a warning sign when not verified; steps or ideas in order; the comparison as two columns', () => {
  const icon = (name: string) => `icon:${name}`;
  const pts = antvData({ ...full, points: [point(1), { ...point(2), verified: false }, point(3)] }, 'list-grid-badge-card', icon);
  assert.deepEqual(pts.items.map((i) => [i.label, (i as { icon?: string }).icon]), [['Ý 1', 'icon:cpu'], ['⚠ Ý 2', 'icon:cpu'], ['Ý 3', 'icon:cpu']]);
  assert.equal(pts.title, full.title);
  assert.deepEqual(antvData(full, 'sequence-steps-badge-card', icon).items.map((i) => i.label), ['Tra', 'Trượt', 'Nạp']);
  assert.equal(antvData(minimal, 'sequence-steps-badge-card', icon).items.length, 3); // no steps: the ideas
  const cmp = antvData(full, 'compare-binary-horizontal-badge-card-vs', icon);
  assert.deepEqual(cmp.items.map((i) => [i.label, (i as { children: { desc: string }[] }).children.map((c) => c.desc)]), [['SRAM', ['nhanh', 'đắt']], ['DRAM', ['chậm hơn', 'rẻ']]]);
  assert.ok(!antvTemplates(minimal).some((t) => t.startsWith('compare-'))); // no comparison, no templates for one
  assert.ok(antvTemplates(full).some((t) => t.startsWith('compare-')));
});
test('antv: the comparison names its sides under the heading', () => {
  assert.equal(antvData(full, 'compare-binary-horizontal-badge-card-vs', String).desc, '◀ SRAM · DRAM ▶');
});
