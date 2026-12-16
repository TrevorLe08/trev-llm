import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASPECTS, STYLES, WIDTH, contrast, layoutPoster, planSections, seeded, wrap, type Item, type Section, type Size } from '../../src/lib/infographic.ts';
import type { InfographicContent, PosterStyle } from '../../src/types.ts';

// A monospace font: every character is half the font size wide.
const measure = (text: string, size: number) => text.length * size * 0.5;
const icon = (name: string) => `icon:${name}`;
const cite = { source: 'a.pdf', quote: 'q', page: 2, verified: true };
const point = (i: number, text = 'Một câu ngắn.') => ({ icon: 'cpu', heading: `Ý ${i}`, text, ...cite });
const minimal: InfographicContent = { title: 'Bộ nhớ đệm', stats: [], points: [point(1), point(2), point(3)], takeaway: 'Nhớ điều này.' };
const full: InfographicContent = {
  ...minimal,
  subtitle: 'Vì sao CPU không chờ RAM',
  stats: [{ value: '32 bit', label: 'độ rộng', ...cite }, { value: '95%', label: 'tỉ lệ trúng', ...cite, verified: false }],
  charts: [{ heading: 'Thời gian', unit: 'ns', kind: 'column', items: [{ label: 'L1', value: 1 }, { label: 'RAM', value: 100 }], ...cite, page: 5 }],
  pointsHeading: 'Ý chính',
  points: [point(1), { ...point(2), verified: false }, point(3), point(4)],
  groups: [{ heading: 'Lỗi hay gặp', points: [point(5), point(6), point(7)] }, { heading: 'Mẹo', points: [point(8), point(9)] }],
  steps: { heading: 'Cách hoạt động', items: [{ label: 'Tra', text: 'Tìm trong cache.' }, { label: 'Trượt', text: 'Đọc từ RAM.' }, { label: 'Nạp', text: 'Chép vào cache.' }] },
  compare: { heading: 'SRAM và DRAM', columns: ['SRAM', 'DRAM'], rows: [{ label: 'Tốc độ', cells: ['nhanh', 'chậm hơn'] }, { label: 'Giá', cells: ['đắt', 'rẻ'] }] },
};
const STYLE_NAMES = Object.keys(STYLES) as PosterStyle[];
const bottom = (i: Item) => (i.kind === 'text' ? i.y + i.lines.length * i.lh : i.kind === 'line' ? Math.max(i.y1, i.y2) : i.kind === 'mark' ? i.y + 10 : i.kind === 'ring' ? i.y + i.r : i.kind === 'icon' ? i.y + i.size : i.y + i.h);
const of = <K extends Item['kind']>(items: Item[], kind: K) => items.filter((i): i is Extract<Item, { kind: K }> => i.kind === kind);
// every AntV card the same size, narrow (fits half the page) unless named wide
const sizes = (s: Section[], wide: string[] = []): Record<string, Size> => Object.fromEntries(s.filter((x) => x.antv).map((x) => [x.key, wide.includes(x.key) ? { w: 760, h: 300 } : { w: 420, h: 240 }]));
const inside = (l: ReturnType<typeof layoutPoster>) =>
  l.height === Math.ceil(Math.max(...l.items.filter((i) => i.kind !== 'grid').map(bottom)) + 40) && // a bottom margin of 40
  l.items.every((i) => (i.kind === 'line' ? Math.max(i.x1, i.x2) <= WIDTH : i.kind === 'rect' || i.kind === 'embed' || i.kind === 'grid' ? i.x >= 0 && i.x + i.w <= WIDTH + 0.01 : i.x <= WIDTH));

