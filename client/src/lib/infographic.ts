import type { Cited, InfographicContent, PosterAspect, PosterStyle } from '@/types.ts';

// An infographic as a poster: portrait (1080 px, vertical scroll), landscape (1920 px, 16:9+ 2-col board), or square (1360 px, 1:1+),
// in the style picked before it was made. Pure: `measure` says how wide a text is and `sizes` how big each AntV card came out;
// what comes out is positions, so the view and the files draw the same thing.
export const WIDTH = 1080;
export const ASPECTS: Record<PosterAspect, { label: string; width: number; minHeight: number; wide: number; cardsW: number }> = {
  portrait: { label: 'Portrait', width: 1080, minHeight: 0, wide: 470, cardsW: 940 },
  landscape: { label: 'Landscape (16:9)', width: 1920, minHeight: 1080, wide: 900, cardsW: 840 },
  square: { label: 'Square (1:1)', width: 1360, minHeight: 1360, wide: 600, cardsW: 1180 },
};
export const posterAspect = (x: string | null | undefined): PosterAspect => (x === 'landscape' || x === 'square' ? x : 'portrait');
const M = 48; // margin
const GAP = 24; // between panels
const PAD = 20; // inside a panel
const LH = 1.3; // line height, times the font size

export type Measure = (text: string, size: number, bold: boolean) => number;
export type Color = 'bg' | 'panel' | 'card' | 'line' | 'ink' | 'muted' | 'accent' | 'accent2' | 'onAccent' | 'soft' | 'amber';
export type Item =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r: number; fill: Color; stroke?: Color; sw?: number }
  | { kind: 'text'; x: number; y: number; lines: string[]; size: number; weight: number; color: Color; anchor: 'start' | 'middle' | 'end'; lh: number; spacing: number } // y: top of the first line
  | { kind: 'icon'; name: string; x: number; y: number; size: number; color: Color }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: Color; width: number }
  | { kind: 'ring'; x: number; y: number; r: number; width: number; pct: number } // a percentage as a ring, centred on x, y
  | { kind: 'grid'; x: number; y: number; w: number; h: number; step: number } // squared paper
  | { kind: 'embed'; key: string; x: number; y: number; w: number; h: number } // an AntV card, scaled into the box
  | { kind: 'mark'; x: number; y: number; tip: string }; // a passage that was not found in its source

