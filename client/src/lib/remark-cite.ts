// A notebook answer cites the passages it was given as [2], [1][3] or [2, 3]. This remark plugin turns each number into
// a link to #cite-N (the chat renders it as a button that opens the passage). Code and links are left alone; the
// server checks the same numbers (checkCites in server/src/chat/notebooks.ts).
interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
}

export const CITE = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\](?!\()/g;

function split(s: string): MdNode[] {
  const out: MdNode[] = [];
  let at = 0;
  for (const m of s.matchAll(CITE)) {
    if (m.index > at) out.push({ type: 'text', value: s.slice(at, m.index) });
    for (const n of m[1].split(',').map((x) => x.trim())) out.push({ type: 'link', url: `#cite-${n}`, children: [{ type: 'text', value: n }] });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ type: 'text', value: s.slice(at) });
  return out;
}

export default function remarkCite() {
  return (tree: MdNode) => {
    const walk = (node: MdNode) => {
      if (!node.children || node.type === 'link') return;
      node.children = node.children.flatMap((c) => {
        if (c.type === 'text') return split(c.value ?? '');
        walk(c);
        return [c];
      });
    };
    walk(tree);
  };
}
