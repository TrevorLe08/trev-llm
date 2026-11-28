import { useState } from 'react';
import { ArrowLeft, ArrowRight, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { pageItems } from '@/lib/usage.ts';
import { cn } from '@/lib/utils';

// Shared page bar (`page` from 0): every "…" turns into a box to type the page to go to (Enter goes, Esc or blur cancels).
export default function Pager({
  page,
  pages,
  onPage,
  label = 'Pages',
  prevLabel = 'Previous page',
  nextLabel = 'Next page',
}: {
  page: number;
  pages: number;
  onPage: (p: number) => void;
  label?: string;
  prevLabel?: string;
  nextLabel?: string;
}) {
  const [typing, setTyping] = useState<number | null>(null); // which "…" is a box
  const step = 'flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-md px-2 text-sm font-medium tabular-nums transition-colors';
  return (
    <nav aria-label={label} className="flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label={prevLabel} title={prevLabel}>
        <ArrowLeft />
      </Button>
      {pageItems(page + 1, pages).map((p, i) =>
        p !== null ? (
          <button key={p} type="button" aria-current={p === page + 1 ? 'page' : undefined} onClick={() => onPage(p - 1)} className={cn(step, 'text-foreground hover:bg-muted', p === page + 1 && 'bg-primary text-primary-foreground hover:bg-primary')}>
            {p}
          </button>
        ) : typing === i ? (
          <input
            key={`gap${i}`}
            autoFocus
            type="number"
            inputMode="numeric"
            min={1}
            max={pages}
            aria-label={`Go to page, 1 to ${pages}`}
            onBlur={() => setTyping(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setTyping(null);
              if (e.key !== 'Enter') return;
              const v = Math.round(Number(e.currentTarget.value));
              if (v) onPage(Math.min(pages, Math.max(1, v)) - 1);
              setTyping(null);
            }}
            className="h-8 w-16 [appearance:textfield] rounded-md border border-ring bg-background px-1 text-center text-sm text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
        ) : (
          <button key={`gap${i}`} type="button" onClick={() => setTyping(i)} aria-label="Go to a page" title="Go to a page" className={cn(step, 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
            <MoreHorizontal className="size-4" />
          </button>
        ),
      )}
      <Button variant="ghost" size="icon-sm" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)} aria-label={nextLabel} title={nextLabel}>
        <ArrowRight />
      </Button>
    </nav>
  );
}
