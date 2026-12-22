import { useState } from 'react';
import { Popover } from 'radix-ui';
import { Link } from 'react-router';
import { Check, ChevronDown, Eye, ShieldAlert, ShieldCheck, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { APPROVAL_MODES, approvalMeta, type ApprovalMode } from '@/lib/approval.ts';
import { cn } from '@/lib/utils';

const ICONS: Record<ApprovalMode, LucideIcon> = {
  ask: Eye,
  edits: ShieldCheck,
  all: ShieldAlert,
};

// Approval mode selector in the agent chat box: matches ModelPicker and EffortPicker as a rounded pill that opens upward.
export default function ApprovalPicker({ value, onChange, locked }: { value: ApprovalMode; onChange: (v: ApprovalMode) => void; locked?: boolean }) {
  const [open, setOpen] = useState(false);
  const current = approvalMeta(value);
  const CurIcon = ICONS[current.id];

  return (
    <Popover.Root open={open && !locked} onOpenChange={setOpen}>
      <Popover.Trigger
        type="button"
        disabled={locked}
        aria-label={`Approval: ${current.title}`}
        title={locked ? `${current.title}: locked while the AI is running` : `${current.title}: ${current.description}`}
        className="disabled:pointer-events-none disabled:opacity-50 group flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-sm outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-muted"
      >
        <CurIcon className={cn('size-3.5 shrink-0', current.danger ? 'text-destructive' : 'text-muted-foreground')} />
        <span className={cn('font-medium', current.danger && 'text-destructive')}>{current.short}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 w-80 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <div className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">Approval</div>
          <div role="listbox" aria-label="Approval mode" className="space-y-0.5">
            {APPROVAL_MODES.map((m) => {
              const Icon = ICONS[m.id];
              const selected = m.id === current.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(m.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent',
                    selected && 'bg-accent/50',
                  )}
                >
                  <Icon className={cn('mt-0.5 size-4 shrink-0', m.danger ? 'text-destructive' : 'text-muted-foreground')} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={cn('text-sm leading-tight font-medium', m.danger && 'text-destructive')}>{m.title}</span>
                      {m.badge && (
                        <span className="inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground">
                          {m.badge}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{m.description}</span>
                  </span>
                  <Check className={cn('mt-0.5 size-4 shrink-0 text-primary', !selected && 'invisible')} />
                </button>
              );
            })}
          </div>
          <div className="my-1 border-t" />
          <Link to="/settings/permissions" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent">
            <SlidersHorizontal className="size-3.5 shrink-0" /> Command settings
          </Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
