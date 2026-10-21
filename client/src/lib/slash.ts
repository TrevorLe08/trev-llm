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
