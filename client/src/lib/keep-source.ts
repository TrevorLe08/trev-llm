import { marked } from 'marked';

type Block = { text: string; start: number; end: number };

// The top-level blocks of a Markdown text (headings, paragraphs, lists, tables…), each without its trailing blank
// lines, and where it sits in the text: the raws of marked's tokens put together give back the whole text.
function blocks(md: string): Block[] {
  const out: Block[] = [];
  let at = 0;
  for (const t of marked.lexer(md)) {
    const text = t.raw.trimEnd();
    if (t.type !== 'space' && text) out.push({ text, start: at, end: at + text.length });
    at += t.raw.length;
  }
  return out;
}

// The editor writes the whole document again its own way (blank lines, table padding, escapes) on each change. What
// it saves keeps the text as it was written for every block the user did not change: `src` is the text opened,
// `norm` the editor's writing of it before any change, `edited` its writing now. A block of `edited` that equals one
// of `norm` (matched in order) is put back as `src` wrote it, with the same spacing as before it when its neighbour
// was kept too. When `src` and `norm` do not have the same blocks (the editor merged or split some), `edited` as is.
export function keepSource(src: string, norm: string, edited: string) {
  if (edited === norm) return src;
  const a = blocks(src);
  const n = blocks(norm);
  const e = blocks(edited);
  if (a.length !== n.length || !e.length) return edited;
  // longest common run of blocks between norm and edited
  const lcs = Array.from({ length: n.length + 1 }, () => new Array<number>(e.length + 1).fill(0));
  for (let i = n.length - 1; i >= 0; i--)
    for (let j = e.length - 1; j >= 0; j--) lcs[i][j] = n[i].text === e[j].text ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const kept = new Map<number, number>(); // edited block → src block
  for (let i = 0, j = 0; i < n.length && j < e.length; )
    if (n[i].text === e[j].text) kept.set(j++, i++);
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  // the src block each edited one stands in for: itself when kept, or the next src block when that one was changed
  // (not kept anywhere), so a changed line keeps the spacing around it
  const used = new Set(kept.values());
  const slot: (number | undefined)[] = [];
  e.forEach((_, j) => {
    const next = j === 0 ? 0 : slot[j - 1] === undefined ? undefined : slot[j - 1]! + 1;
    slot[j] = kept.get(j) ?? (next !== undefined && next < a.length && !used.has(next) ? (used.add(next), next) : undefined);
  });
  let out = slot[0] === 0 ? src.slice(0, a[0].start) : '';
  e.forEach((b, j) => {
    const [prev, at] = [slot[j - 1], slot[j]];
    if (j > 0) out += prev !== undefined && at === prev + 1 ? src.slice(a[prev].end, a[at].start) : '\n\n';
    out += kept.has(j) ? a[kept.get(j)!].text : b.text;
  });
  const last = slot[e.length - 1];
  return out + (last === a.length - 1 ? src.slice(a[last].end) : '\n');
}
