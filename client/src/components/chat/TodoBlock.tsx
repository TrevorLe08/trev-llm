import { useState } from 'react';
import { ChevronRight, Circle, CircleCheck, CirclePause, ListChecks } from 'lucide-react';
import type { TodoStep } from '@/lib/tool-label.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { cn } from '@/lib/utils';

// The agent's checklist (todo_write) in its reply: one line "4/6 steps · the step going on" while the reply runs, between
// the steps already done and the one going on; "✓ 4/6 steps" once it ended, opened with a click. A step
// paused on something slow (waiting) shows its note; `busy` ("1 subagent working") goes under the step going on, or
// the first paused one.
export default function TodoBlock({ items, live, busy = '' }: { items: TodoStep[]; live: boolean; busy?: string }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? false; // folded: a long list would push the work off screen; the step going on shows on the line
  const done = items.filter((i) => i.status === 'completed').length;
  const current = live && !open ? items.find((i) => i.status === 'in_progress')?.text : undefined;
  const under = !(live && busy) ? -1 : items.findIndex((i) => i.status === (items.some((x) => x.status === 'in_progress') ? 'in_progress' : 'waiting'));
  return (
    <section aria-label="The agent's checklist" className="w-full text-sm">
      <button
        type="button"
        className="flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 py-1 text-left text-muted-foreground transition-colors hover:text-foreground"
        onClick={() => setUserOpen(!open)}
        aria-expanded={open}
      >
        {done === items.length ? <CircleCheck className="size-4 shrink-0" /> : <ListChecks className="size-4 shrink-0" />}
        <span className="shrink-0 tabular-nums">
          {done}/{items.length} steps
        </span>
        {current && <span className="min-w-0 truncate">· {current}</span>}
        <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ul className="mt-1 space-y-1.5 rounded-xl border bg-card px-4 py-3">
          {items.map((i, n) => {
            const now = i.status === 'in_progress';
            const sub = [i.status === 'waiting' && (i.note || 'Waiting'), n === under && busy].filter(Boolean).join(' · ');
            return (
              <li key={n} className={cn('flex gap-2', i.status === 'completed' && 'text-muted-foreground', now && 'font-medium')}>
                {i.status === 'completed' ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0" />
                ) : i.status === 'waiting' ? (
                  <CirclePause className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Paused, waiting" />
                ) : now && live ? (
                  <Spinner kind="tool" className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <Circle className={cn('mt-0.5 size-4 shrink-0', !now && 'text-muted-foreground')} />
                )}
                <span className="min-w-0">
                  {i.text}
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