test('wrap: greedy lines no wider than the width; a word wider than the width is broken', () => {
  assert.deepEqual(wrap('aaa bbb ccc ddd', 50, 10, false, measure), ['aaa bbb', 'ccc ddd']); // 10 characters of 5 px
  assert.deepEqual(wrap('  one   two ', 100, 10, false, measure), ['one two']);
  assert.deepEqual(wrap('x'.repeat(25), 50, 10, false, measure), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  assert.deepEqual(wrap('', 50, 10, false, measure), []);
});

test('every style keeps every text on its background at a contrast of 4.5 or more', () => {
  for (const [name, { colors: c }] of Object.entries(STYLES))
    for (const [fg, bg] of [['ink', 'bg'], ['ink', 'panel'], ['ink', 'card'], ['ink', 'soft'], ['muted', 'bg'], ['muted', 'panel'], ['muted', 'card'], ['onAccent', 'accent'], ['onAccent', 'accent2'], ['onAccent', 'ink'], ['accent', 'panel'], ['accent', 'card'], ['accent2', 'panel'], ['accent2', 'bg']] as const)
      assert.ok(contrast(c[fg], c[bg]) >= 4.5, `${name}: ${fg} on ${bg} is ${contrast(c[fg], c[bg]).toFixed(2)}`);
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.ok(STYLE_NAMES.length >= 7);
});

test('the layouts: random but the same for the same content, no layout twice, each one that fits its part', () => {
  const a = planSections(full, icon);
  assert.deepEqual(planSections(full, icon), a); // seeded by the content
  assert.deepEqual(a.map((s) => s.key), ['group0', 'chart0', 'steps', 'group1', 'compare', 'group2']); // the ideas, the charts and the rest taking turns
  const picked = a.filter((s) => !s.key.startsWith('chart')).map((s) => s.variant);
  assert.equal(new Set(picked).size, picked.length);
  assert.equal(a[1].variant, 'chart-column-simple');
  // over many posters every own layout and some AntV cards come up, and never one that does not fit
  const seen = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const d = { ...full, title: `Bài ${i}`, points: full.points.slice(0, 3 + (i % 3)) };
    for (const s of planSections(d, icon)) {
      seen.add(s.variant);
      const n = s.points?.length ?? s.steps?.length ?? 0;
      if (s.variant === 'trio') assert.ok(n === 3 || n === 6);
      if (s.variant === 'across' || s.variant === 'list-row-horizontal-icon-arrow') assert.ok(n <= 5);
      assert.equal(!!s.antv, s.variant.includes('-'));
    }
  }
  for (const v of ['grid', 'list', 'trio', 'timeline', 'numbered', 'spotlight', 'across', 'down', 'table']) assert.ok(seen.has(v), v);
  assert.ok([...seen].filter((v) => v.includes('-')).length >= 7);
  // the app's AntV card of ideas: ⚠ on one not found in its source; in AntV's grid, two columns for four, as wide as the page
  const antv = planSections({ ...full, title: [...Array(50).keys()].map(String).find((t) => planSections({ ...full, title: t }, icon)[0].variant === 'antv-candy')! }, icon)[0];
  assert.deepEqual(antv.antv!.design, { structure: { type: 'list-grid', columns: 2, gap: 24 }, items: [{ type: 'trev-candy', width: (940 - 24) / 2 }] });
  assert.equal(antv.antv!.template, 'list-grid-candy-card-lite');
  assert.equal((antv.antv!.data.items[1] as { label: string }).label, '⚠ Ý 2');
  const three = planSections({ ...full, points: full.points.slice(0, 3), title: [...Array(50).keys()].map(String).find((t) => planSections({ ...full, points: full.points.slice(0, 3), title: t }, icon)[0].variant === 'antv-ribbon')! }, icon)[0];
  assert.equal((three.antv!.design as { structure: { columns: number } }).structure.columns, 3);
  // AntV's cards come first: most groups of ideas get one
  let antvCount = 0;
  for (let i = 0; i < 200; i++) antvCount += planSections({ ...full, title: `T${i}`, groups: [] }, icon)[0].variant.includes('-') ? 1 : 0;
  assert.ok(antvCount > 120, String(antvCount));
  for (let i = 0; i < 200; i++) {
    const kinds = planSections({ ...full, title: `R${i}` }, icon).filter((x) => x.points || x.steps).map((x) => x.variant.includes('-'));
    assert.ok(!kinds.some((k, j) => !k && kinds[j + 1] === false), kinds.join()); // never the app's twice in a row
  }
  assert.notEqual(seeded('a')(), seeded('b')());
  // long texts: only cards that hold them (the app's own and its AntV cards), and no layout twice while another fits
  for (let i = 0; i < 100; i++) {
    const long = { ...full, title: `Dài ${i}`, points: full.points.map((p) => ({ ...p, text: 'chữ '.repeat(40) })), groups: full.groups!.map((g) => ({ ...g, points: g.points.map((p) => ({ ...p, text: 'chữ '.repeat(40) })) })) };
    const v = planSections(long, icon).filter((x) => x.points).map((x) => x.variant);
    assert.ok(v.every((x) => !x.includes('-') || x.startsWith('antv-')), v.join());
    assert.equal(new Set(v).size, v.length);
  }
});

