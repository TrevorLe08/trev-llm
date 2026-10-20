// Rewrites the LaTeX styles models produce into what remark-math parses reliably. Code is left untouched.
export function normalizeMath(md: string): string {
  // Odd parts are fenced or inline code (an unclosed fence while streaming runs to the end).
  return md
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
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
