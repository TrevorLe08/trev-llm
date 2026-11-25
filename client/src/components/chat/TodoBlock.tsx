import { useState } from 'react';
import { ChevronRight, Circle, CircleCheck, ListChecks } from 'lucide-react';
import type { TodoStep } from '@/lib/tool-label.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { cn } from '@/lib/utils';

// The agent's checklist (todo_write) in its reply, as Claude Code shows its own: open while the reply runs, between
// the steps already done and the one going on; one line "✓ 4/6 steps" once it ended, opened with a click.
export default function TodoBlock({ items, live }: { items: TodoStep[]; live: boolean }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? live;
  const done = items.filter((i) => i.status === 'completed').length;
  return (
    <section aria-label="The agent's checklist" className="w-full text-sm">
      <button
        type="button"
        className="flex cursor-pointer items-center gap-1.5 py-1 text-left text-muted-foreground transition-colors hover:text-foreground"
        onClick={() => setUserOpen(!open)}
        aria-expanded={open}
      >
        {done === items.length ? <CircleCheck className="size-4 shrink-0" /> : <ListChecks className="size-4 shrink-0" />}
        <span className="tabular-nums">
          {done}/{items.length} steps
        </span>
        <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ul className="mt-1 space-y-1.5 rounded-xl border bg-card px-4 py-3">
          {items.map((i, n) => {
            const now = i.status === 'in_progress';
            return (
              <li key={n} className={cn('flex gap-2', i.status === 'completed' && 'text-muted-foreground', now && 'font-medium')}>
                {i.status === 'completed' ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0" />
                ) : now && live ? (
                  <Spinner kind="tool" className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <Circle className={cn('mt-0.5 size-4 shrink-0', !now && 'text-muted-foreground')} />
                )}
                <span className="min-w-0">{i.text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
