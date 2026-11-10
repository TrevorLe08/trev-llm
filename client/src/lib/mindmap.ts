import type { MindNode } from '@/types.ts';

// A mind map as boxes and links, left to right: one column for each level, the leaves one under the other, each node
// halfway up the nodes under it. The view (components/notebooks/MindMap.tsx) draws it with the theme's colours; svgString
// draws it with fixed ones, for the files.
export const NODE_W = 200;
const COL = NODE_W + 56; // from one column to the next
const SLOT = 64; // a leaf's height, with the space around it
const LINE_H = 16;
const CHARS = 26; // characters in a line of a label
const MAX_LINES = 3;
const PAD = 16;

export interface Placed {
  key: string; // the way down from the root, e.g. "0.2.1"; the root is ""
  labels: string[]; // the labels from the root to this node
  lines: string[];
  x: number;
  y: number;
  h: number;
  children: boolean; // has some (shown or not)
  open: boolean;
}
export interface Link {
  from: Placed;
  to: Placed;
}

// Chinese, Japanese and Korean characters are about twice as wide as Latin ones: each takes two places of a line.
const WIDE = /[ᄀ-ᇿ⺀-꓏가-힯豈-﫿＀-｠]/g;
const places = (s: string) => s.length + (s.match(WIDE)?.length ?? 0);
// The start of s that takes at most n places.
function fit(s: string, n: number) {
  let out = '';
  for (const ch of s) {
    if (places(out + ch) > n) break;
    out += ch;
  }
  return out;
}

// A label in lines of at most CHARS places, MAX_LINES lines at most (the last ends with "…" when it was cut).
export function wrapLabel(label: string) {
  const lines: string[] = [];
  let line = '';
  for (let w of label.split(/\s+/).filter(Boolean)) {
    // a word longer than a line (a link, a sentence written without spaces) goes on over the next lines
    while (places(w) > CHARS) {
      if (line) lines.push(line), (line = '');
      lines.push(fit(w, CHARS));
      w = w.slice(lines.at(-1)!.length);
    }
    if (line && places(line) + 1 + places(w) > CHARS) lines.push(line), (line = w);
    else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  if (lines.length > MAX_LINES) {
    lines.length = MAX_LINES;
    lines[MAX_LINES - 1] = fit(lines[MAX_LINES - 1], CHARS - 1).replace(/\s+$/, '') + '…';
  }
  return lines;
}

// The nodes that start open: the root and the first level, so three levels show.
export function initialOpen(root: MindNode) {
  const open = new Set(['']);
  root.children?.forEach((c, i) => c.children?.length && open.add(String(i)));
  return open;
}

// `isOpen(key)`: whether a node shows its children.
export function layoutTree(root: MindNode, isOpen: (key: string) => boolean) {
  const nodes: Placed[] = [];
  const links: Link[] = [];
  let leaves = 0;
  let deepest = 0;
  const place = (n: MindNode, depth: number, key: string, labels: string[]): Placed => {
    const open = !!n.children?.length && isOpen(key);
    const lines = wrapLabel(n.label);
    const h = lines.length * LINE_H + 16;
    const p: Placed = { key, labels, lines, x: PAD + depth * COL, y: 0, h, children: !!n.children?.length, open };
    nodes.push(p); // before its children: the order of the nodes is the reading order
    const kids = open ? n.children!.map((c, i) => place(c, depth + 1, key ? `${key}.${i}` : String(i), [...labels, c.label])) : [];
    const last = kids.at(-1);
    p.y = (last ? (kids[0].y + kids[0].h / 2 + last.y + last.h / 2) / 2 : PAD + leaves++ * SLOT + SLOT / 2) - h / 2;
    kids.forEach((k) => links.push({ from: p, to: k }));
    deepest = Math.max(deepest, depth);
    return p;
  };
  place(root, 0, '', [root.label]);
  return { nodes, links, width: PAD * 2 + deepest * COL + NODE_W, height: PAD * 2 + Math.max(1, leaves) * SLOT };
}

// A link from the right edge of a node to the left edge of its child, as a curve.
export const linkPath = ({ from, to }: Link) => {
  const x1 = from.x + NODE_W;
  const x2 = to.x;
  const y1 = from.y + from.h / 2;
  const y2 = to.y + to.h / 2;
  return `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LIGHT = { bg: '#ffffff', box: '#f1f5f9', line: '#cbd5e1', text: '#0f172a', link: '#94a3b8', root: '#2563eb', rootText: '#ffffff' };

// The tree as a standalone SVG file, on a white background.
export function svgString(g: ReturnType<typeof layoutTree>) {
  const c = LIGHT;
  const links = g.links.map((l) => `<path d="${linkPath(l)}" fill="none" stroke="${c.link}" stroke-width="1.5"/>`).join('');
  const boxes = g.nodes
    .map((n) => {
      const root = n.key === '';
      const text = n.lines.map((l, i) => `<tspan x="${n.x + NODE_W / 2}" y="${n.y + 8 + LINE_H * (i + 0.5)}" dy="0.35em">${esc(l)}</tspan>`).join('');
      return `<rect x="${n.x}" y="${n.y}" width="${NODE_W}" height="${n.h}" rx="8" fill="${root ? c.root : c.box}" stroke="${root ? c.root : c.line}"/><text text-anchor="middle" fill="${root ? c.rootText : c.text}">${text}</text>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${g.width}" height="${g.height}" viewBox="0 0 ${g.width} ${g.height}" font-family="Arial, sans-serif" font-size="13"><rect width="100%" height="100%" fill="${c.bg}"/>${links}${boxes}</svg>`;
}
