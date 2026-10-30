// 4-6 round steps covering lo..hi (both include 0, so bars grow from the axis): the last one is at or above hi, so the
// tallest bar stays inside the chart.
export function ticks(lo: number, hi: number) {
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const out: number[] = [];
  for (let t = Math.floor(lo / step) * step; ; t += step) {
    out.push(Number(t.toPrecision(12)));
    if (t >= hi - step * 1e-9) break;
  }
  return out;
}
