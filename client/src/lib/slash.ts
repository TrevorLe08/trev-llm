// The "/word" being typed at the caret: it starts the text or follows whitespace (so paths and URLs never match) and the
// caret sits at its end. Same word rule as the server's SKILL_TOKEN.
export function slashAt(text: string, caret: number): { start: number; query: string } | null {
  if (/\S/.test(text[caret] ?? ' ')) return null; // caret inside a word
  const m = /(?:^|\s)\/(\S*)$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[1].length - 1, query: m[1] } : null;
}


// Takes that word out (a pick becomes a chip above the text) and returns the new text and caret.
export function takeSlash(text: string, at: { start: number; query: string }) {
  const before = text.slice(0, at.start);
  return { text: before + text.slice(at.start + 1 + at.query.length).replace(/^ /, ''), caret: before.length };
}
