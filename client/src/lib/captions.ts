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

// Clips played one after another (their texts and ms) as subtitles, in ms: each piece shown for its share of its clip, by length.
export function captionCues(texts: string[], ms: number[]) {
  const cues: { start: number; end: number; text: string }[] = [];
  let start = 0;
  texts.forEach((text, n) => {
    const pieces = captionsOf(text);
    const total = pieces.reduce((a, p) => a + p.length, 0);
    let seen = 0;
    for (const p of pieces) cues.push({ start: start + (seen / total) * ms[n], end: start + ((seen += p.length) / total) * ms[n], text: p });
    start += ms[n] ?? 0;
  });
  return cues;
}