// How a style lays out its page: dashboard, white cards with the heading on top; report, outlined cards with a pill on
// the edge; insights, no cards, numbered sections on squared paper.
type Chrome = 'dashboard' | 'report' | 'insights';
interface Style {
  label: string;
  hint: string;
  chrome: Chrome;
  colors: Record<Color, string>; // every text pair has a contrast of at least 4.5
  palette: string[]; // the AntV cards' colours
  ring: [string, string]; // a percentage ring's track and fill
}
export const STYLES = {
  whiteboard: {
    label: 'Whiteboard',
    hint: 'Numbered sections on a white grid, like a teacher at a board',
    chrome: 'insights',
    colors: { bg: '#fbfaf6', panel: '#fbfaf6', card: '#ffffff', line: '#e3e6ee', ink: '#1f2937', muted: '#4b5563', accent: '#1d4ed8', accent2: '#15803d', onAccent: '#ffffff', soft: '#eef2ff', amber: '#f59e0b' },
    palette: ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#0891b2'],
    ring: ['#eef2ff', '#2563eb'],
  },
  warm: {
    label: 'Warm',
    hint: 'Outlined cards with pill headings in cosy orange and cream',
    chrome: 'report',
    colors: { bg: '#fdf1de', panel: '#fffaf2', card: '#fdf3e3', line: '#9a4416', ink: '#5b3415', muted: '#7a4a26', accent: '#b4501a', accent2: '#1d4ed8', onAccent: '#ffffff', soft: '#fbe2c0', amber: '#f59e0b' },
    palette: ['#e0702a', '#9a4416', '#1d4ed8', '#b45309', '#15803d', '#7c2d12'],
    ring: ['#fbe2c0', '#e0702a'],
  },
  fresh: {
    label: 'Fresh',
    hint: 'White cards of charts and figures in light mint and sky blue',
    chrome: 'dashboard',
    colors: { bg: '#f4fbf7', panel: '#ffffff', card: '#f0faf5', line: '#bfe6d4', ink: '#173f35', muted: '#3f6459', accent: '#1f7a5e', accent2: '#1d6fa5', onAccent: '#ffffff', soft: '#dff3ea', amber: '#f59e0b' },
    palette: ['#239a74', '#3b91c7', '#f59e0b', '#e0603c', '#14b8a6', '#60a5fa'],
    ring: ['#dff3ea', '#239a74'],
  },
  pastel: {
    label: 'Pastel',
    hint: 'Soft pink and lavender, round white cards, friendly for learners',
    chrome: 'dashboard',
    colors: { bg: '#fff7fb', panel: '#ffffff', card: '#fdf2f8', line: '#f9c6e3', ink: '#4a3b5c', muted: '#6b5c7e', accent: '#c0216d', accent2: '#7e22ce', onAccent: '#ffffff', soft: '#fdeaf5', amber: '#f59e0b' },
    palette: ['#ec4899', '#60a5fa', '#a855f7', '#4fb88b', '#f59e0b', '#f472b6'],
    ring: ['#fdeaf5', '#ec4899'],
  },
  earthy: {
    label: 'Earthy',
    hint: 'Outlined cards in muted sage and terracotta, calm',
    chrome: 'report',
    colors: { bg: '#f1ece4', panel: '#faf7f2', card: '#ede6da', line: '#6f6b62', ink: '#3b3a36', muted: '#5e5a52', accent: '#4f6647', accent2: '#9a4a2a', onAccent: '#ffffff', soft: '#e4ddd1', amber: '#f59e0b' },
    palette: ['#6f8566', '#b0705a', '#c9a227', '#4f5f49', '#d4a373', '#8a9a5b'],
    ring: ['#e4ddd1', '#6f8566'],
  },
  bold: {
    label: 'Bold',
    hint: 'Thick black outlines, tomato red and cobalt, for a lively subject',
    chrome: 'report',
    colors: { bg: '#fffaf0', panel: '#ffffff', card: '#fff1c2', line: '#111111', ink: '#111111', muted: '#3f3f3f', accent: '#c4290f', accent2: '#1f45d6', onAccent: '#ffffff', soft: '#fff1c2', amber: '#f59e0b' },
    palette: ['#ff4d2e', '#2f5cff', '#111111', '#10b981', '#f59e0b', '#7c3aed'],
    ring: ['#fff1c2', '#ff4d2e'],
  },
  swiss: {
    label: 'Swiss',
    hint: 'Black type and one blue on off-white, plain and sharp',
    chrome: 'dashboard',
    colors: { bg: '#f6f5f1', panel: '#ffffff', card: '#f3f2ee', line: '#d4d3ce', ink: '#141414', muted: '#5a5a5a', accent: '#0038b8', accent2: '#c42a0e', onAccent: '#ffffff', soft: '#e9e8e3', amber: '#f59e0b' },
    palette: ['#0038b8', '#141414', '#e63312', '#6b8bd6', '#737373', '#0f766e'],
    ring: ['#e9e8e3', '#0038b8'],
  },
  neon: {
    label: 'Neon',
    hint: 'Glowing cyan and violet on dark navy, for tech and data',
    chrome: 'dashboard',
    colors: { bg: '#0a0f1f', panel: '#101830', card: '#16203a', line: '#22324f', ink: '#e2e8f0', muted: '#a3b1c6', accent: '#22d3ee', accent2: '#a78bfa', onAccent: '#0a0f1f', soft: '#16203a', amber: '#f59e0b' },
    palette: ['#22d3ee', '#a78bfa', '#fb7185', '#fbbf24', '#34d399', '#60a5fa'],
    ring: ['#16203a', '#22d3ee'],
  },
  blueprint: {
    label: 'Blueprint',
    hint: 'A white grid on blueprint blue, for how things work',
    chrome: 'insights',
    colors: { bg: '#0f3b6b', panel: '#0f3b6b', card: '#124477', line: '#24578c', ink: '#eaf3ff', muted: '#b9d3f0', accent: '#ffd166', accent2: '#7cc4ff', onAccent: '#0f3b6b', soft: '#164a80', amber: '#f59e0b' },
    palette: ['#ffd166', '#7cc4ff', '#ff8a7a', '#34d399', '#c4b5fd', '#fb923c'],
    ring: ['#164a80', '#ffd166'],
  },
  chalk: {
    label: 'Chalk',
    hint: 'Chalk on a green board, for school lessons',
    chrome: 'insights',
    colors: { bg: '#243b30', panel: '#243b30', card: '#2b4337', line: '#30493d', ink: '#f1f5e9', muted: '#c9d6c2', accent: '#fde68a', accent2: '#93c5fd', onAccent: '#243b30', soft: '#30493d', amber: '#f59e0b' },
    palette: ['#fde68a', '#93c5fd', '#fca5a5', '#bef264', '#f9a8d4', '#fdba74'],
    ring: ['#30493d', '#fde68a'],
  },
} satisfies Record<PosterStyle, Style>;
// the styles posters had before, still in saved ones: the look each became
const OLD: Record<string, PosterStyle> = { dashboard: 'fresh', report: 'warm', insights: 'whiteboard', midnight: 'neon', editorial: 'bold', pop: 'bold', forest: 'fresh', ocean: 'whiteboard', minimal: 'swiss' };
export const posterStyle = (x: string | null | undefined): PosterStyle => (x && Object.hasOwn(STYLES, x) ? (x as PosterStyle) : (x && OLD[x]) || 'fresh');

// WCAG contrast ratio of two #rrggbb colours.
export function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The words of `text` in lines no wider than `width` (a word wider than that is broken).
export function wrap(text: string, width: number, size: number, bold: boolean, measure: Measure) {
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
  if (line) lines.push(line);
  return lines;
}

