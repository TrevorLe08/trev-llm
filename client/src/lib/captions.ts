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

// Clips played one after another (their texts and ms) as WebVTT subtitles: each piece shown for its share of its clip, by length.
export function captionsVtt(texts: string[], ms: number[]) {
  const time = (t: number) => new Date(Math.round(t)).toISOString().slice(11, 23);
  const cues: string[] = [];
  let start = 0;
  texts.forEach((text, n) => {
    const pieces = captionsOf(text);
    const total = pieces.reduce((a, p) => a + p.length, 0);
    let seen = 0;
    for (const p of pieces) cues.push(`${time(start + (seen / total) * ms[n])} --> ${time(start + ((seen += p.length) / total) * ms[n])}\n${p}`);
    start += ms[n] ?? 0;
  });
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}
