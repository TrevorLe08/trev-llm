import { Brain, ChevronDown } from 'lucide-react';
import { useNow } from '@/lib/use-now';
import { cn, fmtDuration } from '@/lib/utils';

// Time since `start`, counting up live (e.g. the whole reply while it is being written).
export function Elapsed({ start, className }: { start: number; className?: string }) {
  const now = useNow(true);
  return <span className={cn('text-xs text-muted-foreground tabular-nums', className)}>{fmtDuration(now - start)}</span>;
}

// A model's thinking, collapsed once done. While it thinks the header counts up; after, it says how long it took.
export default function Thinking({ text, ms, start, active }: { text: string; ms?: number; start?: number; active: boolean }) {
  const now = useNow(active);
  const label = active
    ? `Thinking…${start ? ` ${fmtDuration(now - start)}` : ''}`
    : ms !== undefined
      ? `Thought for ${fmtDuration(ms)}`
      : 'Thoughts';
  return (
    <details open={active} className="group/think w-full rounded-lg border bg-muted/40 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-muted-foreground select-none">
        <Brain className={cn('size-4', active && 'animate-pulse')} />
        <span className="tabular-nums">{label}</span>
        <ChevronDown className="ml-auto size-4 transition-transform group-open/think:rotate-180" />
      </summary>
      <div className="border-t px-3 py-2 whitespace-pre-wrap text-muted-foreground">{text}</div>
    </details>
  );
}
