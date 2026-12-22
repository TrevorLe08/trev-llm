import type { ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { TagState } from '@/lib/tag-filter.ts';
import { cn } from '@/lib/utils';

export function FilterTag({ s, onClick, children }: { s?: TagState; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={s === 'in' ? 'Included: click to exclude' : s === 'out' ? 'Excluded: click to clear' : 'Click to include only this'}
      className={cn(
        'flex items-center gap-1 rounded-md border bg-muted px-2 py-1 text-xs transition-colors',
        !s && 'border-transparent text-foreground/80 hover:border-border hover:text-foreground',
        s === 'in' && 'border-dashed border-primary text-primary',
        s === 'out' && 'border-dashed border-destructive text-destructive line-through',
      )}
    >
      {s === 'in' && <Plus className="size-3" />}
      {s === 'out' && <Minus className="size-3" />}
      {children}
      <span className="sr-only">{s === 'in' ? ', included' : s === 'out' ? ', excluded' : ''}</span>
    </button>
  );
}