// A random number generator seeded by a text (mulberry32 over a string hash): the same content, the same poster.
export function seeded(text: string) {
  let a = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 3432918353) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (d: InfographicContent) => d.title + d.points.map((p) => p.heading).join('|');

type Point = InfographicContent['points'][number];
type Steps = NonNullable<InfographicContent['steps']>['items'];
// One panel of the poster: a part of the content in its layout, either the app's own or an AntV card (`antv` set).
export interface Section {
  key: string;
  heading: string;
  cite?: Cited; // a chart's source passage
  variant: string; // an own layout's name or an AntV template
  antv?: { template?: string; design?: object; data: { items: object[] } }; // template: when the variant is not one of AntV's names
  points?: Point[];
  steps?: Steps;
  compare?: InfographicContent['compare'];
}
export type Size = { w: number; h: number };

// The layouts to pick from, the app's and AntV's, with what each needs: n is how many items the part has, len its longest
// text. AntV's cards are a fixed size: a longer text runs out of them, so each is offered only for texts it was seen to hold.
// Left out, seen drawn: sequence-color-snake-steps-horizontal-icon-line (a label of two lines runs over its text), list-sector- and sequence-timeline-rounded-rect-node (drop the texts), list-waterfall- (too small),
// list-pyramid- (draws 3 of 4), every compare- card (too small, or the sides unnamed or called Pros and Cons: a table instead),
// and the badge and compact cards (list-grid-badge-card, sequence-roadmap-vertical-badge-card, -snake-steps-compact-card,
// -steps-badge-card), whose texts are 10 or 11 px. Its candy, ribbon and badge cards held only short texts: the app draws them
// in AntV again as antv-candy, -ribbon and -badge (components/notebooks/antv.ts), the text as big as the poster's and the
// cards as tall as it needs, across the page in two or three columns.
type Fits = (n: number, len: number, label: number) => boolean; // label: the longest label, for the steps
const POINT_LAYOUTS: [string, Fits][] = [
  ['grid', () => true],
  ['list', () => true],
  ['trio', (n) => n === 3 || n === 6],
  ['timeline', (n) => n >= 3],
  ['numbered', () => true],
  ['spotlight', (n) => n >= 3],
  ['antv-candy', () => true],
  ['antv-ribbon', () => true],
  ['antv-badge', () => true],
  ['list-row-horizontal-icon-arrow', (n, len) => n <= 5 && len <= 60],
  ['sequence-zigzag-pucks-3d-indexed-card', (_, len) => len <= 60],
];
const STEP_LAYOUTS: [string, Fits][] = [
  ['across', (n) => n <= 5],
  ['down', () => true],
  ['sequence-ascending-stairs-3d-underline-text', (n, len, label) => n <= 5 && len <= 100 && label <= 16], // a label of two lines runs over its underline and text
  ['sequence-funnel-simple', (n, len) => n <= 5 && len <= 45], // its text box holds one line: a second ran out of it
];
const CHARTS = { column: 'chart-column-simple', bar: 'chart-bar-plain-text', line: 'chart-line-plain-text', pie: 'chart-pie-donut-plain-text' };
const isAntv = (v: string) => v.includes('-');
const HALF = new Set(['list', 'numbered', 'down']); // the own layouts that fit half a portrait page

