// A deck the AI wrote is Markdown (server/src/chat/office.ts SLIDES_FORMAT): what comes before the first "## " is the
// cover (title, subtitle, Theme:, Icons:), each "## " starts a slide. Split here into those parts, so slides can be
// moved, copied and removed as text, and joined back with every other line as it was written.

export function splitDeck(md: string): { head: string; parts: string[] } {
  const lines = md.split(/(?<=\n)/);
  let fence: string | null = null; // a "## " inside a code block is code, not a slide
  let head = '';
  const parts: string[] = [];
  for (const line of lines) {
    const openFence: string | undefined = !fence ? /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1] : undefined;
    const closeFence: string | undefined = fence ? /^\s{0,3}(`{3,}|~{3,})[ \t]*\r?\n?$/.exec(line)?.[1] : undefined;
    if (openFence) fence = openFence;
    else if (closeFence && closeFence[0] === fence![0] && closeFence.length >= fence!.length) fence = null;
    if (!fence && /^##[ \t]/.test(line)) parts.push(line);
    else if (parts.length) parts[parts.length - 1] += line;
    else head += line;
  }
  return { head, parts };
}

// Replaces "## " at line start outside fenced code blocks with "### " so code comments stay intact.
export function sanitizeSlideBody(body: string): string {
  const lines = body.split(/(?<=\n)/);
  let fence: string | null = null;
  return lines
    .map((line) => {
      const openFence: string | undefined = !fence ? /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1] : undefined;
      const closeFence: string | undefined = fence ? /^\s{0,3}(`{3,}|~{3,})[ \t]*\r?\n?$/.exec(line)?.[1] : undefined;
      if (openFence) fence = openFence;
      else if (closeFence && closeFence[0] === fence![0] && closeFence.length >= fence!.length) fence = null;
      return !fence ? line.replace(/^##[ \t]/, '### ') : line;
    })
    .join('');
}

// each part ends with a blank line, so a part moved before another stays a paragraph of its own
const closed = (p: string) => p.replace(/\s*$/, '\n\n');
export const joinDeck = (head: string, parts: string[]) => ((head && parts.length && !head.endsWith('\n') ? `${head}\n\n` : head) + parts.map(closed).join('')).replace(/\n+$/, '\n');

export const titleOf = (part: string) => /^##[ \t]+([^\r\n]*)/.exec(part)?.[1].trim() || 'Untitled';

export function moveItem<T>(xs: T[], from: number, to: number) {
  const out = [...xs];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}
