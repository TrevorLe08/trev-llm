import { useEffect, useRef } from 'react';
import { Brain, ChevronDown } from 'lucide-react';
import { useNow } from '@/lib/use-now';
import { cn, fmtDuration } from '@/lib/utils';
import { thinkingSteps } from '@/lib/thinking.ts';

// Time since `start`, counting up live (e.g. the whole reply while it is being written).
export function Elapsed({ start, className }: { start: number; className?: string }) {
  const now = useNow(true);
  return <span className={cn('text-xs text-muted-foreground tabular-nums', className)}>{fmtDuration(now - start)}</span>;
}

// A model's thinking as a timeline of steps, collapsed once done. While it thinks the header shows the step it is on
// and counts up; after, it says how long it took. Long thinking scrolls inside a box of fixed height.
// `boxed`: its own blurred card; off inside a reply's steps, which are one card already.
export default function Thinking({ text, ms, start, active, boxed = true }: { text: string; ms?: number; start?: number; active: boolean; boxed?: boolean }) {
  const now = useNow(active);
  const steps = thinkingSteps(text);
  const current = steps.findLast((s) => s.title)?.title;
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true); // stays at the bottom while it thinks, unless the user scrolled up to read
  useEffect(() => {
    if (active && follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text, active]);

  const time = active ? (start ? fmtDuration(now - start) : '') : ms !== undefined ? fmtDuration(ms) : '';
  const label = active ? `${current ?? 'Thinking'}…` : ms !== undefined ? 'Thought for' : 'Thoughts';
  return (
    <details open={active} className="group/think w-full text-sm">
      <summary className="flex w-fit max-w-full cursor-pointer list-none items-center gap-2 py-1 text-muted-foreground transition-colors select-none hover:text-foreground">
        <Brain className={cn('size-4 shrink-0', active && 'animate-pulse')} />
        <span className="truncate">{label}</span>
        {time && <span className="shrink-0 tabular-nums">{time}</span>}
        <ChevronDown className="size-4 shrink-0 transition-transform group-open/think:rotate-180" />
      </summary>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className={cn('mt-1 max-h-80 overflow-y-auto overscroll-contain', boxed ? 'rounded-xl border bg-card px-3 pt-3' : 'pr-2')}
      >
        <ol>
          {steps.map((s, i) => (
            <li key={i} className="flex gap-3">
              <div className="flex flex-col items-center pt-0.5">
                <Brain className={cn('size-4 shrink-0 text-muted-foreground', active && i === steps.length - 1 && 'animate-pulse')} />
                {/* the line joins this step to the next; the last one only runs beside its own text */}
                <span className="mt-1.5 w-px flex-1 bg-border" />
              </div>
              <div className="min-w-0 flex-1 pb-4">
                {s.title && <p className="font-medium text-foreground">{s.title}</p>}
                {s.body && <p className={cn('leading-relaxed whitespace-pre-wrap text-muted-foreground', s.title && 'mt-1')}>{s.body}</p>}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