// The poster's panels, in order, each in its layout. `icon` turns an icon's name into its SVG as a data URI: inline, because
// for an icon it has not got AntV asks a server of its own, sending the item's words. A point not found in its source is
// marked (an own layout) or starts with ⚠ (an AntV card).
export function planSections(d: InfographicContent, icon: (name: string) => string, aspect: PosterAspect = posterAspect(d.aspect)): Section[] {
  const cardsW = ASPECTS[aspect].cardsW;
  const rand = seeded(seedOf(d));
  const used = new Set<string>();
  // a layout not used yet in this poster, AntV's three times in four when both it and the app have one that fits, and never
  // the app's twice in a row
  let mineLast = false;
  const pick = (list: [string, Fits][], n: number, len: number, label = 0) => {
    const ok = list.filter(([, fits]) => fits(n, len, label)).map(([v]) => v);
    const fresh = ok.filter((v) => !used.has(v));
    const pool = fresh.length ? fresh : ok;
    const [mine, antv] = [pool.filter((v) => !isAntv(v)), pool.filter(isAntv)];
    const from = antv.length && (!mine.length || mineLast || rand() < 0.75) ? antv : mine; // AntV's cards first: they are the livelier
    mineLast = from === mine;
    const v = from[Math.floor(rand() * from.length)];
    used.add(v);
    return v;
  };
  const longest = (texts: string[]) => Math.max(0, ...texts.map((t) => t.length));
  type Group = { heading: string; points: Point[] };
  const group = (g: Group, i: number): Section => {
    const n = g.points.length;
    const len = longest(g.points.map((p) => p.text));
    const variant = pick(POINT_LAYOUTS, n, len);
    // the app's AntV cards across the page: two columns for four or for long texts, else three; as wide as the page holds
    const columns = n <= 3 ? n : n === 4 || len > 120 ? 2 : 3;
    const antv = isAntv(variant)
      ? {
          ...(variant.startsWith('antv-') && {
            template: 'list-grid-candy-card-lite',
            design: { structure: { type: 'list-grid', columns, gap: 24 }, items: [{ type: `trev-${variant.slice(5)}`, width: (cardsW - (columns - 1) * 24) / columns }] },
          }),
          data: { items: g.points.map((p) => ({ icon: icon(p.icon), label: `${p.verified ? '' : '⚠ '}${p.heading}`, desc: p.text })) },
        }
      : undefined;
    return { key: `group${i}`, heading: g.heading, variant, antv, points: g.points };
  };
  const charts = (d.charts ?? []).map((c, i): Section => ({
    key: `chart${i}`,
    heading: c.unit ? `${c.heading} (${c.unit})` : c.heading,
    cite: c,
    variant: CHARTS[c.kind],
    antv: { data: { items: c.items.map((it) => ({ label: it.label, value: it.value })) } },
  }));
  const stepsOf = (st: NonNullable<InfographicContent['steps']>): Section => {
    const variant = pick(STEP_LAYOUTS, st.items.length, longest(st.items.map((s) => s.text)), longest(st.items.map((s) => s.label)));
    return { key: 'steps', heading: st.heading, variant, steps: st.items, antv: isAntv(variant) ? { data: { items: st.items.map((s) => ({ label: s.label, desc: s.text })) } } : undefined };
  };
  const compare: Section | undefined = d.compare && { key: 'compare', heading: d.compare.heading, variant: 'table', compare: d.compare };
  // the ideas, the charts and the rest taking turns, so like does not follow like; each picked in the order it is shown
  const [first, ...more] = [{ heading: d.pointsHeading ?? '', points: d.points }, ...(d.groups ?? [])];
  const g0 = group(first, 0);
  const steps = d.steps && stepsOf(d.steps);
  const gs = more.map((g, i) => group(g, i + 1));
  return [g0, charts[0], steps, gs[0], compare, charts[1], ...gs.slice(1)].filter((s): s is Section => !!s);
}

// A piece of the poster, positions from its own top left; `h` is its height.
interface Block {
  h: number;
  items: Item[];
}
const move = (items: Item[], dx: number, dy: number): Item[] =>
  items.map((i) => (i.kind === 'line' ? { ...i, x1: i.x1 + dx, x2: i.x2 + dx, y1: i.y1 + dy, y2: i.y2 + dy } : { ...i, x: i.x + dx, y: i.y + dy }));
const PERCENT = /^(\d{1,3}(?:[.,]\d+)?)\s?%$/;

