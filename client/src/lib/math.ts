// Rewrites the LaTeX styles models produce into what remark-math parses reliably. Code is left untouched.
export function normalizeMath(md: string): string {
  // Odd parts are fenced or inline code (an unclosed fence while streaming runs to the end). A fence opens and closes only
  // at the start of a line, as in Markdown: a ```ui block's JSON may hold "```cpp" inside a string.
  return md
    .split(/((?:^|\n)[ \t]*```[\s\S]*?(?:\n[ \t]*```[ \t]*(?=\n|$)|$)|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : fixMath(part)))
    .join('');
}

function fixMath(s: string): string {
  return (
    s
      // \[..\] or $$..$$ that starts a line and ends a line (possibly several lines later) becomes a fenced display block.
      // remark-math only parses $$ alone on its own line: one-line $$x$$ renders inline and "$$\begin{aligned}..\end{aligned}$$" breaks.
      .replace(
        /^([ \t>]*)(?:\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$)[ \t]*$/gm,
        (_, pre: string, a?: string, b?: string) => `${pre}\n${pre}$$\n${pre}${(a ?? b ?? '').trim()}\n${pre}$$\n${pre}`,
      )
      .replace(/\\\[([\s\S]*?)\\\]/g, (_, m: string) => `$$${m}$$`)
      .replace(/\\\(([\s\S]*?)\\\)/g, (_, m: string) => `$${m}$`)
      // A bare | inside math (\ln|x|) would split a GFM table cell; \vert draws the same bar.
      .replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, (m) => m.replace(/(?<!\\)\|/g, '\\vert '))
  );
}

// The text of a ```ui block the reply ends inside (its fence not closed yet), else null. As in normalizeMath, a fence
// counts only at a line's start (the JSON may hold "```cpp" inside a string), and only a bare ``` closes one.
export function openUi(md: string): string | null {
  let open: { info: string; end: number } | null = null;
  for (const m of md.matchAll(/^[ \t]*```(.*)$/gm)) {
    if (!open) open = { info: m[1].trim(), end: m.index + m[0].length };
    else if (!m[1].trim()) open = null;
  }
  return open && /^ui\b/.test(open.info) ? md.slice(open.end + 1) : null;
}