test('layout: every style, and every layout of a part, inside the poster, which is as tall as its content', () => {
  for (const style of STYLE_NAMES) {
    const s = planSections(full, icon);
    const l = layoutPoster(full, style, s, sizes(s, ['chart0']), measure);
    assert.equal(l.width, WIDTH);
    assert.ok(inside(l), style);
    assert.equal(of(l.items, 'embed').length, s.filter((x) => x.antv).length); // every AntV card drawn once
    assert.equal(of(l.items, 'grid').length, STYLES[style].chrome === 'insights' ? 1 : 0); // squared paper
  }
  // each own layout, in half the page and across it
  const base = planSections(full, icon);
  for (const variant of ['grid', 'list', 'trio', 'timeline', 'numbered', 'spotlight']) {
    const s: Section[] = [{ key: 'g', heading: 'Ý', variant, points: [point(1), { ...point(2), verified: false }, point(3)] }];
    const l = layoutPoster(minimal, 'fresh', s, {}, measure);
    assert.ok(inside(l), variant);
    assert.equal(of(l.items, 'mark').length, 1, variant); // the unverified point
  }
  for (const variant of ['across', 'down']) assert.ok(inside(layoutPoster(full, 'warm', [{ key: 's', heading: 'B', variant, steps: full.steps!.items }], {}, measure)), variant);
  assert.ok(inside(layoutPoster(full, 'neon', [{ key: 'c', heading: 'C', variant: 'table', compare: full.compare }], {}, measure)));
  assert.ok(base.length > 0);
});

test('layout: parts that fit half the page two to a row, ending level; one too wide across the page', () => {
  const s: Section[] = [
    { key: 'a', heading: 'A', variant: 'list', points: [point(1), point(2), point(3), point(4)] },
    { key: 'b', heading: 'B', variant: 'list-grid-candy-card-lite', antv: { data: { items: [] } } },
    { key: 'c', heading: 'C', variant: 'chart-bar-plain-text', antv: { data: { items: [] } } },
  ];
  const l = layoutPoster(minimal, 'fresh', s, { b: { w: 420, h: 300 }, c: { w: 760, h: 200 } }, measure);
  const half = (WIDTH - 96 - 24) / 2;
  const panels = of(l.items, 'rect').filter((r) => r.fill === 'panel');
  assert.deepEqual(panels.map((p) => Math.round(p.w)), [half, half, WIDTH - 96]);
  assert.equal(panels[0].y, panels[1].y);
  assert.equal(panels[0].y + panels[0].h, panels[1].y + panels[1].h); // the shorter grew
  const b = of(l.items, 'embed').find((e) => e.key === 'b')!;
  assert.ok(Math.abs(b.y + b.h / 2 - (panels[1].y + panels[1].h / 2)) < 30); // its card kept in the middle
  assert.ok(panels[2].y > panels[0].y + panels[0].h);
  // a part that fits half the page with none beside it goes across, an AntV grid in its three-column design
  const lone = layoutPoster(minimal, 'fresh', s.slice(0, 1), {}, measure);
  assert.equal(Math.round(of(lone.items, 'rect').find((r) => r.fill === 'panel')!.w), WIDTH - 96);
  // an AntV card is never shrunk to save height: only to fit the width
  const tall = layoutPoster(minimal, 'fresh', [{ ...s[2], key: 't' }], { t: { w: 900, h: 2000 } }, measure);
  assert.equal(Math.round(of(tall.items, 'embed')[0].h), Math.round(2000 * Math.min((WIDTH - 96 - 40) / 900, 1.15)));
  // two halves of very different heights would leave half a panel empty: each goes across
  const uneven = layoutPoster(minimal, 'fresh', s.slice(0, 2), { b: { w: 420, h: 60 } }, measure);
  assert.deepEqual(of(uneven.items, 'rect').filter((r) => r.fill === 'panel').map((p) => Math.round(p.w)), [WIDTH - 96, WIDTH - 96]);
  // an AntV card that would be shrunk in half the page goes across
  const shrunk = layoutPoster(minimal, 'fresh', s.slice(0, 2), { b: { w: 560, h: 300 } }, measure);
  assert.equal(of(shrunk.items, 'rect').filter((r) => r.fill === 'panel').length, 2);
  assert.ok(of(shrunk.items, 'rect').filter((r) => r.fill === 'panel').every((p) => Math.round(p.w) === WIDTH - 96));
});

