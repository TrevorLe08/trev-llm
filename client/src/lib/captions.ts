const CAPTION = 90; // characters a subtitle shows at once: about two lines

// A narration as subtitles: its sentences, a long one cut at word breaks (a decimal point is not a sentence's end).
export function captionsOf(text: string) {
  const pieces: string[] = [];
  for (const sentence of text.trim().split(/(?<=[.!?…]["”)]?)\s+/)) {
    let line = '';
    for (const word of sentence.split(/\s+/).filter(Boolean)) {
      if (line && line.length + word.length + 1 > CAPTION) pieces.push(line), (line = '');
      line = line ? `${line} ${word}` : word;
    }
    if (line) pieces.push(line);
  }
  return pieces;
}

type Marks = { start: number; end: number; pauses: number[] } | null | undefined; // server chat/speech.ts speechMarks

// Clips played one after another (their texts and ms) as subtitles, in ms: each piece shown for its share of its clip's
// speech, by length. With a clip's marks (where it really speaks and pauses) that share is measured from its first sound
// to its last, and each change moved to the nearest pause, so the subtitles keep up with the voice.
export function captionCues(texts: string[], ms: number[], marks: Marks[] = []) {
  const cues: { start: number; end: number; text: string }[] = [];
  let start = 0;
  texts.forEach((text, n) => {
    const pieces = captionsOf(text);
    const total = pieces.reduce((a, p) => a + p.length, 0);
    const m = marks[n];
    const from = m?.start ?? 0;
    const span = (m?.end ?? ms[n]) - from;
    const at = [0]; // where each piece starts in the clip; the last ends with it
    let seen = 0;
    for (const p of pieces.slice(0, -1)) {
      const guess = from + ((seen += p.length) / total) * span;
      const near = m?.pauses.filter((x) => x > at.at(-1)! + 300).sort((x, y) => Math.abs(x - guess) - Math.abs(y - guess))[0];
      at.push(near !== undefined && Math.abs(near - guess) < Math.min(1500, (0.6 * span) / pieces.length) ? near : Math.max(guess, at.at(-1)!));
    }
    pieces.forEach((p, i) => cues.push({ start: start + at[i], end: start + (at[i + 1] ?? ms[n]), text: p }));
    start += ms[n] ?? 0;
  });
  return cues;
}
