import type { Cited, InfographicContent } from '@/types.ts';

// An infographic as boxes and text on a poster 1080 px wide, as tall as its content: header, headline numbers, the main
// ideas (in one of six layouts), an optional process and comparison, the takeaway, the sources. Pure: `measure` says how wide a text
// is (the view passes the browser's, with the font it draws with), and what comes out is positions, not pixels, so the
// view (components/notebooks/Infographic.tsx) and the files draw the same thing.
export const WIDTH = 1080;
const M = 48; // margin
const CW = WIDTH - 2 * M;
const GAP = 32; // between sections
const LH = 1.35; // line height, times the font size

export type Measure = (text: string, size: number, bold: boolean) => number;
export type Color = 'accent' | 'accentSoft' | 'onAccent' | 'ink' | 'muted' | 'card' | 'line' | 'bg' | 'amber';
export type Item =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r: number; fill: Color; stroke?: Color }
  | { kind: 'text'; x: number; y: number; lines: string[]; size: number; bold: boolean; color: Color; anchor: 'start' | 'middle'; lh: number } // y: top of the first line
  | { kind: 'icon'; name: string; x: number; y: number; size: number; color: Color }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: Color; width: number }
  | { kind: 'mark'; x: number; y: number; tip: string }; // a passage that was not found in its source

// Colours for each theme: the accent changes, the rest is shared. All the text pairs have a contrast of at least 4.5.
const BASE = { ink: '#111827', muted: '#4b5563', card: '#f8fafc', line: '#e2e8f0', bg: '#ffffff', onAccent: '#ffffff', amber: '#f59e0b' };
export const THEMES = {
  blue: { ...BASE, accent: '#1d4ed8', accentSoft: '#dbeafe' },
  green: { ...BASE, accent: '#047857', accentSoft: '#d1fae5' },
  orange: { ...BASE, accent: '#b45309', accentSoft: '#ffedd5' },
  purple: { ...BASE, accent: '#6d28d9', accentSoft: '#ede9fe' },
  dark: { ink: '#f1f5f9', muted: '#94a3b8', card: '#1e293b', line: '#334155', bg: '#0f172a', onAccent: '#0f172a', amber: '#f59e0b', accent: '#38bdf8', accentSoft: '#0c4a6e' },
} satisfies Record<string, Record<Color, string>>;
export type ThemeName = keyof typeof THEMES;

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

type Point = InfographicContent['points'][number];

// A piece of the poster, positions from its own top left; `h` is its height.
interface Block {
  h: number;
  items: Item[];
}
const move = (items: Item[], dx: number, dy: number): Item[] =>
  items.map((i) => (i.kind === 'line' ? { ...i, x1: i.x1 + dx, x2: i.x2 + dx, y1: i.y1 + dy, y2: i.y2 + dy } : { ...i, x: i.x + dx, y: i.y + dy }));

