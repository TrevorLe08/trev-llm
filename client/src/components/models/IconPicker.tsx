import { useState } from 'react';
import { Popover } from 'radix-ui';
import { LOGOS, LOGO_PREFIX, pickedIcon, type Icon } from '@/lib/model-icons.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { IconView } from '@/components/models/ModelIcon.tsx';

// A short list to pick from; any other emoji can be typed or pasted below it.
const EMOJI = [
  '🤖', '🧠', '✨', '⚡', '🔥', '🚀', '💎', '🌟', '💡', '🎯', '🧪', '🔬', '📚', '📝', '💬', '🗣️',
  '🦙', '🐳', '🦊', '🐱', '🐼', '🦉', '🐙', '🦄', '🐝', '🐉', '🦁', '🐺', '🦅', '🐧', '🐢', '🦖',
  '🍌', '🍎', '🍊', '🍇', '🥑', '🥒', '🍀', '🌸', '🌈', '☁️', '🌙', '☀️', '🌊', '🌋', '❄️', '🪐',
  '🎨', '🎮', '🧩', '🛠️', '⚙️', '🔧', '🔒', '🌐', '🏠', '👀', '👻', '👾', '🤓', '😎', '🧙', '🥷',
];

// The icon button beside a model or provider; it opens a picker of company logos and emoji. `guess` is what shows when
// nothing is picked, `onPick(null)` goes back to it.
export default function IconPicker({ name, icon, guess, onPick }: { name: string; icon?: string; guess: Icon | null; onPick: (icon: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'logos' | 'emoji'>(icon && !icon.startsWith(LOGO_PREFIX) ? 'emoji' : 'logos');
  const [typed, setTyped] = useState('');
  const pick = (v: string | null) => {
    onPick(v);
    setOpen(false);
  };
  const cell = (selected: boolean) =>
    cn('flex size-8 cursor-pointer items-center justify-center rounded-md hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none', selected && 'bg-accent ring-1 ring-primary');

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`Icon of ${name}`}
        title="Change the icon"
        className="cursor-pointer rounded p-0.5 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <IconView icon={pickedIcon(icon) ?? guess} className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-76 rounded-lg border bg-popover p-2 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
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
            <div className="grid max-h-64 grid-cols-8 gap-0.5 overflow-y-auto">
              {LOGOS.map((l) => (
                <button key={l.key} className={cell(icon === LOGO_PREFIX + l.key)} title={l.label} aria-label={l.label} onClick={() => pick(LOGO_PREFIX + l.key)}>
                  <IconView icon={{ logo: l.key }} className="size-5" />
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="grid max-h-64 grid-cols-8 gap-0.5 overflow-y-auto">
                {EMOJI.map((e) => (
                  <button key={e} className={cn(cell(icon === e), 'text-lg')} aria-label={e} onClick={() => pick(e)}>
                    {e}
                  </button>
                ))}
              </div>
              <form
                className="mt-2 flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (typed.trim()) pick(typed.trim());
                }}
              >
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={16} placeholder="Or type / paste an emoji" className="h-8 text-sm" aria-label="Any emoji" />
                <Button size="sm" type="submit" disabled={!typed.trim()}>
                  Use
                </Button>
              </form>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
