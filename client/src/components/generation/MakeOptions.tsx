import { useState } from 'react';
import { Popover } from 'radix-ui';
import { Check, ChevronDown, Clock, Film, ImageIcon, Sparkles } from 'lucide-react';
import { ProviderModelIcon } from '@/components/models/ModelIcon.tsx';
import type { Makers, Options } from '@/components/generation/boards.ts';
import ModelButton from '@/components/generation/ModelButton.tsx';
import { Heading, PictureThinkingPicker, Segments } from '@/components/generation/Segments.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { fmtUsd } from '@/lib/cost.ts';
import { modelLabel } from '@/lib/model-name.ts';
import { cn } from '@/lib/utils';

// A small frame of the shape it stands for.
const Shape = ({ aspect }: { aspect: string }) => {
  const [w, h] = aspect.split(':').map(Number);
  return (
    <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
      <span className="block min-h-1 min-w-1 rounded-[2px] border-[1.5px] border-current" style={{ width: (15 * w) / Math.max(w, h), height: (15 * h) / Math.max(w, h) }} />
    </span>
  );
};
const SHAPES: Record<string, string> = {
  '8:1': 'Wide banner', '4:1': 'Panorama', '21:9': 'Cinema', '16:9': 'Widescreen', '3:2': 'Photo', '4:3': 'TV', '5:4': 'Print',
  '1:1': 'Square', '4:5': 'Social post', '3:4': 'Portrait', '2:3': 'Poster', '9:16': 'Story', '1:4': 'Tall banner', '1:8': 'Tall strip',
};
// A length in seconds, typed: every model has its own limits. What the model takes counts at once; anything else is put right on leaving.
function Seconds({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="flex h-9 cursor-text items-center gap-1.5 rounded-lg bg-muted px-3 text-sm focus-within:ring-2 focus-within:ring-ring/50">
      <Clock className="size-4 text-muted-foreground" />
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={typed ?? value}
        aria-label={`Length in seconds, ${min} to ${max}`}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setTyped(e.target.value);
          const n = Number(e.target.value);
          if (Number.isInteger(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => {
          if (typed !== null && Number(typed) > 0) onChange(Math.min(max, Math.max(min, Math.round(Number(typed)))));
          setTyped(null);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())} // it must not send a clip that costs money
        className="field-sizing-content min-w-4 [appearance:textfield] bg-transparent text-right font-medium tabular-nums outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      seconds
      <span className="ml-auto text-xs text-muted-foreground tabular-nums">{min}–{max}</span>
    </label>
  );
}

// How it should be made, all behind one button that says what is chosen: the kind, the shape, the model, its settings
// and how many, with what it costs. Each model shows only what it can take (server images.ts pictureCaps).
export default function MakeOptions({ options, setOptions, setKind, makers, one }: { options: Options; setOptions: (o: Options) => void; setKind: (k: Options['kind']) => void; makers?: Makers; one?: boolean }) {
  const [open, setOpen] = useState(false);
  const video = options.kind === 'video';
  const maker = makers?.[options.kind];
  const count = one ? 1 : options.count;
  const each = video ? makers?.video?.perSecond[options.resolution] : makers?.image?.perPicture[options.size];
  const usd = each == null ? null : each * count * (video ? options.seconds : 1);
  const shapes = makers?.aspects[options.kind] ?? [options.aspect];
  const sizes = makers?.image?.sizes ?? [];
  const cost = maker?.local ? 'Free: it runs on this computer' : usd != null ? `About ${fmtUsd(usd)}` : maker ? `Billed by ${maker.provider}` : 'Choose a model to start';

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger type="button" title="How it is made" className={cn('group flex h-8 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', makers && !maker ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'bg-muted/60 hover:bg-accent data-[state=open]:bg-accent')}>
        {maker ? <ProviderModelIcon providerId={maker.providerId} model={maker.model} className="size-4" /> : <Sparkles className="size-4 shrink-0" />}
        <span className="truncate font-medium">{maker ? modelLabel(maker.model) : 'Choose a model'}</span>
        <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground tabular-nums group-data-[state=open]:text-foreground">
          {video && maker && <span className="@max-lg:hidden">{options.resolution} · {options.seconds}s</span>}
          {maker && <Shape aspect={options.aspect} />}
          {maker && `x${count}`}
          <ChevronDown className="size-3.5" />
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" align="end" sideOffset={10} collisionPadding={8} aria-label="How it is made" className="z-50 flex max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1rem)] flex-col gap-2 overflow-y-auto rounded-2xl border bg-popover p-2.5 text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <Segments label="What to make" value={options.kind} options={['image', 'video']} onChange={setKind} show={(k) => (k === 'video' ? <><Film /> Video</> : <><ImageIcon /> Picture</>)} />
          {shapes.length <= 3 ? (
            <Segments label="Shape" value={options.aspect} options={shapes} onChange={(aspect) => setOptions({ ...options, aspect })} show={(a) => <><Shape aspect={a} /> {a}</>} />
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={`Shape: ${options.aspect}`} className="flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-muted px-3 text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50">
                  <Shape aspect={options.aspect} /> <span className="font-medium tabular-nums">{options.aspect}</span> <span className="text-muted-foreground">{SHAPES[options.aspect]}</span>
                  <ChevronDown className="ml-auto size-4 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" className={cn('w-75', shapes.length > 5 && 'grid grid-flow-col gap-0.5')} style={shapes.length > 5 ? { gridTemplateRows: `repeat(${Math.ceil(shapes.length / 2)}, auto)`, gridTemplateColumns: '1fr 1fr' } : undefined}>
                {shapes.map((a) => (
                  <DropdownMenuItem key={a} onSelect={() => setOptions({ ...options, aspect: a })} className={cn(a === options.aspect && 'bg-accent')}>
                    <Shape aspect={a} />
                    <span className="min-w-0">
                      <span className="block font-medium tabular-nums">{a}</span>
                      <span className="block truncate text-xs text-muted-foreground">{SHAPES[a]}</span>
                    </span>
                    {a === options.aspect && <Check className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <div className="border-t" />
          <ModelButton kind={options.kind} makers={makers} wide />
          {!video && sizes.length > 1 && <Segments label="Size" value={options.size} options={sizes} onChange={(size) => setOptions({ ...options, size })} />}
          {video && makers && <Segments label="Resolution" value={options.resolution} options={makers.resolutions} onChange={(resolution) => setOptions({ ...options, resolution })} />}
          {!video && <PictureThinkingPicker makers={makers} />}
          {video && <Seconds value={options.seconds} {...(makers?.video?.seconds ?? { min: 1, max: 600 })} onChange={(seconds) => setOptions({ ...options, seconds })} />}
          {!one && (
            <>
              <Heading>How many</Heading>
              <Segments label="How many" value={String(options.count)} options={['1', '2', '3', '4']} onChange={(n) => setOptions({ ...options, count: Number(n) })} show={(n) => `x${n}`} />
            </>
          )}
          <p className="pt-0.5 text-center text-xs text-muted-foreground tabular-nums" title={!video && makers?.image?.thinkingLevel && usd != null ? 'The pictures alone: thinking adds a little' : undefined}>{cost}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
