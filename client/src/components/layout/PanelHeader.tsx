import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, LayoutGrid, MoreHorizontal, PanelLeftClose, PanelRightClose, type LucideIcon } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { setPanelSide, useStore } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

// The side panel's least width, on either side of the chat (ChatPage.tsx): its tabs, menu and close button in one row.
export const PANEL_MIN = 340;
const TAB = 34; // a tab button and the gap after it, in px, before one is drawn to measure

// A chat's side panel's top row (an agent run's RunPanel, a Trev chat's TrevPanel): its tabs as icon buttons named by
// their tooltips, then the panel's menu and its close button. Tabs that do not fit (a narrow panel, or the room left for
// the app's sidebar button) go into the menu, the open one always staying in the row: it never scrolls, which put a
// scroll bar under the tabs and moved them off the sidebar button's line.
// main: how many of the first tabs the row keeps; the rest are in the menu, by name.
// compact: no row, only the menu (every tab in it) and the close button, for a tab with a bar of its own (the browser).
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
  main = tabs.length,
  compact = false,
}: {
  label: string;
  tabs: readonly (readonly [T, string, LucideIcon])[];
  tab: T;
  onTab: (t: T) => void;
  badge?: (id: T) => ReactNode;
  onClose?: () => void;
  closeLabel: string;
  inset?: boolean;
  main?: number;
  compact?: boolean;
}) {
  const side = useStore((s) => s.panelSide);
  const narrow = useStore((s) => s.narrow);
  const row = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(tabs.length);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    // a tab's real width: the app's text size scales its rem-sized buttons
    const measure = () => {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const one = (el.firstElementChild?.getBoundingClientRect().width || TAB - gap) + gap;
      setFit(Math.max(1, Math.floor((el.clientWidth + gap) / one)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  let shown = tabs.slice(0, compact ? 0 : Math.min(fit, main));
  if (!compact && !shown.some(([id]) => id === tab)) shown = [...shown.slice(0, fit - 1), tabs.find(([id]) => id === tab)!].filter(Boolean);
  const rest = tabs.filter((t) => !shown.includes(t));
  const restBadge = rest.some(([id]) => badge?.(id));

  const menuLabel = compact ? 'Panel tabs and options' : rest.length ? 'More tabs and panel options' : 'Panel options';
  const controls = (
    <>
      {(!narrow || rest.length > 0) && (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
            aria-label={menuLabel}
            title={menuLabel}
          >
            {compact ? <LayoutGrid className="size-4" /> : <MoreHorizontal className="size-4" />}
            {restBadge && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {rest.map(([id, name, Icon]) => (
              <DropdownMenuItem key={id} onSelect={() => onTab(id)} className={cn(tab === id && 'bg-accent')}>
                <Icon /> {name}
                {badge?.(id) && <span className="ml-auto size-1.5 rounded-full bg-primary" />}
              </DropdownMenuItem>
            ))}
            {rest.length > 0 && !narrow && <DropdownMenuSeparator />}
            {!narrow && (
              <>
                <div className="px-2 py-1.5 text-xs text-muted-foreground">Panel position</div>
                {(['left', 'right'] as const).map((s) => (
                  <DropdownMenuItem key={s} onSelect={() => setPanelSide(s)}>
                    <Check className={cn(side !== s && 'invisible')} /> {s === 'left' ? 'Left of the chat' : 'Right of the chat'}
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {onClose && (
        <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground hover:bg-sidebar-accent" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
          {side === 'left' && !narrow ? <PanelLeftClose /> : <PanelRightClose />}
        </Button>
      )}
    </>
  );
  if (compact) return controls;
  return (
    // inset: on the app sidebar button's line (Layout.tsx floats it at top-3)
    <div className={cn('flex shrink-0 items-center gap-0.5 border-b px-2 py-1.5', inset && 'pt-3 pl-12')}>
      <div ref={row} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden" role="tablist" aria-label={label}>
        {shown.map(([id, name, Icon]) => (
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
      {controls}
    </div>
  );
}