test('layout: the headline numbers, a percentage as a ring; unverified ones marked; the sources once each with their pages', () => {
  const s = planSections(full, icon);
  const l = layoutPoster(full, 'warm', s, sizes(s), measure);
  assert.deepEqual(of(l.items, 'ring').map((r) => r.pct), [0.95]);
  const bad = { ...full, charts: [{ ...full.charts![0], verified: false }] };
  const marks = (d: InfographicContent) => of(layoutPoster(d, 'warm', planSections(d, icon), sizes(s), measure).items, 'mark').length;
  assert.equal(marks(bad), marks(full) + 1); // the chart too
  const footer = of(l.items, 'text').filter((t) => t.size === 15 && t.weight === 400 && t.color === 'muted').at(-1)!;
  assert.deepEqual(footer.lines, ['a.pdf, pages 2, 5']);
  // report: a pill on each part with a heading, in turn orange and blue
  const pills = of(l.items, 'rect').filter((r) => r.h === 36 && r.r === 18);
  assert.equal(pills.length, s.filter((x) => x.heading).length);
  assert.deepEqual(pills.slice(0, 2).map((p) => p.fill), ['accent', 'accent2']);
  // one number is not stretched across the page: it sits in the middle
  const one = layoutPoster({ ...minimal, stats: [full.stats[0]] }, 'fresh', planSections(minimal, icon), {}, measure);
  const value = of(one.items, 'text').find((t) => t.lines[0] === '32 bit')!;
  assert.equal(value.x, WIDTH / 2);
});

test('layout: insights labels its parts with their number, on the side of their column, and has no cards', () => {
  const s = planSections(full, icon);
  const l = layoutPoster(full, 'whiteboard', s, sizes(s), measure);
  const labels = of(l.items, 'text').filter((t) => t.spacing === 4);
  assert.deepEqual(labels.map((t) => t.lines[0].slice(0, 2)), s.map((_, i) => String(i + 1).padStart(2, '0')));
  assert.equal(of(l.items, 'rect').filter((r) => r.fill === 'panel').length, 0);
});

test('layout: landscape (1920) and square (1360) aspects keep every item inside bounds across styles', () => {
  for (const aspect of ['landscape', 'square'] as const) {
    const spec = ASPECTS[aspect];
    const data: InfographicContent = { ...full, aspect };
    for (const style of STYLE_NAMES) {
      const s = planSections(data, icon, aspect);
      const l = layoutPoster(data, style, s, sizes(s, ['chart0']), measure, aspect);
      assert.equal(l.width, spec.width);
      assert.ok(l.height >= spec.minHeight, `${aspect} ${style}: height ${l.height} < ${spec.minHeight}`);
      assert.ok(
        l.items.every((i) =>
          i.kind === 'line'
            ? Math.max(i.x1, i.x2) <= spec.width + 0.01
            : i.kind === 'rect' || i.kind === 'embed' || i.kind === 'grid'
              ? i.x >= 0 && i.x + i.w <= spec.width + 0.01
              : i.x <= spec.width + 0.01,
        ),
        `${aspect} ${style}: item out of horizontal bounds`,
      );
    }
  }
});