export function layoutPoster(d: InfographicContent, style: PosterStyle, sections: Section[], sizes: Record<string, Size>, measure: Measure, aspect: PosterAspect = posterAspect(d.aspect)) {
  const { width: W, minHeight, wide: wideLimit } = ASPECTS[aspect];
  const CW = W - 2 * M;
  const chrome = STYLES[style].chrome;
  const items: Item[] = [];
  let y = 0;
  const text = (x: number, top: number, width: number, s: string, size: number, weight: number, color: Color, anchor: 'start' | 'middle' | 'end' = 'start', spacing = 0): Block => {
    const bold = weight >= 600;
    const lines = wrap(s, width, size, bold, (t) => measure(t, size, bold) + spacing * t.length);
    const lh = size * LH;
    const ax = anchor === 'middle' ? x + width / 2 : anchor === 'end' ? x + width : x;
    return { h: lines.length * lh, items: lines.length ? [{ kind: 'text', x: ax, y: top, lines, size, weight, color, anchor, lh, spacing }] : [] };
  };
  const unverified = (c: Cited, x: number, y: number): Item[] => (c.verified ? [] : [{ kind: 'mark', x, y, tip: `This passage was not found in ${c.source}. Check it before trusting it.` }]);
  const add = (b: Block, x = M) => {
    items.push(...move(b.items, x, y));
    y += b.h;
  };
  const num = (i: number, x: number, y: number, size = 48): Item[] => [
    { kind: 'rect', x, y, w: size, h: size, r: size / 2, fill: 'accent' },
    { kind: 'text', x: x + size / 2, y: y + (size - 22 * LH) / 2, lines: [String(i + 1)], size: 22, weight: 700, color: 'onAccent', anchor: 'middle', lh: 22 * LH, spacing: 0 },
  ];
  // an inner card's outline: none inside report's black-lined panels, where it was too heavy
  const outline = (fill: Color): Color | undefined => (fill === 'card' && chrome !== 'report' ? 'line' : undefined);
  // cards side by side in rows, the cards of a row as tall as the tallest
  const grid = (cards: Block[], columns: number, width: number, gap: number, fill: Color | null = 'card'): Block => {
    const cw = (width - (columns - 1) * gap) / columns;
    let top = 0;
    const out: Item[] = [];
    for (let r = 0; r < cards.length; r += columns) {
      const row = cards.slice(r, r + columns);
      const h = Math.max(...row.map((c) => c.h));
      row.forEach((c, i) => out.push(...(fill ? [{ kind: 'rect', x: i * (cw + gap), y: top, w: cw, h, r: 14, fill, stroke: outline(fill), sw: 1 } as const] : []), ...move(c.items, i * (cw + gap), top)));
      top += h + gap;
    }
    return { h: Math.max(0, top - gap), items: out };
  };

  // --- the app's own layouts of a part, `w` wide

  // a card with its icon in a box: the text under it, or beside it (and on the accent: the spotlight's first)
  const pointCard = (p: Point, cw: number, beside: boolean, hero = false): Block => {
    const [hs, bs, ink] = hero ? [26, 19, 'onAccent' as const] : [20, 16, 'ink' as const];
    const heading = text(20 + 48 + 14, 20, cw - 40 - 62 - 14, p.heading, hs, 700, ink);
    const [left, top] = beside ? [20 + 48 + 14, 20 + heading.h + 4] : [20, 20 + Math.max(48, heading.h) + 10];
    const body = text(left, top, cw - left - 20, p.text, bs, 400, ink);
    return {
      h: Math.max(top + body.h, 20 + 48) + 20,
      items: [
        { kind: 'rect', x: 20, y: 20, w: 48, h: 48, r: 12, fill: 'soft' },
        { kind: 'icon', name: p.icon, x: 20 + 11, y: 20 + 11, size: 26, color: 'accent' },
        ...heading.items,
        ...body.items,
        ...unverified(p, cw - 18, 18),
      ],
    };
  };
  const cols = (w: number, n: number) => (w >= 600 ? n : 1);
  const own: Record<string, (s: Section, w: number) => Block> = {
    grid: (s, w) => {
      const c = cols(w, 2);
      return grid(s.points!.map((p) => pointCard(p, (w - (c - 1) * 16) / c, false)), c, w, 16);
    },
    list: (s, w) => grid(s.points!.map((p) => pointCard(p, w, true)), 1, w, 12),
    trio: (s, w) => {
      const c = cols(w, 3);
      const cw = (w - (c - 1) * 16) / c;
      return grid(
        s.points!.map((p): Block => {
          const heading = text(20, 20 + 60 + 12, cw - 40, p.heading, 20, 700, 'ink', 'middle');
          const body = text(20, 20 + 60 + 12 + heading.h + 6, cw - 40, p.text, 16, 400, 'ink', 'middle');
          return {
            h: 20 + 60 + 12 + heading.h + 6 + body.h + 20,
            items: [{ kind: 'rect', x: (cw - 60) / 2, y: 20, w: 60, h: 60, r: 30, fill: 'soft' }, { kind: 'icon', name: p.icon, x: (cw - 32) / 2, y: 20 + 14, size: 32, color: 'accent' }, ...heading.items, ...body.items, ...unverified(p, cw - 18, 18)],
          };
        }),
        c,
        w,
        16,
      );
    },
    numbered: (s, w) => {
      const c = cols(w, 2);
      const cw = (w - (c - 1) * 32) / c;
      return grid(
        s.points!.map((p, i): Block => {
          const n = text(0, 14, cw, String(i + 1).padStart(2, '0'), 44, 800, 'accent');
          const heading = text(0, 14 + n.h, cw, p.heading, 20, 700, 'ink');
          const body = text(0, 14 + n.h + heading.h + 4, cw, p.text, 16, 400, 'ink');
          return { h: 14 + n.h + heading.h + 4 + body.h, items: [{ kind: 'line', x1: 0, y1: 0, x2: cw, y2: 0, color: 'accent', width: 3 }, ...n.items, ...heading.items, ...body.items, ...unverified(p, cw - 10, 30)] };
        }),
        c,
        w,
        28,
        null,
      );
    },
    timeline: (s, w) => {
      // cards on either side of a line down the middle, room around the dots, each a step lower than the last and below the
      // one before it on its side
      const gap = 128;
      const cw = (w - gap) / 2;
      const tops: number[] = [];
      const bottoms: number[] = [];
      const cards: Item[] = [];
      const dots: Item[] = [];
      s.points!.forEach((p, i) => {
        const heading = text(20, 20, cw - 40, p.heading, 20, 700, 'ink');
        const body = text(20, 20 + heading.h + 4, cw - 40, p.text, 16, 400, 'ink');
        const h = 20 + heading.h + 4 + body.h + 20;
        const top = i ? Math.max(tops[i - 1] + 96, i > 1 ? bottoms[i - 2] + 24 : 0) : 0;
        const x = i % 2 ? cw + gap : 0;
        tops.push(top);
        bottoms.push(top + h);
        cards.push({ kind: 'rect', x, y: top, w: cw, h, r: 14, fill: 'card', stroke: outline('card'), sw: 1 }, ...move([...heading.items, ...body.items, ...unverified(p, cw - 18, 18)], x, top));
        dots.push({ kind: 'rect', x: w / 2 - 24, y: top, w: 48, h: 48, r: 24, fill: 'accent' }, { kind: 'icon', name: p.icon, x: w / 2 - 13, y: top + 11, size: 26, color: 'onAccent' });
      });
      // the line goes under the dots: drawn first
      return { h: Math.max(...bottoms), items: [{ kind: 'line', x1: w / 2, y1: 24, x2: w / 2, y2: tops[tops.length - 1] + 24, color: 'soft', width: 4 }, ...cards, ...dots] };
    },
    spotlight: (s, w) => {
      const [first, ...rest] = s.points!;
      const hero = grid([pointCard(first, w, true, true)], 1, w, 0, 'accent');
      const c = cols(w, rest.length % 3 ? 2 : 3);
      const others = grid(rest.map((p) => pointCard(p, (w - (c - 1) * 16) / c, false)), c, w, 16);
      return { h: hero.h + 16 + others.h, items: [...hero.items, ...move(others.items, 0, hero.h + 16)] };
    },
    across: (s, w) => {
      const n = s.steps!.length;
      const cw = (w - (n - 1) * 16) / n;
      const at = (i: number) => i * (cw + 16);
      const parts = s.steps!.map((st, i) => {
        const label = text(at(i), 48 + 12, cw, st.label, 18, 700, 'ink', 'middle');
        return { label, body: text(at(i), 48 + 12 + label.h + 4, cw, st.text, 15, 400, 'ink', 'middle') };
      });
      // the lines go under the circles: drawn first
      const row: Item[] = parts.slice(1).map((_, i) => ({ kind: 'line', x1: at(i) + cw / 2 + 24, y1: 24, x2: at(i + 1) + cw / 2 - 24, y2: 24, color: 'soft', width: 4 }));
      parts.forEach((p, i) => row.push(...num(i, at(i) + cw / 2 - 24, 0), ...p.label.items, ...p.body.items));
      return { h: 48 + 12 + Math.max(...parts.map((p) => p.label.h + 4 + p.body.h)), items: row };
    },
    down: (s, w) => {
      let top = 0;
      const out: Item[] = [];
      s.steps!.forEach((st, i, all) => {
        const label = text(64, 0, w - 64, st.label, 18, 700, 'ink');
        const body = text(64, label.h + 2, w - 64, st.text, 16, 400, 'ink');
        const h = Math.max(48, label.h + 2 + body.h);
        if (i < all.length - 1) out.push({ kind: 'line', x1: 24, y1: top + 48, x2: 24, y2: top + h + 18, color: 'soft', width: 4 });
        out.push(...num(i, 0, top), ...move([...label.items, ...body.items], 0, top));
        top += h + 18;
      });
      return { h: top - 18, items: out };
    },
    table: (s, w) => {
      const { columns, rows } = s.compare!;
      const lw = Math.min(200, w * 0.3);
      const cw = (w - lw) / 2;
      const x = [lw, lw + cw];
      const heads = columns.map((c, i) => text(x[i] + 14, 12, cw - 28, c, 17, 700, 'onAccent'));
      const headH = Math.max(...heads.map((c) => c.h)) + 24;
      const out: Item[] = [{ kind: 'rect', x: 0, y: 0, w, h: headH, r: 10, fill: 'accent' }, ...heads.flatMap((c) => c.items)];
      let top = headH;
      rows.forEach((row, ri) => {
        const label = text(14, 0, lw - 28, row.label, 16, 700, 'ink');
        const cells = row.cells.map((c, i) => text(x[i] + 14, 0, cw - 28, c, 16, 400, 'ink'));
        const h = Math.max(label.h, ...cells.map((c) => c.h)) + 22;
        out.push({ kind: 'rect', x: 0, y: top, w, h, r: 0, fill: ri % 2 ? 'bg' : 'card', stroke: 'line', sw: 1 }, ...move(label.items, 0, top + 11), ...cells.flatMap((c) => move(c.items, 0, top + 11)));
        top += h;
      });
      return { h: top, items: out };
    },
  };
  // a part `inner` wide: an own layout drawn, or an AntV card scaled to fit, never above its own size by more than a little
  const body = (s: Section) => (inner: number): Block => {
    if (!s.antv) return own[s.variant](s, inner);
    const { w, h } = sizes[s.key] ?? { w: inner, h: 0 };
    const k = Math.min(inner / w, 1.15); // never shrunk to save height: a long poster is fine, small words are not
    return { h: h * k, items: [{ kind: 'embed', key: s.key, x: (inner - w * k) / 2, y: 0, w: w * k, h: h * k }] };
  };
  const half = (s: Section) => {
    if (s.antv) return (sizes[s.key]?.w ?? 0) <= wideLimit;
    if (aspect === 'landscape') return s.variant !== 'trio' && s.variant !== 'timeline' && s.variant !== 'spotlight';
    if (aspect === 'square') return HALF.has(s.variant) || s.variant === 'table' || s.variant === 'grid';
    return HALF.has(s.variant);
  };

  // header
  if (chrome === 'dashboard') {
    const title = text(M + 40, 64, CW - 80, d.title, 44, 800, 'ink', 'middle');
    const sub = d.subtitle ? text(M + 40, 64 + title.h + 12, CW - 80, d.subtitle, 20, 400, 'muted', 'middle') : null;
    items.push(...title.items, ...(sub?.items ?? []));
    y = 64 + title.h + (sub ? 12 + sub.h : 0) + 40;
  } else if (chrome === 'report') {
    items.push({ kind: 'line', x1: M, y1: 40, x2: W - M, y2: 40, color: 'line', width: 1.5 });
    const title = text(M, 64, CW, d.title, 46, 300, 'ink');
    const sub = d.subtitle ? text(M, 64 + title.h + 14, CW, `→  ${d.subtitle}`, 19, 400, 'muted') : null;
    items.push(...title.items, ...(sub?.items ?? []));
    y = 64 + title.h + (sub ? 14 + sub.h : 0) + 24;
    items.push({ kind: 'line', x1: M, y1: y, x2: W - M, y2: y, color: 'line', width: 1.5 });
    y += 40;
  } else {
    items.push({ kind: 'rect', x: W / 2 - 36, y: 56, w: 72, h: 6, r: 3, fill: 'accent' });
    const title = text(M, 84, CW, d.title.toLocaleUpperCase(), 52, 900, 'ink', 'middle');
    const sub = d.subtitle ? text(M + 60, 84 + title.h + 16, CW - 120, d.subtitle, 20, 400, 'muted', 'middle') : null;
    items.push(...title.items, ...(sub?.items ?? []));
    y = 84 + title.h + (sub ? 16 + sub.h : 0) + 48;
  }

  // a panel: a card (dashboard: heading on top; report: a pill on its edge) or, for insights, a numbered section
  let pills = 0;
  const panel = (s: Section | null, width: number, n: number, content: (inner: number) => Block, right = false): Block => {
    if (chrome === 'insights') {
      const label = s?.heading ? `${String(n).padStart(2, '0')}   ${s.heading.toLocaleUpperCase()}` : '';
      const head = label ? text(0, 14, width, label, 17, 700, 'ink', right ? 'end' : 'start', 4) : { h: 0, items: [] };
      const top = label ? 14 + head.h + 18 : 0;
      const b = content(width);
      const rule: Item[] = label ? [{ kind: 'line', x1: right ? width - 220 : 0, y1: 0, x2: right ? width : 220, y2: 0, color: 'ink', width: 1.5 }] : [];
      return { h: top + b.h, items: [...rule, ...head.items, ...move(b.items, 0, top), ...(s?.cite ? unverified(s.cite, width - 12, 12) : [])] };
    }
    const inner = width - 2 * PAD;
    let top = PAD;
    const head: Item[] = [];
    if (chrome === 'dashboard') {
      const h = s?.heading ? text(PAD, PAD, inner, s.heading, 21, 700, 'ink', 'middle') : null;
      head.push(...(h?.items ?? []));
      top += h ? h.h + 14 : 0;
    } else if (s?.heading) {
      const label = wrap(s.heading, inner - 40, 16, true, measure)[0] ?? '';
      const pw = measure(label, 16, true) + 40;
      head.push({ kind: 'rect', x: (width - pw) / 2, y: -18, w: pw, h: 36, r: 18, fill: pills++ % 2 ? 'accent2' : 'accent' }, { kind: 'text', x: width / 2, y: -18 + (36 - 16 * LH) / 2, lines: [label], size: 16, weight: 700, color: 'onAccent', anchor: 'middle', lh: 16 * LH, spacing: 0 });
      top = 36;
    }
    const b = content(inner);
    const h = top + b.h + PAD;
    const card: Item = { kind: 'rect', x: 0, y: 0, w: width, h, r: chrome === 'report' ? 12 : 18, fill: 'panel', stroke: 'line', sw: chrome === 'report' ? 1.5 : 1 };
    return { h, items: [card, ...head, ...move(b.items, PAD, top), ...(s?.cite ? unverified(s.cite, width - 14, 14) : [])] };
  };

  // the headline numbers: a ring for a percentage, else the number big; on their own or each on a card, at random
  const onCards = seeded(`${seedOf(d)}#stats`)() < 0.5;
  const stats = (inner: number): Block => {
    const gap = onCards ? 14 : 0;
    const cw = Math.min(260, (inner - (d.stats.length - 1) * gap) / d.stats.length); // a few numbers are not stretched across the page
    const x0 = (inner - d.stats.length * cw - (d.stats.length - 1) * gap) / 2;
    const tall = Math.max(...d.stats.map((s) => (s.value.match(PERCENT) ? 120 : 64) + text(0, 0, cw - 16, s.label, 16, 400, 'muted').h)) + (onCards ? 28 : 0);
    const cells = d.stats.map((s, i): Item[] => {
      const x = x0 + i * (cw + gap);
      const t = onCards ? 14 : 0;
      const pct = s.value.match(PERCENT);
      const label = text(x + 8, t + (pct ? 120 : 64), cw - 16, s.label, 16, 400, 'muted', 'middle');
      const card: Item[] = onCards ? [{ kind: 'rect', x, y: 0, w: cw, h: tall, r: 14, fill: 'card', stroke: outline('card'), sw: 1 }] : [];
      if (pct) {
        const v = Math.min(100, parseFloat(pct[1].replace(',', '.')));
        return [...card, { kind: 'ring', x: x + cw / 2, y: t + 52, r: 44, width: 12, pct: v / 100 }, { kind: 'text', x: x + cw / 2, y: t + 52 - (22 * LH) / 2, lines: [s.value], size: 22, weight: 800, color: 'ink', anchor: 'middle', lh: 22 * LH, spacing: 0 }, ...label.items, ...unverified(s, x + cw - 10, 10)];
      }
      let size = 44;
      while (size > 22 && measure(s.value, size, true) > cw - 24) size -= 2;
      return [...card, { kind: 'text', x: x + cw / 2, y: t + 4 + (44 - size) * LH * 0.5, lines: [s.value], size, weight: 800, color: chrome === 'insights' ? 'ink' : 'accent2', anchor: 'middle', lh: size * LH, spacing: 0 }, ...label.items, ...unverified(s, x + cw - 10, 10)];
    });
    return { h: tall, items: cells.flat() };
  };

  const ygap = chrome === 'insights' ? 44 : GAP + (chrome === 'report' ? 16 : 0); // room for the next pill or label
  if (d.stats.length) {
    add(panel(null, CW, 0, stats));
    y += ygap;
  }

  // the parts in order, two to a row when both fit half the page (the shorter one grows to the other's height, an AntV card
  // kept in its middle), else across the page
  let n = 0;
  const halfW = (CW - GAP) / 2;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const t = sections[i + 1];
    const pair = t && half(s) && half(t) ? [panel(s, halfW, n + 1, body(s)), panel(t, halfW, n + 2, body(t), true)] : null;
    // a pair of very different heights would leave half a panel empty: each goes across instead
    if (pair && Math.max(...pair.map((b) => b.h)) <= 1.5 * Math.min(...pair.map((b) => b.h))) {
      n += 2;
      const h = Math.max(...pair.map((b) => b.h));
      pair.forEach((b, c) => {
        const grow = h - b.h;
        const box = b.items[0];
        if (grow > 0 && chrome !== 'insights' && box.kind === 'rect') {
          box.h += grow;
          b.items = b.items.map((it) => (it.kind === 'embed' ? { ...it, y: it.y + grow / 2 } : it));
        }
        items.push(...move(b.items, M + c * (halfW + GAP), y));
      });
      y += h + ygap;
      i++;
      continue;
    }
    add(panel(s, CW, ++n, body(s)));
    y += ygap;
  }
  y += GAP + 8 - ygap;

  // the takeaway
  if (chrome === 'insights') {
    const t = text(40, 22, CW - 80, d.takeaway, 22, 600, 'onAccent', 'middle');
    const h = t.h + 44;
    add({ h, items: [{ kind: 'rect', x: 0, y: 0, w: CW, h, r: Math.min(h / 2, 36), fill: 'ink' }, ...t.items] });
  } else {
    const t = text(28 + 36 + 20, 28, CW - 28 - 36 - 20 - 28, d.takeaway, 24, 700, 'ink');
    const h = Math.max(36, t.h) + 56;
    add({ h, items: [{ kind: 'rect', x: 0, y: 0, w: CW, h, r: 16, fill: 'soft' }, { kind: 'icon', name: 'lightbulb', x: 28, y: (h - 36) / 2, size: 36, color: 'accent' }, ...move(t.items, 0, (Math.max(36, t.h) - t.h) / 2)] });
  }
  y += 32;

  // where it all came from
  const pages = new Map<string, Set<number>>(); // each file once, with the pages cited
  for (const c of [...d.stats, ...d.points, ...(d.groups ?? []).flatMap((g) => g.points), ...(d.charts ?? [])]) if (c.source) (pages.get(c.source) ?? pages.set(c.source, new Set()).get(c.source)!).add(c.page ?? 0);
  const sources = [...pages].map(([file, p]) => {
    const pg = [...p].filter(Boolean).sort((a, b) => a - b);
    return pg.length ? `${file}, page${pg.length > 1 ? 's' : ''} ${pg.join(', ')}` : file;
  });
  if (sources.length) {
    items.push({ kind: 'line', x1: M, y1: y - 16, x2: W - M, y2: y - 16, color: 'line', width: 1 });
    const head = text(0, 0, CW, 'Sources', 16, 700, 'muted');
    const list = text(0, head.h + 4, CW, sources.join(' · '), 15, 400, 'muted');
    add({ h: head.h + 4 + list.h, items: [...head.items, ...list.items] });
    y += 32;
  }
  y += 8;
  const height = Math.max(Math.ceil(y), minHeight);
  if (chrome === 'insights') items.unshift({ kind: 'grid', x: 0, y: 0, w: W, h: height, step: 40 });
  return { width: W, height, items };
}
