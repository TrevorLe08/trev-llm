// The note editor's toolbar (components/notebooks/NoteEditor.tsx): each action reads the text and the selection and
// returns one edit, which the editor types in (so the browser's undo keeps working). Every mark toggles: applied again
// it is taken off.
export interface Edit {
  from: number;
  to: number;
  insert: string;
  select: [number, number]; // the selection afterwards
}

const ITALIC_NOT_BOLD = /^\*(?!\*)|^\*\*\*/; // "*x*" or "***x***" is italic, "**x**" is not

const wrapped = (t: string, mark: string) =>
  t.length > mark.length * 2 && t.startsWith(mark) && t.endsWith(mark) && (mark !== '*' || ITALIC_NOT_BOLD.test(t));

// Bold (**), italic (*), strikethrough (~~) or code (`) on the selection. Spaces at its edges stay outside the marks
// ("**word **" is not bold); a selection over several lines marks each line; marks just outside it count too.
export function inline(v: string, s: number, e: number, mark: string, placeholder = 'text'): Edit {
  const t = v.slice(s, e);
  if (!t.trim()) return { from: s, to: e, insert: mark + placeholder + mark, select: [s + mark.length, s + mark.length + placeholder.length] };
  const m = mark.length;
  if (v.slice(s - m, s) === mark && v.slice(e, e + m) === mark && !t.includes('\n') && (mark !== '*' || v[s - m - 1] !== '*' || v[s - m - 2] === '*'))
    return { from: s - m, to: e + m, insert: t, select: [s - m, e - m] };
  const parts = t.split('\n').map((line) => /^(\s*)(.*?)(\s*)$/.exec(line)!);
  const off = parts.every(([, , core]) => !core || wrapped(core, mark));
  const out = parts
    .map(([, lead, core, trail]) => {
      if (!core) return lead + trail;
      if (off) return lead + (mark === '`' ? core.replace(/^(`+) ?([\s\S]*?) ?\1$/, '$2') : core.slice(m, -m)) + trail;
      if (wrapped(core, mark)) return lead + core + trail; // mixed lines: the marked ones stay as they are
      const k = mark === '`' && core.includes('`') ? '`` ' : mark; // code holding a backtick: a longer fence
      return lead + k + core + [...k].reverse().join('') + trail;
    })
    .join('\n');
  return { from: s, to: e, insert: out, select: [s, s + out.length] };
}

// The whole lines the selection touches.
function block(v: string, s: number, e: number) {
  const from = v.lastIndexOf('\n', s - 1) + 1;
  const end = v.indexOf('\n', e > s && v[e - 1] === '\n' ? e - 1 : e);
  const to = end < 0 ? v.length : end;
  return { from, to, lines: v.slice(from, to).split('\n') };
}
const replaceBlock = (b: { from: number; to: number }, lines: string[]): Edit => {
  const insert = lines.join('\n');
  return { from: b.from, to: b.to, insert, select: [b.from, b.from + insert.length] };
};

const LINE = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+|\d{1,9}[.)]\s+)?(.*)$/;
const parse = (line: string) => {
  const [, indent, marker = '', rest] = LINE.exec(line)!;
  return { indent, marker, rest };
};
const isBullet = (m: string) => /^[-*+]\s/.test(m);
const isNumber = (m: string) => /^\d/.test(m);
const isQuote = (m: string) => m.startsWith('>');

// Bulleted or numbered list, quote, or heading (level 0: normal text) on every line the selection touches. Blank
// lines are left alone (a quote keeps them as ">" so it stays one quote); a list replaces the other kind of list.
export function lineStyle(v: string, s: number, e: number, kind: 'bullet' | 'number' | 'quote' | 'heading', level = 0): Edit {
  const b = block(v, s, e);
  const rows = b.lines.map(parse);
  const filled = rows.filter((r) => (r.marker + r.rest).trim());
  if (!filled.length) {
    const mark = kind === 'bullet' ? '- ' : kind === 'number' ? '1. ' : kind === 'quote' ? '> ' : level ? `${'#'.repeat(level)} ` : '';
    return { from: b.from, to: b.to, insert: mark, select: [b.from + mark.length, b.from + mark.length] };
  }
  if (kind === 'heading') // a heading replaces a heading or a list item; a quoted line stays quoted
    return replaceBlock(
      b,
      rows.map((r) => ((r.marker + r.rest).trim() ? `${r.indent}${isQuote(r.marker) ? r.marker : ''}${level ? `${'#'.repeat(level)} ` : ''}${r.rest}` : r.indent + r.marker + r.rest)),
    );
  const has = kind === 'bullet' ? isBullet : kind === 'number' ? isNumber : isQuote;
  const off = filled.every((r) => has(r.marker));
  let n = 0;
  const last = rows.findLastIndex((r) => (r.marker + r.rest).trim());
  return replaceBlock(
    b,
    rows.map((r, i) => {
      const blank = !(r.marker + r.rest).trim();
      if (off) return blank ? r.indent : r.indent + (has(r.marker) ? '' : r.marker) + r.rest;
      if (blank) return kind === 'quote' && i < last && i > rows.findIndex((x) => (x.marker + x.rest).trim()) ? `${r.indent}>` : r.indent;
      const keep = isQuote(r.marker) ? r.marker : ''; // a list replaces a list or a heading
      if (kind === 'quote') return `${r.indent}> ${r.marker}${r.rest}`;
      return `${r.indent}${kind === 'bullet' ? '- ' : `${++n}. `}${keep}${r.rest}`;
    }),
  );
}

// A fenced code block around the lines the selection touches, or taken off when they already are one.
export function codeBlock(v: string, s: number, e: number): Edit {
  const b = block(v, s, e);
  const [first, ...more] = b.lines;
  if (more.length && /^\s*(`{3,})/.test(first) && /^\s*`{3,}\s*$/.test(more.at(-1)!)) return replaceBlock(b, more.slice(0, -1));
  const text = b.lines.join('\n');
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1 > 3 ? longest + 1 : 3);
  if (!text.trim()) {
    const insert = `${fence}\ncode\n${fence}`;
    return { from: b.from, to: b.to, insert, select: [b.from + fence.length + 1, b.from + fence.length + 5] };
  }
  return replaceBlock(b, [fence, ...b.lines, fence]);
}

// A link: the selected words become its text, or a selected address its target.
export function link(v: string, s: number, e: number): Edit {
  const t = v.slice(s, e).trim();
  if (/^(https?:\/\/|www\.)\S+$/.test(t)) {
    const insert = `[link text](${t.startsWith('www.') ? `https://${t}` : t})`;
    return { from: s, to: e, insert, select: [s + 1, s + 10] };
  }
  const label = (t.replace(/\s*\n\s*/g, ' ') || 'link text').replace(/[[\]]/g, '\\$&');
  const insert = `[${label}](https://)`;
  return { from: s, to: e, insert, select: [s + label.length + 3, s + label.length + 11] };
}

// A divider on its own line after the line the caret is in, with a blank line around it ("---" right under text
// would make that text a heading).
export function divider(v: string, e: number): Edit {
  const end = v.indexOf('\n', e);
  const at = end < 0 ? v.length : end;
  const before = v.slice(0, at);
  const after = v.slice(at);
  const pre = !before.trim() ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const post = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const insert = `${pre}---${post}`;
  const caret = at + insert.length + (2 - post.length); // past the blank line, where the next text starts
  return { from: at, to: at, insert, select: [caret, caret] };
}

// The Markdown marks taken off the selection, or off the caret's line: headings, quotes, list markers, bold, italic,
// strikethrough, code, links. Single * and _ inside words (my_var, a*b) are left as they are.
export function clearMarks(v: string, s: number, e: number): Edit {
  const b = s === e ? block(v, s, e) : { from: s, to: e };
  const out = v
    .slice(b.from, b.to)
    .split('\n')
    .filter((l) => !/^\s*`{3,}[^`]*$/.test(l)) // code fences
    .map((l) => l.replace(/^(\s*)(?:#{1,6}\s+|>\s?|[-*+]\s+|\d{1,9}[.)]\s+)+/, '$1'))
    .join('\n')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(`+)(.+?)\1/g, (_, __, c: string) => c.trim())
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?=\S)(.+?)(?<=\S)\*(?!\w)/g, '$1$2')
    .replace(/(^|\W)_(?=\S)(.+?)(?<=\S)_(?!\w)/g, '$1$2');
  return { from: b.from, to: b.to, insert: out, select: [b.from, b.from + out.length] };
}

// Enter in a list or quote line: the next line starts the same way (a numbered list counts on). On a line that holds
// only its marker, Enter takes the marker off instead. null: an ordinary Enter.
export function enter(v: string, s: number, e: number): Edit | null {
  if (s !== e) return null;
  const from = v.lastIndexOf('\n', s - 1) + 1;
  const m = /^(\s*)([-*+]\s+|\d{1,9}[.)]\s+|>\s?)(.*)$/.exec(v.slice(from, s));
  if (!m) return null;
  const [, indent, marker, rest] = m;
  if (!rest.trim() && !v.slice(s, v.indexOf('\n', s) < 0 ? v.length : v.indexOf('\n', s)).trim())
    return { from, to: s, insert: indent, select: [from + indent.length, from + indent.length] };
  const next = /^\d/.test(marker) ? marker.replace(/\d+/, (d) => String(+d + 1)) : marker.startsWith('>') ? '> ' : marker;
  const insert = `\n${indent}${next}`;
  return { from: s, to: e, insert, select: [s + insert.length, s + insert.length] };
}
