// An SVG path through the points (x rising) that bends smoothly but never goes past them: a flat stretch stays flat
// up to the point where the data rises, and a peak is the highest point drawn. Monotone cubic (Fritsch-Carlson).
export function curve(pts: [number, number][]): string {
  if (!pts.length) return '';
  const [x0, y0] = pts[0];
  if (pts.length === 1) return `M${x0},${y0}`;
  const slope = pts.slice(1).map(([x, y], i) => (y - pts[i][1]) / (x - pts[i][0] || 1));
  // a tangent per point: 0 at a turn or beside a flat stretch, else the harmonic mean of the slopes on both sides
  const tan = pts.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === pts.length - 1) return slope[i - 1];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : 2 / (1 / a + 1 / b);
  });
  let d = `M${x0},${y0}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [[xa, ya], [xb, yb]] = [pts[i], pts[i + 1]];
    const h = (xb - xa) / 3;
    d += `C${xa + h},${ya + tan[i] * h} ${xb - h},${yb - tan[i + 1] * h} ${xb},${yb}`;
  }
  return d;
}