export function layoutInfographic(d: InfographicContent, measure: Measure) {
  const items: Item[] = [];
  let y = 0;
  const text = (x: number, top: number, width: number, s: string, size: number, bold: boolean, color: Color, anchor: 'start' | 'middle' = 'start'): Block => {
    const lines = wrap(s, width, size, bold, measure);
    const lh = size * LH;
    return { h: lines.length * lh, items: [{ kind: 'text', x: anchor === 'middle' ? x + width / 2 : x, y: top, lines, size, bold, color, anchor, lh }] };
  };
  const unverified = (c: Cited, x: number, y: number): Item[] => (c.verified ? [] : [{ kind: 'mark', x, y, tip: `Not verified: this passage was not found in ${c.source}` }]);
  // cards side by side in rows, the cards of a row as tall as the tallest
  const grid = (cards: Block[], columns: number, width: number, gap: number, fill: Color | null = 'card') => {
    const cw = (width - (columns - 1) * gap) / columns;
    let top = 0;
    const out: Item[] = [];
    for (let r = 0; r < cards.length; r += columns) {
      const row = cards.slice(r, r + columns);
      const h = Math.max(...row.map((c) => c.h));
      row.forEach((c, i) => out.push(...(fill ? [{ kind: 'rect', x: i * (cw + gap), y: top, w: cw, h, r: 16, fill, stroke: fill === 'card' ? 'line' : undefined } as const] : []), ...move(c.items, i * (cw + gap), top)));
      top += h + gap;
    }
    return { h: top - gap, items: out, cw };
  };
  const add = (b: Block, x = M) => {
    items.push(...move(b.items, x, y));
    y += b.h;
  };

  // header
  const pad = 56;
  const title = text(M, pad, CW, d.title, 46, true, 'onAccent');
  const subtitle = d.subtitle ? text(M, pad + title.h + 14, CW, d.subtitle, 22, false, 'onAccent') : null;
  const header = pad + title.h + (subtitle ? 14 + subtitle.h : 0) + pad;
  items.push({ kind: 'rect', x: 0, y: 0, w: WIDTH, h: header, r: 0, fill: 'accent' }, ...title.items, ...(subtitle?.items ?? []));
  y = header + GAP;

  // headline numbers
  if (d.stats.length) {
    const sw = (CW - (d.stats.length - 1) * 20) / d.stats.length;
    const cards = d.stats.map((s): Block => {
      let size = 44;
      while (size > 22 && measure(s.value, size, true) > sw - 40) size -= 2;
      const label = text(20, 20 + size * LH + 4, sw - 40, s.label, 17, false, 'muted', 'middle');
      return {
        h: 20 + size * LH + 4 + label.h + 20,
        items: [{ kind: 'text', x: sw / 2, y: 20, lines: [s.value], size, bold: true, color: 'accent', anchor: 'middle', lh: size * LH }, ...label.items, ...unverified(s, sw - 18, 18)],
      };
    });
    const g = grid(cards, d.stats.length, CW, 20);
    add(g);
    y += GAP;
  }

  // the main ideas: cards in two columns (grid), one wide card each (list), three columns (trio), along a line (timeline),
  // big numbers without cards (numbered), or the first one big and the rest under it (spotlight)
  {
    const style = d.layout ?? 'grid';
    const width = (columns: number, gap: number) => (CW - (columns - 1) * gap) / columns;
    // a card with its icon in a box: the text under it (grid) or beside it (list, and the spotlight's first, on the accent)
    const iconCard = (p: Point, cw: number, beside: boolean, hero = false): Block => {
      const [hs, bs, ink] = hero ? [28, 20, 'onAccent' as const] : [22, 18, 'ink' as const];
      const heading = text(24 + 52 + 16, 24, cw - 48 - 68 - 20, p.heading, hs, true, ink);
      const [left, top] = beside ? [24 + 52 + 16, 24 + heading.h + 6] : [24, 24 + Math.max(52, heading.h) + 10];
      const body = text(left, top, cw - left - 24, p.text, bs, false, ink);
      return {
        h: Math.max(top + body.h, 24 + 52) + 24,
        items: [
          { kind: 'rect', x: 24, y: 24, w: 52, h: 52, r: 14, fill: 'accentSoft' },
          { kind: 'icon', name: p.icon, x: 24 + 12, y: 24 + 12, size: 28, color: 'accent' },
          ...heading.items,
          ...body.items,
          ...unverified(p, cw - 22, 22),
        ],
      };
    };
    if (style === 'timeline') {
      // cards on either side of a line down the middle, each a step lower than the last and below the one before it on its side
      const cw = (CW - 72) / 2;
      const tops: number[] = [];
      const bottoms: number[] = [];
      const cards: Item[] = [];
      const dots: Item[] = [];
      d.points.forEach((p, i) => {
        const heading = text(24, 24, cw - 48, p.heading, 22, true, 'ink');
        const body = text(24, 24 + heading.h + 6, cw - 48, p.text, 18, false, 'ink');
        const h = 24 + heading.h + 6 + body.h + 24;
        const top = i ? Math.max(tops[i - 1] + 76, i > 1 ? bottoms[i - 2] + 24 : 0) : 0;
        const x = i % 2 ? cw + 72 : 0;
        tops.push(top);
        bottoms.push(top + h);
        cards.push({ kind: 'rect', x, y: top, w: cw, h, r: 16, fill: 'card', stroke: 'line' }, ...move([...heading.items, ...body.items, ...unverified(p, cw - 22, 22)], x, top));
        dots.push({ kind: 'rect', x: CW / 2 - 26, y: top, w: 52, h: 52, r: 26, fill: 'accent' }, { kind: 'icon', name: p.icon, x: CW / 2 - 14, y: top + 12, size: 28, color: 'onAccent' });
      });
      // the line goes under the dots: drawn first
      add({ h: Math.max(...bottoms), items: [{ kind: 'line', x1: CW / 2, y1: 26, x2: CW / 2, y2: tops[tops.length - 1] + 26, color: 'accentSoft', width: 4 }, ...cards, ...dots] });
    } else if (style === 'numbered') {
      // no cards: a rule, a big number, the heading and the text, in two columns
      const cw = width(2, 40);
      const cards = d.points.map((p, i): Block => {
        const num = text(0, 16, cw, String(i + 1).padStart(2, '0'), 48, true, 'accent');
        const heading = text(0, 16 + num.h, cw, p.heading, 22, true, 'ink');
        const body = text(0, 16 + num.h + heading.h + 6, cw, p.text, 18, false, 'ink');
        return {
          h: 16 + num.h + heading.h + 6 + body.h,
          items: [{ kind: 'line', x1: 0, y1: 0, x2: cw, y2: 0, color: 'accent', width: 3 }, ...num.items, ...heading.items, ...body.items, ...unverified(p, cw - 10, 34)],
        };
      });
      add(grid(cards, 2, CW, 40, null));
    } else if (style === 'spotlight') {
      const [first, ...rest] = d.points;
      add(grid([iconCard(first, CW, true, true)], 1, CW, 0, 'accent'));
      y += 24;
      const columns = rest.length % 3 ? 2 : 3;
      add(grid(rest.map((p) => iconCard(p, width(columns, 24), false)), columns, CW, 24));
    } else if (style === 'trio') {
      // the icon big and centred on top, the words centred under it
      const cw = width(3, 24);
      const cards = d.points.map((p): Block => {
        const heading = text(24, 24 + 64 + 14, cw - 48, p.heading, 22, true, 'ink', 'middle');
        const body = text(24, 24 + 64 + 14 + heading.h + 8, cw - 48, p.text, 18, false, 'ink', 'middle');
        return {
          h: 24 + 64 + 14 + heading.h + 8 + body.h + 24,
          items: [
            { kind: 'rect', x: (cw - 64) / 2, y: 24, w: 64, h: 64, r: 32, fill: 'accentSoft' },
            { kind: 'icon', name: p.icon, x: (cw - 36) / 2, y: 24 + 14, size: 36, color: 'accent' },
            ...heading.items,
            ...body.items,
            ...unverified(p, cw - 22, 22),
          ],
        };
      });
      add(grid(cards, 3, CW, 24));
    } else {
      const [columns, gap] = style === 'list' ? [1, 16] : [2, 24];
      add(grid(d.points.map((p) => iconCard(p, width(columns, gap), style === 'list')), columns, CW, gap));
    }
    y += GAP;
  }

  // a process: in a row when short ("across"), else top to bottom
  if (d.steps) {
    const h = text(0, 0, CW, d.steps.heading, 28, true, 'accent');
    add(h);
    y += 18;
    const n = d.steps.items.length;
    if (d.steps.flow === 'across' && n <= 5) {
      const cw = (CW - (n - 1) * 24) / n;
      const at = (i: number) => i * (cw + 24);
      const cols = d.steps.items.map((s, i) => {
        const label = text(at(i), 48 + 14, cw, s.label, 20, true, 'ink', 'middle');
        return { label, body: text(at(i), 48 + 14 + label.h + 4, cw, s.text, 17, false, 'ink', 'middle') };
      });
      // the lines go under the circles: drawn first
      const row: Item[] = cols.slice(1).map((_, i) => ({ kind: 'line', x1: at(i) + cw / 2 + 24, y1: 24, x2: at(i + 1) + cw / 2 - 24, y2: 24, color: 'accentSoft', width: 4 }));
      cols.forEach((c, i) =>
        row.push(
          { kind: 'rect', x: at(i) + cw / 2 - 24, y: 0, w: 48, h: 48, r: 24, fill: 'accent' },
          { kind: 'text', x: at(i) + cw / 2, y: (48 - 22 * LH) / 2, lines: [String(i + 1)], size: 22, bold: true, color: 'onAccent', anchor: 'middle', lh: 22 * LH },
          ...c.label.items,
          ...c.body.items,
        ),
      );
      add({ h: 48 + 14 + Math.max(...cols.map((c) => c.label.h + 4 + c.body.h)), items: row });
      y += GAP;
    } else {
      d.steps.items.forEach((s, i, all) => {
        const label = text(72, 0, CW - 72, s.label, 20, true, 'ink');
        const body = text(72, label.h + 2, CW - 72, s.text, 18, false, 'ink');
        const rowH = Math.max(48, label.h + 2 + body.h);
        const num: Item[] = [
          { kind: 'rect', x: 0, y: 0, w: 48, h: 48, r: 24, fill: 'accent' },
          { kind: 'text', x: 24, y: (48 - 22 * LH) / 2, lines: [String(i + 1)], size: 22, bold: true, color: 'onAccent', anchor: 'middle', lh: 22 * LH },
        ];
        if (i < all.length - 1) num.push({ kind: 'line', x1: 24, y1: 48, x2: 24, y2: rowH + 20, color: 'accentSoft', width: 4 });
        // the line goes under the circles: draw it first
        add({ h: rowH + 20, items: [...num.slice(2), ...num.slice(0, 2), ...label.items, ...body.items] });
      });
      y += GAP - 20;
    }
  }

  // two things side by side
  if (d.compare) {
    add(text(0, 0, CW, d.compare.heading, 28, true, 'accent'));
    y += 18;
    const lw = 220;
    const cw = (CW - lw) / 2;
    const columns = [lw, lw + cw];
    const heads = d.compare.columns.map((c, i) => text(columns[i] + 16, 12, cw - 32, c, 18, true, 'onAccent'));
    const headH = Math.max(...heads.map((c) => c.h)) + 24;
    const table: Item[] = [{ kind: 'rect', x: 0, y: 0, w: CW, h: headH, r: 10, fill: 'accent' }, ...heads.flatMap((c) => c.items)];
    let top = headH;
    d.compare.rows.forEach((row, ri) => {
      const label = text(16, 0, lw - 32, row.label, 18, true, 'ink');
      const cells = row.cells.map((c, i) => text(columns[i] + 16, 0, cw - 32, c, 18, false, 'ink'));
      const h = Math.max(label.h, ...cells.map((c) => c.h)) + 24;
      table.push(
        { kind: 'rect', x: 0, y: top, w: CW, h, r: 0, fill: ri % 2 ? 'bg' : 'card', stroke: 'line' },
        ...move(label.items, 0, top + 12),
        ...cells.flatMap((c) => move(c.items, 0, top + 12)),
      );
      top += h;
    });
    add({ h: top, items: table });
    y += GAP;
  }

  // the takeaway
  {
    const body = text(28 + 36 + 20, 28, CW - 28 - 36 - 20 - 28, d.takeaway, 26, true, 'ink');
    const h = Math.max(36, body.h) + 56;
    add({
      h,
      items: [
        { kind: 'rect', x: 0, y: 0, w: CW, h, r: 20, fill: 'accentSoft' },
        { kind: 'icon', name: 'lightbulb', x: 28, y: (h - 36) / 2, size: 36, color: 'accent' },
        ...move(body.items, 0, (Math.max(36, body.h) - body.h) / 2),
      ],
    });
    y += GAP;
  }

  // where it all came from
  const pages = new Map<string, Set<number>>(); // each file once, with the pages cited
  for (const c of [...d.stats, ...d.points]) if (c.source) (pages.get(c.source) ?? pages.set(c.source, new Set()).get(c.source)!).add(c.page ?? 0);
  const sources = [...pages].map(([file, p]) => {
    const n = [...p].filter(Boolean).sort((x, y) => x - y);
    return n.length ? `${file}, page${n.length > 1 ? 's' : ''} ${n.join(', ')}` : file;
  });
  if (sources.length) {
    const head = text(0, 0, CW, 'Sources', 15, true, 'muted');
    const list = text(0, head.h + 4, CW, sources.join(' · '), 14, false, 'muted');
    items.push({ kind: 'line', x1: M, y1: y - GAP / 2, x2: WIDTH - M, y2: y - GAP / 2, color: 'line', width: 1 });
    add({ h: head.h + 4 + list.h, items: [...head.items, ...list.items] });
    y += GAP;
  }
  y += 8; // the bottom margin is GAP + 8

  return { width: WIDTH, height: Math.ceil(y), items };
}
