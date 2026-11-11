// The bars of a waveform for a sound made of clips played one after another (a podcast's lines): `n` bars over the
// whole length, each the loudness (RMS) of its slice of time, from 0 to 1, scaled to the loudest bar. RMS rather than the
// loudest point: speech peaks near full scale everywhere, so peaks drew a flat block; RMS shows the pauses and the stress.
// A clip's `ms` places it in time, whatever its sample rate.
export function waveBars(clips: { samples: Float32Array; ms: number }[], n: number): number[] {
  const total = clips.reduce((t, c) => t + c.ms, 0);
  const sum = new Array<number>(n).fill(0);
  const count = new Array<number>(n).fill(0);
  if (!total || n < 1) return sum;
  let start = 0;
  for (const c of clips) {
    const len = c.samples.length;
    // at most ~4000 samples a bar are looked at: enough for its loudness, and quick for an hour of audio
    const step = Math.max(1, Math.floor(len / Math.max(1, Math.round((c.ms / total) * n)) / 4000));
    for (let i = 0; i < len; i += step) {
      const b = Math.min(n - 1, Math.floor(((start + (i / len) * c.ms) / total) * n));
      sum[b] += c.samples[i] * c.samples[i];
      count[b]++;
    }
    start += c.ms;
  }
  const rms = sum.map((s, i) => (count[i] ? Math.sqrt(s / count[i]) : 0));
  const loudest = Math.max(...rms);
  return loudest ? rms.map((v) => v / loudest) : rms;
}
