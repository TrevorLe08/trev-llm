import { useId, useState } from 'react';
import { Slider } from '@/components/ui/slider.tsx';
import { Input } from '@/components/ui/input.tsx';
import type { Block } from './parse.ts';
import { Tex } from './Tex.tsx';
import { fmt } from './Chart.tsx';

export default function Calculator({ inputs, outputs }: Extract<Block, { type: 'calculator' }>) {
  const [vals, setVals] = useState(() => Object.fromEntries(inputs.map((i) => [i.id, i.value])));
  const set = (id: string, v: number) => setVals((x) => ({ ...x, [id]: v }));
  const uid = useId();
  // outputs in order, each able to use the ones before it
  const env: Record<string, number> = { ...vals };
  const results = outputs.map((o) => {
    const v = o.expr(env);
    if (o.id) env[o.id] = v;
    return v;
  });

  return (
    <div className="space-y-5">
      {inputs.map((i) => (
        <div key={i.id} className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-sm">
            <label htmlFor={`${uid}-${i.id}`} className="font-medium">
              <Tex text={i.label} />
            </label>
            <span className="flex items-center gap-1.5">
              <Input
                id={`${uid}-${i.id}`}
                type="number"
                className="h-8 w-36 text-right tabular-nums"
                value={vals[i.id]}
                min={i.min}
                max={i.max}
                step={i.step}
                onChange={(e) => e.target.value !== '' && Number.isFinite(+e.target.value) && set(i.id, +e.target.value)}
              />
              {i.unit && <span className="text-muted-foreground">{i.unit}</span>}
            </span>
          </div>
          <Slider aria-label={i.label} min={i.min} max={i.max} step={i.step} value={[Math.min(i.max, Math.max(i.min, vals[i.id]))]} onValueChange={([v]) => set(i.id, v)} />
          <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
            <span>{fmt(i.min)}</span>
            <span>{fmt(i.max)}</span>
          </div>
        </div>
      ))}
      <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
        {outputs.map((o, k) => (
          <div key={k} className="rounded-lg bg-muted/50 px-4 py-3">
            <p className="text-xs text-muted-foreground"><Tex text={o.label} /></p>
            <p className="mt-0.5 text-xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400" aria-live="polite">
              {Number.isFinite(results[k]) ? fmt(results[k], o.digits) : '—'}
              {o.unit && <span className="ml-1 text-sm font-normal">{o.unit}</span>}
            </p>
            {o.bar && Number.isFinite(results[k]) && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={o.label} aria-valuenow={Math.round(results[k])} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${Math.min(100, Math.max(0, results[k]))}%` }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
