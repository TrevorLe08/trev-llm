import { useState } from 'react';
import { ChevronRight, Circle, CircleCheck, CirclePause, CircleX, ListChecks } from 'lucide-react';
import type { TodoStep } from '@/lib/tool-label.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { cn } from '@/lib/utils';

// The agent's checklist (todo_write) in its reply, as Claude Code shows its own: open while the reply runs, between
// the steps already done and the one going on; one line "✓ 4/6 steps" once it ended, opened with a click. A step
// paused on something slow (waiting) shows its note; `busy` ("1 subagent working") goes under the step going on, or
// the first paused one.
export default function TodoBlock({ items, live, busy = '' }: { items: TodoStep[]; live: boolean; busy?: string }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? live;
  const done = items.filter((i) => i.status === 'completed').length;
  const cancelled = items.filter((i) => i.status === 'cancelled').length;
  const resolved = done + cancelled === items.length;
  const under = !(live && busy) ? -1 : items.findIndex((i) => i.status === (items.some((x) => x.status === 'in_progress') ? 'in_progress' : 'waiting'));
  return (
    <section aria-label="The agent's checklist" className="w-full text-sm">
      <button
        type="button"
        className="flex cursor-pointer items-center gap-1.5 py-1 text-left text-muted-foreground transition-colors hover:text-foreground"
        onClick={() => setUserOpen(!open)}
        aria-expanded={open}
      >
        {resolved && done > 0 ? <CircleCheck className="size-4 shrink-0" /> : resolved && cancelled > 0 ? <CircleX className="size-4 shrink-0" /> : <ListChecks className="size-4 shrink-0" />}
        <span className="tabular-nums">
          {done}/{items.length} steps{cancelled ? ` · ${cancelled} cancelled` : ''}
        </span>
        <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ul className="mt-1 space-y-1.5 rounded-xl border bg-card px-4 py-3">
          {items.map((i, n) => {
            const now = i.status === 'in_progress';
            const isCancelled = i.status === 'cancelled';
            const sub = [i.status === 'waiting' && (i.note || 'Waiting'), isCancelled && (i.note || 'Cancelled'), n === under && busy].filter(Boolean).join(' · ');
            return (
              <li key={n} className={cn('flex gap-2', (i.status === 'completed' || isCancelled) && 'text-muted-foreground', now && 'font-medium')}>
                {i.status === 'completed' ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0" />
                ) : isCancelled ? (
                  <CircleX className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Cancelled" />
                ) : i.status === 'waiting' ? (
                  <CirclePause className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Paused, waiting" />
                ) : now && live ? (
                  <Spinner kind="tool" className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <Circle className={cn('mt-0.5 size-4 shrink-0', !now && 'text-muted-foreground')} />
                )}
                <span className="min-w-0">
                  <span className={cn(isCancelled && 'line-through')}>{i.text}</span>
                  {sub && <span className="block text-xs font-normal text-muted-foreground">{sub}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
