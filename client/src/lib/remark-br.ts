// Models write a little raw HTML: <br> inside table cells, <u>/<mark>/<sub>… for styling, <details><summary> to fold
// an answer. Raw HTML is never executed; this remark plugin turns <br> into a line break, a matched pair of
// whitelisted formatting tags (no attributes) into that element, and a <details> … </details> pair into a collapsible
// block with its summary as plain text. Every other tag stays escaped text.
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

const BR = /^<br\s*\/?>$/i;
const OPEN = /^<(u|ins|mark|sub|sup|kbd|del|s|strike|small|b|i|strong|em|abbr|cite|q|var|samp)>$/i;
// `<details>` (optionally `open`), maybe followed in the same HTML block by its `<summary>…</summary>`.
const DETAILS = /^<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?$/i;
const SUMMARY = /^<summary>([\s\S]*?)<\/summary>$/i;

const CLOSE = /^<\/(\w+)>$/;
const tagOf = (n: MdNode, re: RegExp) => (n.type === 'html' ? re.exec(n.value?.trim() ?? '')?.[1]?.toLowerCase() : undefined);
const html = (n: MdNode | undefined) => (n?.type === 'html' ? (n.value?.trim() ?? '') : '');
// Tags only: "a < b > c" in a summary is text.
const plain = (s: string) => s.replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi, '').trim();
// The node from `from` on that closes an open one, past the pairs opened and closed inside it.
function closing(kids: MdNode[], from: number, opens: (n: MdNode) => boolean, closes: (n: MdNode) => boolean) {
  let depth = 0;
  for (let j = from; j < kids.length; j++) {
    if (opens(kids[j])) depth++;
    else if (closes(kids[j]) && --depth < 0) return j;
  }
  return -1;
}

export default function remarkBr() {
  return (tree: MdNode) => {
    const walk = (node: MdNode) => {
      const kids = node.children;
      if (!kids) return;
      for (let i = 0; i < kids.length; i++) {
        const child = kids[i];
        if (child.type === 'html' && BR.test(child.value?.trim() ?? '')) {
          kids[i] = { type: 'break' };
          continue;
        }
        const details = DETAILS.exec(html(child));
        if (details) {
          let first = i + 1;
          let summary = details[2];
          const next = SUMMARY.exec(html(kids[first]));
          if (summary === undefined && next) [summary, first] = [next[1], first + 1];
          const end = closing(kids, first, (n) => /^<details\b/i.test(html(n)), (n) => /^<\/details>$/i.test(html(n)));
          if (end >= 0) {
            // remark-rehype renders a node with data.hName as that element (blockquote/emphasis just carry children).
            kids.splice(i, end - i + 1, {
              type: 'blockquote',
              data: { hName: 'details', hProperties: { open: !!details[1], className: 'my-3 rounded-lg border px-4 py-2 [&>:not(summary)]:my-2' } },
              children: [
                { type: 'emphasis', data: { hName: 'summary', hProperties: { className: 'cursor-pointer font-medium select-none' } }, children: [{ type: 'text', value: plain(summary ?? '') || 'Details' }] },
                ...kids.slice(first, end),
              ],
            });
            walk(kids[i]);
            continue;
          }
        }
        const tag = tagOf(child, OPEN);
        const end = tag ? closing(kids, i + 1, (n) => tagOf(n, OPEN) === tag, (n) => tagOf(n, CLOSE) === tag) : -1;
        if (tag && end > i) {
          kids.splice(i, end - i + 1, { type: 'emphasis', data: { hName: tag }, children: kids.slice(i + 1, end) });
        }
        walk(kids[i]);
      }
    };
    walk(tree);
  };
}
