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

// The subtitle on screen `fraction` of the way through the clip: each piece shown for its share of it, by length.
export function captionAt(text: string, fraction: number) {
  const pieces = captionsOf(text);
  const total = pieces.reduce((n, p) => n + p.length, 0);
  let seen = 0;
  return pieces.find((p) => (seen += p.length) / total > fraction) ?? pieces.at(-1) ?? '';
}
