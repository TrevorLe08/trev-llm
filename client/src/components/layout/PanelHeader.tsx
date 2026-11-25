import type { ReactNode } from 'react';
import { Check, MoreHorizontal, PanelLeftClose, PanelRightClose, type LucideIcon } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { setPanelSide, useStore } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

// A chat's side panel's top row (an agent run's RunPanel, a Trev chat's TrevPanel): its tabs as icon buttons named by
// their tooltips, then the panel's menu (which side of the chat it sits on) and its close button.
// badge: a mark on a tab (something running there); inset: room on the left for the app's sidebar button.
export default function PanelHeader<T extends string>({
  label,
  tabs,
  tab,
  onTab,
  badge,
  onClose,
  closeLabel,
  inset = false,
}: {
  label: string;
  tabs: readonly (readonly [T, string, LucideIcon])[];
  tab: T;
  onTab: (t: T) => void;
  badge?: (id: T) => ReactNode;
  onClose?: () => void;
  closeLabel: string;
  inset?: boolean;
}) {
  const side = useStore((s) => s.panelSide);
  const narrow = useStore((s) => s.narrow);
  return (
    <div className={cn('flex shrink-0 items-center gap-0.5 border-b px-2 py-1.5', inset && 'pl-12')}>
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto" role="tablist" aria-label={label}>
        {tabs.map(([id, name, Icon]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            aria-label={name}
            title={name}
            onClick={() => onTab(id)}
            className={cn('relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground', tab === id && 'bg-sidebar-accent text-foreground')}
          >
            <Icon className="size-4" />
            {badge?.(id)}
          </button>
        ))}
      </div>
      {!narrow && (
        <DropdownMenu>
          <DropdownMenuTrigger className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" aria-label="Panel options" title="Panel options">
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <div className="px-2 py-1.5 text-xs text-muted-foreground">Panel position</div>
            {(['left', 'right'] as const).map((s) => (
              <DropdownMenuItem key={s} onSelect={() => setPanelSide(s)}>
                <Check className={cn(side !== s && 'invisible')} /> {s === 'left' ? 'Left of the chat' : 'Right of the chat'}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {onClose && (
        <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground hover:bg-sidebar-accent" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
          {side === 'left' && !narrow ? <PanelLeftClose /> : <PanelRightClose />}
        </Button>
      )}
    </div>
  );
}
