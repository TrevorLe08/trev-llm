import { Spinner } from '@/components/loaders/Spinner.tsx';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { Clock, Coffee, Flag, Lightbulb, PawPrint, Plane, Shapes, Smile, Trophy, type LucideIcon } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { emojiUrl } from '@/lib/emoji.ts';
import { Button } from '@/components/ui/button';

// The picker (emoji-picker-react: category tabs, search, recent) and its emoji data load when first opened. Its pictures
// are Google's emoji, served by the app itself (public/emoji, see scripts/emoji.mjs): nothing comes from the internet.
const Picker = lazy(() => import('emoji-picker-react'));

// The tab of each category: a round button that turns blue when it is the one shown.
const TABS: Record<string, LucideIcon> = { suggested: Clock, smileys_people: Smile, animals_nature: PawPrint, food_drink: Coffee, travel_places: Plane, activities: Trophy, objects: Lightbulb, symbols: Shapes, flags: Flag };
const Tab = ({ category, ...props }: { category: { id: string; name: string; isActive: boolean } } & React.ButtonHTMLAttributes<HTMLButtonElement>) => {
  const Icon = TABS[category.id] ?? Smile;
  return (
    <button {...props} className={cn('flex h-6 w-10 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent', category.isActive && 'bg-primary/15 text-primary')}>
      <Icon className="size-4" />
    </button>
  );
};

// An emoji as its picture, the size of the text around it; the character itself if there is no picture for it.
export function EmojiImg({ emoji, className }: { emoji: string; className?: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <span className={cn('leading-none', className)}>{emoji}</span>;
  return <img key={emoji} src={emojiUrl(emoji)} alt={emoji} draggable={false} onError={() => setMissing(true)} className={cn('inline-block size-[1em] align-middle', className)} />;
}

export function EmojiPicker({ onPick, height = 380 }: { onPick: (emoji: string) => void; height?: number | string }) {
  const dark = useStore((s) => s.dark);
  return (
    <Suspense
      fallback={
        <div style={{ height }} className="flex items-center justify-center">
          <Spinner className="size-5 text-muted-foreground" />
        </div>
      }
    >
      <Picker
        className="emoji-picker"
        emojiStyle="google"
        getEmojiUrl={(unified) => `/emoji/${unified}.png`}
        colorScheme={dark ? 'dark' : 'light'}
        width="100%"
        height={height}
        columns={9}
        skinTonesDisabled
        previewConfig={{ showPreview: false }}
        components={{ CategoryButton: Tab }}
        onEmojiClick={(e) => onPick(e.emoji)}
      />
    </Suspense>
  );
}

// A button showing `emoji` (or `children` when there is none) that opens the picker; picking sets it, "Remove icon" clears
// it (`onPick('')`).
export function EmojiButton({ emoji, onPick, label, className, children }: { emoji?: string; onPick: (emoji: string) => void; label: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Building the picker takes a few hundred ms: once opened it stays built (hidden while closed), so it opens at once
  // next time. Its code starts loading when the pointer or focus reaches the button.
  const [built, setBuilt] = useState(false);
  const preload = () => void import('emoji-picker-react');
  return (
    <Popover.Root open={open} onOpenChange={(v) => (setOpen(v), v && setBuilt(true))}>
      <Popover.Trigger aria-label={label} title={label} onPointerEnter={preload} onFocus={preload} className={cn('cursor-pointer focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none', className)}>
        {emoji ? <EmojiImg emoji={emoji} /> : children}
      </Popover.Trigger>
      <Popover.Portal forceMount={built || undefined}>
        <Popover.Content
          forceMount={built || undefined}
          align="start"
          sideOffset={6}
          className="z-50 w-[392px] max-w-[calc(100vw-1rem)] rounded-xl border bg-popover p-2 text-popover-foreground shadow-md data-[state=closed]:hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <EmojiPicker
            onPick={(e) => {
              onPick(e);
              setOpen(false);
            }}
          />
          {emoji && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-1 w-full"
              onClick={() => {
                onPick('');
                setOpen(false);
              }}
            >
              Remove icon
            </Button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
