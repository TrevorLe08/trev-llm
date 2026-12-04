import { useState, type ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { Search } from 'lucide-react';
import { LOGOS, LOGO_PREFIX, pickedIcon, type Icon } from '@/lib/model-icons.ts';
import { Button } from '@/components/ui/button';
import { EmojiPicker } from '@/components/layout/EmojiPicker.tsx';
import { cn } from '@/lib/utils';
import { IconView } from '@/components/models/ModelIcon.tsx';

// What the logos are sorted into, as on icons.lobehub.com; "popular" are the ones a name or address is matched to.
const GROUPS = [
  ['popular', 'Popular'],
  ['all', 'All'],
  ['model', 'Models'],
  ['provider', 'Providers'],
  ['application', 'Apps'],
] as const;

// The icon button beside a model or provider; it opens a picker of company logos and emoji. `guess` is what shows when
// nothing is picked, `onPick(null)` goes back to it; `fallback` is drawn instead of the robot when there is no guess.
export default function IconPicker({ name, icon, guess, onPick, size = 'size-4', modal, fallback }: { name: string; icon?: string; guess: Icon | null; onPick: (icon: string | null) => void; size?: string; modal?: boolean; fallback?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'logos' | 'emoji'>(icon && !icon.startsWith(LOGO_PREFIX) ? 'emoji' : 'logos');
  const [group, setGroup] = useState<(typeof GROUPS)[number][0]>('popular');
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  // a search looks through all of them
  const shown = query
    ? LOGOS.filter((l) => `${l.label} ${l.key}`.toLowerCase().includes(query))
    : group === 'all'
      ? LOGOS
      : LOGOS.filter((l) => (group === 'popular' ? l.popular : l.group === group));
  const pick = (v: string | null) => {
    onPick(v);
    setOpen(false);
  };
  const cell = (selected: boolean) =>
    cn('flex size-8 cursor-pointer items-center justify-center rounded-md hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none', selected && 'bg-accent ring-1 ring-primary');

  return (
    <Popover.Root open={open} onOpenChange={setOpen} modal={modal}>
      <Popover.Trigger
        aria-label={`Icon of ${name}`}
        title="Change the icon"
        className="cursor-pointer rounded p-0.5 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        {pickedIcon(icon) ?? guess ?? !fallback ? <IconView icon={pickedIcon(icon) ?? guess} className={size} /> : fallback}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-[392px] max-w-[calc(100vw-1rem)] rounded-lg border bg-popover p-2 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <div className="mb-2 flex items-center gap-1" role="tablist">
            {(['logos', 'emoji'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn('cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground', tab === t && 'bg-accent text-foreground')}
              >
                {t === 'logos' ? 'Logos' : 'Emoji'}
              </button>
            ))}
            <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" disabled={!icon} onClick={() => pick(null)} title="Back to the icon guessed from the name">
              {guess && 'logo' in guess ? <IconView icon={guess} className="size-3.5" /> : null} Auto
            </Button>
          </div>
          {tab === 'logos' ? (
            <>
              <label className="relative mb-2 block">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search"
                  aria-label="Search logos"
                  className="h-9 w-full rounded-full bg-muted pr-3 pl-9 text-sm outline-none focus:ring-1 focus:ring-primary"
                />
              </label>
              {!query && (
                <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label="Logo groups">
                  {GROUPS.map(([g, label]) => (
                    <button key={g} role="tab" aria-selected={group === g} onClick={() => setGroup(g)} className={cn('cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-accent', group === g && 'bg-primary/15 text-primary')}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid h-64 content-start grid-cols-8 gap-0.5 overflow-y-auto">
                {shown.map((l) => (
                  <button key={l.key} className={cell(icon === LOGO_PREFIX + l.key)} title={l.label} aria-label={l.label} onClick={() => pick(LOGO_PREFIX + l.key)}>
                    <IconView icon={{ logo: l.key }} className="size-5" />
                  </button>
                ))}
                {!shown.length && <p className="col-span-8 py-8 text-center text-sm text-muted-foreground">No logo matches.</p>}
              </div>
            </>
          ) : (
            <EmojiPicker onPick={pick} height={360} />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
