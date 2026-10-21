// The "/word" being typed at the caret: it starts the text or follows whitespace (so paths and URLs never match) and the
// caret sits at its end. Same word rule as the server's SKILL_TOKEN.
export function slashAt(text: string, caret: number): { start: number; query: string } | null {
  if (/\S/.test(text[caret] ?? ' ')) return null; // caret inside a word
  const m = /(?:^|\s)\/(\S*)$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[1].length - 1, query: m[1] } : null;
}

// Replaces the `len` characters at `start` with `word ` (the name picked after a command) and returns the new text and caret.
export function insertWord(text: string, start: number, len: number, word: string) {
  const before = text.slice(0, start) + `${word} `;
  return { text: before + text.slice(start + len).replace(/^ /, ''), caret: before.length };
}

// Replaces that word with `/name ` and returns the new text and caret.
export function insertSlash(text: string, at: { start: number; query: string }, name: string) {
  const before = text.slice(0, at.start) + `/${name} `;
  const after = text.slice(at.start + 1 + at.query.length).replace(/^ /, '');
  return { text: before + after, caret: before.length };
}

export const MAX_HELPER_TASKS = 20; // the server's limit for one /helper

// Who "/helper <who> <task>" runs, one name per task: "reader*2,writer" gives reader, reader, writer, and "all" is every
// helper once. Nothing when it names an unknown helper or asks for 0 or more than MAX_HELPER_TASKS. Same rule as the server's helperTasks.
export function helperTasks(spec: string, names: string[]): string[] | undefined {
  const out: string[] = [];
  for (const item of spec.split(',')) {
    const m = /^([a-z0-9_-]+)(?:\*(\d{1,2}))?$/.exec(item);
    const times = Number(m?.[2] ?? 1);
    const who = m?.[1] === 'all' ? names : m && names.includes(m[1]) ? [m[1]] : undefined;
    if (!who || times < 1) return;
    for (let i = 0; i < times; i++) out.push(...who);
  }
  return out.length <= MAX_HELPER_TASKS ? out : undefined;
}
