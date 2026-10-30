// Languages whose blocks are text rather than code: no line numbers, and numbers at their line starts are content.
export const PLAIN = new Set(['text', 'txt', 'plaintext', 'plain', 'csv', 'tsv', 'log', 'output', 'console']);

// A model sometimes writes the line numbers into the code (" 1  #include …"), which then get highlighted and copied with
// it. When every line starts with the next number, they are taken out (the block numbers its lines itself) and the
// first one is kept as where the numbering starts.
export function stripLineNumbers(code: string): { text: string; start: number } {
  const lines = code.split('\n');
  const nums = lines.map((l) => /^\s*(\d+)[.:|]?(?=\s|$)/.exec(l));
  if (lines.length < 3 || nums.some((m) => !m)) return { text: code, start: 1 };
  const start = Number(nums[0]![1]);
  if (nums.some((m, i) => Number(m![1]) !== start + i)) return { text: code, start: 1 };
  const rest = lines.map((l, i) => l.slice(nums[i]![0].length));
  const filled = rest.filter((r) => r.trim());
  if (!filled.length) return { text: code, start: 1 }; // only numbers: data, not numbered code
  // the gap after the number: the spaces every line has (the code's own indent is what is left), or one tab
  const tab = filled.every((r) => r.startsWith('\t'));
  const pad = tab ? 1 : Math.min(...filled.map((r) => /^ */.exec(r)![0].length));
  return { text: rest.map((r) => r.slice(Math.min(pad, r.length - r.trimStart().length))).join('\n'), start };
}
