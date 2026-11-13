import { Link } from 'react-router';
import { MoreHorizontal, Pencil, Trash2, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { EmojiButton } from '@/components/layout/EmojiPicker.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

// The card grid of the Projects and Notebooks overview pages: as many columns as fit.
export const CARD_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4';

export const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

// One colour per item, picked from its id so a card keeps its colour.
const TINTS = [
  'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  'bg-violet-500/15 text-violet-600 dark:text-violet-400',
  'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  'bg-rose-500/15 text-rose-600 dark:text-rose-400',
  'bg-teal-500/15 text-teal-600 dark:text-teal-400',
];
const tint = (id: string) => TINTS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];

// A project or notebook: coloured icon, a ⋮ menu (rename, delete), the name, a note and a line of details. The whole
// card opens it; the menu sits above that link.
// Its icon is the emoji the user picked (click it), else `icon`.
export function OverviewCard({ id, to, icon: Icon, emoji, title, note, meta, onRename, onDelete, onEmoji }: { id: string; to: string; icon: LucideIcon; emoji: string; title: string; note?: string; meta: string; onRename: () => void; onDelete: () => void; onEmoji: (emoji: string) => void }) {
  return (
    <li className="group relative flex min-h-40 flex-col gap-1.5 rounded-xl border bg-card p-5 transition-[background-color,border-color,box-shadow] focus-within:border-ring/60 hover:border-foreground/15 hover:shadow-[0_6px_20px_-12px_oklch(0.2_0.01_260/0.35)]">
      <div className="mb-2 flex items-start">
        <EmojiButton emoji={emoji} onPick={onEmoji} label="Change the icon" className={cn('relative z-10 flex size-11 items-center justify-center rounded-xl text-2xl', emoji ? 'bg-muted' : tint(id))}>
          <Icon className="size-6" />
        </EmojiButton>
        {/* modal={false}: a modal menu closing while the ask dialog opens leaves the page unclickable */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" className="relative z-10 ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label={`Options for ${title}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenuItem onSelect={onRename}>
              <Pencil /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Link to={to} className="line-clamp-2 font-semibold outline-none after:absolute after:inset-0 after:rounded-xl" title={title}>
        {title}
      </Link>
      {note && <p className="line-clamp-2 text-sm text-muted-foreground">{note}</p>}
      <p className="mt-auto pt-2 text-xs text-muted-foreground">{meta}</p>
    </li>
  );
}
