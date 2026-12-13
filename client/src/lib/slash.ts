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

// Finds the first standalone "/command" (at the start or after whitespace, never inside a path or URL),
// returning the matched command and the remaining text with that token removed.
export function findCommand<T extends { name: string }>(text: string, commands: T[]): { command: T; rest: string } | null {
  for (const m of text.matchAll(/(?:^|\s)\/(\S+)/g)) {
    const command = commands.find((c) => c.name === m[1]);
    if (!command) continue;
    const tokenStart = m.index + m[0].indexOf('/');
    const before = text.slice(0, tokenStart).trimEnd();
    const after = text.slice(tokenStart + 1 + m[1].length).trimStart();
    const rest = before && after ? `${before} ${after}` : before || after;
    return { command, rest };
  }
  return null;
}
