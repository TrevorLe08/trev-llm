import { useEffect } from 'react';
import { PanelLeftClose, PanelRightClose } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

// A side panel over the page on a narrow window (store `narrow`), the page dimmed behind it: a click there or Escape
// closes it. Always mounted, so it slides out as well as in; closed, it is inert and hidden. `header`: a title bar with a
// hide button, for a panel without one of its own (the button that opened it is under the drawer now).
export default function Drawer({ side, open, onClose, width, label, header, children }: { side: 'left' | 'right'; open: boolean; onClose: () => void; width: number; label: string; header?: boolean; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <>
      <div aria-hidden onClick={onClose} className={cn('fixed inset-0 z-40 bg-black/50 transition-opacity duration-200 motion-reduce:transition-none', open ? 'opacity-100' : 'pointer-events-none opacity-0')} />
      <div
        role="dialog"
        aria-modal={open}
        aria-label={label}
        inert={!open}
        style={{ width: `min(${width}px, 85vw)` }}
        className={cn(
          'fixed inset-y-0 z-50 flex flex-col overflow-hidden bg-background shadow-2xl transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none',
          side === 'left' ? 'left-0' : 'right-0',
          open ? 'translate-x-0' : cn('invisible', side === 'left' ? '-translate-x-full' : 'translate-x-full'),
        )}
      >
        {header && (
          <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
            <span className="flex-1 text-sm font-medium">{label}</span>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={`Hide ${label}`} title={`Hide ${label}`}>
              {side === 'left' ? <PanelLeftClose /> : <PanelRightClose />}
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </>
  );
}
