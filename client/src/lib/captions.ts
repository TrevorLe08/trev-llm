const CAPTION = 90; // characters a subtitle shows at once: about two lines
const END_PUNCT = /[.!?…,:;—–]["”)]?$/;

function splitBalanced(sentence: string): string[] {
  const s = sentence.trim().replace(/\s+/g, ' ');
  if (!s) return [];
  if (s.length <= CAPTION) return [s];
  const pieces: string[] = [];
  let rem = s;
  let left = Math.ceil(rem.length / CAPTION);
  while (rem.length > CAPTION && left > 1) {
    const target = Math.ceil(rem.length / left);
    const maxRemaining = (left - 1) * CAPTION;
    const spaces: number[] = [];
    for (let i = 1; i < rem.length && i <= CAPTION; i++) {
      if (rem[i] === ' ') spaces.push(i);
    }
    if (!spaces.length) break;
    const fitting = spaces.filter((i) => rem.length - i - 1 <= maxRemaining);
    const pool = fitting.length ? fitting : spaces;
    const minClause = Math.floor(target * 0.55);
    const maxClause = Math.min(CAPTION, Math.ceil(target * 1.25));
    const clause = pool.filter((i) => i >= minClause && i <= maxClause && /[,;:—–]["”)]?$/.test(rem.slice(0, i)));
    const pickFrom = clause.length ? clause : pool;
    const best = pickFrom.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    pieces.push(rem.slice(0, best));
    rem = rem.slice(best + 1);
    left--;
  }
  if (rem.length <= CAPTION) {
    if (rem) pieces.push(rem);
    return pieces;
  }
  let line = '';
  for (const word of rem.split(' ')) {
    if (line && line.length + word.length + 1 > CAPTION) (pieces.push(line), (line = ''));
    line = line ? `${line} ${word}` : word;
  }
  if (line) pieces.push(line);
  return pieces;
}

// A narration as subtitles: its sentences, balanced across word breaks so a line never leaves a 1-2 word tail.
export function captionsOf(text: string) {
  const pieces: string[] = [];
  for (const sentence of text.trim().split(/(?<=[.!?…]["”)]?)\s+/)) {
    pieces.push(...splitBalanced(sentence));
  }
  return pieces;
}

type Marks = { start: number; end: number; pauses: number[] } | null | undefined; // server chat/speech.ts speechMarks

const spokenWeight = (p: string) => p.length + (/[.!?…]["”)]?$/.test(p) ? 10 : /[,;:—–]["”)]?$/.test(p) ? 4 : 0);

// Clips played one after another (their texts and ms) as subtitles, in ms: each piece shown for its share of its clip's
// speech, by length + natural punctuation pause weight. Changes only snap to acoustic pauses when the piece ends at punctuation.
export function captionCues(texts: string[], ms: number[], marks: Marks[] = []) {
  const cues: { start: number; end: number; text: string }[] = [];
  let start = 0;
  texts.forEach((text, n) => {
    const pieces = captionsOf(text);
    const total = pieces.reduce((a, p) => a + spokenWeight(p), 0);
    const m = marks[n];
    const from = m?.start ?? 0;
    const clipEnd = m?.end !== undefined ? Math.min(ms[n], m.end + 250) : ms[n];
    const span = (m?.end ?? ms[n]) - from;
    const at = [0]; // where each piece starts in the clip; the last ends at clipEnd
    let seen = 0;
    for (const p of pieces.slice(0, -1)) {
      const guess = from + ((seen += spokenWeight(p)) / total) * span;
      const canSnap = END_PUNCT.test(p);
      const near = canSnap
        ? m?.pauses.filter((x) => x > at.at(-1)! + 300).sort((x, y) => Math.abs(x - guess) - Math.abs(y - guess))[0]
        : undefined;
      at.push(near !== undefined && Math.abs(near - guess) < Math.min(1500, (0.6 * span) / pieces.length) ? near : Math.max(guess, at.at(-1)!));
    }
    pieces.forEach((p, i) => {
      const endAt = Math.max(at[i], i + 1 < pieces.length ? at[i + 1] : clipEnd);
      cues.push({ start: start + at[i], end: start + endAt, text: p });
    });
    start += ms[n] ?? 0;
  });
  return cues;
}
