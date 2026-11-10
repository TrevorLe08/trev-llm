import { useLayoutEffect, useRef, useState } from 'react';
import type { Block } from './parse.ts';
import { ticks } from './ticks.ts';

type ChartBlock = Extract<Block, { type: 'chart' }>;

// Readable on light and dark backgrounds alike.
export const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6'];
// Two decimals unless told; a number too small for them keeps three digits instead of reading "0".
export const fmt = (n: number, digits?: number) => n.toLocaleString(undefined, digits === undefined && n && Math.abs(n) < 0.01 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: digits ?? 2 });
// For the little room beside an axis or inside a ring: 1,234,567,890 as "1.23B".
const short = (n: number) => (Math.abs(n) >= 1e6 ? n.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 2 }) : fmt(n));
const cut = (l: string) => (l.length > 10 ? `${l.slice(0, 9)}…` : l);
let pen: CanvasRenderingContext2D | null | undefined;
// How wide an axis label is drawn (11px), so wide letters (W, 漢) get the room they take.
function labelWidth(s: string) {
  pen ??= document.createElement('canvas').getContext('2d');
  if (!pen) return s.length * 7;
  pen.font = `11px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(s).width;
}

// The chart is drawn at the width it is shown at, so its text keeps its size however wide the page is.
function useWidth(fallback: number) {
  const [w, setW] = useState(fallback);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const H = 260;
const PAD = { l: 56, r: 12, t: 12, b: 28 };

function Axes({ labels, series, unit, kind }: ChartBlock) {
  const [at, setAt] = useState<number | null>(null);
  const [box, W] = useWidth(600);
  const all = series.flatMap((s) => s.values);
  const ys = ticks(Math.min(0, ...all), Math.max(0, ...all));
  const [lo, hi] = [ys[0], ys.at(-1)!];
  const y = (v: number) => PAD.t + ((hi - v) / (hi - lo)) * (H - PAD.t - PAD.b);
  const slot = (W - PAD.l - PAD.r) / labels.length;
  const cx = (i: number) => PAD.l + slot * (i + 0.5);
  const bar = Math.min(48, (slot * 0.7) / series.length);
  const gap = bar > 4 ? 2 : 0; // thin bars touch: with a gap, many labels × several series left them no width at all
  const room = Math.max(52, ...labels.map((l) => labelWidth(cut(l)) + 8)); // of a label: the ones shown never touch
  const every = Math.ceil(labels.length / Math.max(1, Math.floor((W - PAD.l - PAD.r) / room)));
  const tip = at === null ? 0 : (cx(at) / W) * 100;

  return (
    <div ref={box} className="relative" onMouseLeave={() => setAt(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block w-full overflow-visible text-muted-foreground" role="img" aria-label={`${kind} chart`}>
        {ys.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={t === 0 ? 0.5 : 0.15} strokeDasharray={t === 0 ? undefined : '3 4'} />
            <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="currentColor">
              {short(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) => (
          <g key={i} onMouseEnter={() => setAt(i)}>
            <rect x={PAD.l + slot * i} y={PAD.t} width={slot} height={H - PAD.t - PAD.b} fill="currentColor" fillOpacity={at === i ? 0.06 : 0} />
            {i % every === 0 && (
              <text x={cx(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="currentColor">
                {cut(l)}
              </text>
            )}
          </g>
        ))}
        {kind === 'bar'
          ? series.map((s, k) =>
              s.values.map((v, i) => (
                <rect
                  key={`${k}-${i}`}
                  x={cx(i) - (bar * series.length) / 2 + bar * k + gap / 2}
                  y={Math.min(y(v), y(0))}
                  width={bar - gap}
                  height={Math.max(1, Math.abs(y(v) - y(0)))}
                  rx={4}
                  fill={COLORS[k]}
                  fillOpacity={at === null || at === i ? 0.9 : 0.55}
                  pointerEvents="none"
                />
              )),
            )
          : series.map((s, k) => (
              <g key={k} pointerEvents="none">
                <polyline points={s.values.map((v, i) => `${cx(i)},${y(v)}`).join(' ')} fill="none" stroke={COLORS[k]} strokeWidth={2.5} strokeLinejoin="round" />
                {s.values.map((v, i) => (
                  <circle key={i} cx={cx(i)} cy={y(v)} r={at === i ? 5 : 3} fill={COLORS[k]} />
                ))}
              </g>
            ))}
      </svg>
      {at !== null && (
        // moved left by as much of its width as it is across the chart: centred in the middle, inside at both ends
        <div className="pointer-events-none absolute top-2 z-10 w-max max-w-full rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md" style={{ left: `${tip}%`, transform: `translateX(-${tip}%)` }}>
          <p className="mb-1 font-medium">{labels[at]}</p>
          {series.map((s, k) => (
            <p key={k} className="flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ background: COLORS[k] }} />
              <span className="text-muted-foreground">{s.name || 'Value'}</span>
              <span className="ml-auto pl-2 font-medium tabular-nums">
                {fmt(s.values[at])}
                {unit && ` ${unit}`}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Pie({ labels, series, unit }: ChartBlock) {
  const [at, setAt] = useState<number | null>(null);
  const values = series[0].values;
  const sum = values.reduce((a, b) => a + b, 0);
  const total = sum || 1; // all zero: no slice, and nothing divided by 0
  let start = -Math.PI / 2;
  const arcs = values.map((v) => {
    const a = (v / total) * Math.PI * 2;
    const [s, e] = [start, (start += a)];
    const p = (t: number, r: number) => `${100 + r * Math.cos(t)},${100 + r * Math.sin(t)}`;
    const big = a > Math.PI ? 1 : 0;
    // a single 100% slice can't be drawn as an arc from a point to itself: draw it as two halves
    return a >= Math.PI * 2 - 1e-9
      ? `M${p(0, 90)}A90,90 0 1 1 ${p(Math.PI, 90)}A90,90 0 1 1 ${p(0, 90)}M${p(0, 55)}A55,55 0 1 0 ${p(Math.PI, 55)}A55,55 0 1 0 ${p(0, 55)}Z`
      : `M${p(s, 90)}A90,90 0 ${big} 1 ${p(e, 90)}L${p(e, 55)}A55,55 0 ${big} 0 ${p(s, 55)}Z`;
  });
  // the last slice sits beside the first: when the colours come round to the first one there, it takes another
  const color = (i: number) => COLORS[i && i === values.length - 1 && i % COLORS.length === 0 ? 2 : i % COLORS.length];
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 200 200" className="w-44 shrink-0" role="img" aria-label="pie chart" onMouseLeave={() => setAt(null)}>
        {arcs.map((d, i) => (
          <path key={i} d={d} fill={color(i)} fillRule="evenodd" fillOpacity={at === null || at === i ? 0.9 : 0.4} onMouseEnter={() => setAt(i)} />
        ))}
        <text x="100" y="100" textAnchor="middle" dy="0.35em" fontSize="18" fontWeight="600" fill="currentColor">
          {at === null ? short(sum) : `${fmt((values[at] / total) * 100, 1)}%`}
        </text>
      </svg>
      <ul className="min-w-40 flex-1 space-y-1.5 text-sm">
        {labels.map((l, i) => (
          <li key={i} className="flex items-center gap-2" onMouseEnter={() => setAt(i)} onMouseLeave={() => setAt(null)}>
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: color(i) }} />
            <span className="min-w-0 flex-1 truncate">{l}</span>
            <span className="tabular-nums">
              {fmt(values[i])}
              {unit && ` ${unit}`}
            </span>
            <span className="w-12 text-right text-xs text-muted-foreground tabular-nums">{fmt((values[i] / total) * 100, 1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Chart(b: ChartBlock) {
  if (b.kind === 'pie') return <Pie {...b} />;
  return (
    <div className="space-y-2">
      {b.unit && <p className="text-xs text-muted-foreground">Unit: {b.unit}</p>}
      <Axes {...b} />
      {b.series.length > 1 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {b.series.map((s, k) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: COLORS[k] }} />
              {s.name || `Series ${k + 1}`}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
