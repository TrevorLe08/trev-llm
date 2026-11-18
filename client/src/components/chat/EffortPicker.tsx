import { useEffect, useState } from 'react';
import { ChevronUp, Zap } from 'lucide-react';
import { Popover, Slider } from 'radix-ui';
import { setEffort, useStore } from '@/state/store.ts';
import { AUTO, useSelectedModel } from '@/state/models.ts';
import { AGENT_LEVELS, CHAT_LEVELS, capEffort, effortOf, type Effort } from '@/types.ts';
import { cn } from '@/lib/utils';

export const EFFORT_LABEL: Record<Effort, string> = { none: 'Off', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultracode' };
// What each level is for, under the slider (Ultracode's is said with the model's own top level).
const EFFORT_HINT: Record<Exclude<Effort, 'ultra'>, string> = {
  none: 'No thinking: it answers straight away.',
  low: 'A quick think: fastest and cheapest, for simple jobs.',
  medium: 'Thinks it through: a balance of speed and care.',
  high: 'Thinks long: for hard code, maths and plans.',
  xhigh: 'Thinks longer still: for tricky work of many steps.',
  max: "The model's deepest thinking: slowest and most thorough.",
};

// The sparkles that fly right to left on the top level's track: [top %, seconds per crossing, start offset s, size px]
const SPARKS = [[30, 2.6, 0, 3], [62, 3.4, 1.2, 2], [45, 2.2, 0.5, 4], [72, 3, 2.1, 3], [22, 3.8, 2.8, 2], [55, 2.8, 1.7, 3], [38, 3.2, 0.9, 2]];

// How hard the model thinks for the next replies: a slider of the levels this mode and model take. Chats go up to
// High; an agent run up to Ultracode. A level picked earlier above what this model takes is shown at its cap.
export default function EffortPicker({ agent }: { agent: boolean }) {
  const isAuto = useStore((s) => s.model === AUTO);
  const info = useSelectedModel();
  const all = agent ? AGENT_LEVELS : CHAT_LEVELS;
  // Auto: every level (the server caps it to the model Auto picks). Ultra is the model's top level plus longer limits
  // and a check-everything prompt (server: ultraOptions), so any model that thinks has it.
  const own = isAuto ? all : all.filter((e) => e !== 'ultra' && info?.reasoning?.includes(e));
  const levels = !agent || isAuto || !own.length ? own : [...own, 'ultra' as const];
  const picked = effortOf(useStore((s) => (agent ? s.agentEffort : s.effort)), agent);
  // moved up to the top level just now: ripples over the card and a violet border for a few seconds (not on opening)
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!burst) return;
    const t = setTimeout(() => setBurst(0), 2500);
    return () => clearTimeout(t);
  }, [burst]);
  if (!levels.length) return null;
  const level = capEffort(levels, picked) ?? levels[0];
  const i = levels.indexOf(level);
  const top = agent && i === levels.length - 1 && i > levels.indexOf('high'); // an agent's highest level above High
  const name = isAuto ? 'Auto' : (info?.name ?? info?.id ?? '');
  const tone = top ? 'text-violet-600 dark:text-violet-400' : 'text-primary';
  return (
    <Popover.Root>
      <Popover.Trigger
        title="How much the model thinks before answering"
        className="flex h-8 max-w-60 min-w-0 cursor-pointer items-center gap-1.5 rounded-full bg-muted px-3 text-xs font-medium outline-none hover:bg-muted/80 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Zap className="size-3.5 shrink-0 fill-current" />
        <span className="truncate">Effort</span>
        <span className={cn('shrink-0', tone)}>{EFFORT_LABEL[level]}</span>
        <ChevronUp className="size-3.5 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          className={cn('relative z-50 w-64 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-lg transition-[border-color,box-shadow] duration-700 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95', burst && 'border-violet-400 shadow-[0_0_28px_rgb(139_92_246/0.45)]')}
        >
          <p className={cn('mb-2.5 text-center text-sm font-semibold', top && tone)}>
            {top ? 'Consumes tokens faster' : <><span className={tone}>{EFFORT_LABEL[level]}</span> effort</>}
          </p>
          <Slider.Root
            min={0}
            max={Math.max(levels.length - 1, 1)}
            step={1}
            value={[i]}
            disabled={levels.length < 2}
            onValueChange={([v]) => {
              setEffort(levels[v], agent);
              if (agent && v === levels.length - 1 && v > levels.indexOf('high')) setBurst(Date.now());
            }}
            // the knob (Radix's wrapper span) and the fill glide to each level instead of jumping
            className="relative flex h-8 w-full touch-none items-center select-none data-[disabled]:opacity-60 [&>span]:transition-[left] [&>span]:duration-300 [&>span]:ease-out motion-reduce:[&>span]:transition-none"
          >
            <Slider.Track className={cn('relative h-full grow overflow-hidden rounded-full bg-muted transition-shadow duration-500', top && 'shadow-[0_0_18px_rgb(139_92_246/0.55)]')}>
              {/* not Slider.Range: its end is the value's % of the whole track, while Radix keeps the knob inside it, so the
                  fill stopped short of the knob's centre. This one ends at the knob's right edge, under the knob. */}
              <span
                className="absolute inset-y-0 left-0 overflow-hidden rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none"
                style={{ width: `calc(2rem + (100% - 2rem) * ${levels.length > 1 ? i / (levels.length - 1) : 0})` }}
              >
                <span className={cn('absolute inset-0 bg-linear-to-r from-blue-600 to-violet-400 transition-opacity duration-500', !top && 'opacity-0')} />
              </span>
              {top && SPARKS.map(([y, t, d, px]) => <span key={y} className="effort-spark absolute rounded-full bg-white" style={{ top: `${y}%`, width: px, height: px, animationDuration: `${t}s`, animationDelay: `-${d}s` }} />)}
              {/* a dot per level, under the knob's centre at that level (Radix keeps the knob inside the track) */}
              {levels.map((e, k) => (
                <span key={e} className={cn('absolute top-1/2 size-1 -translate-1/2 rounded-full', k <= i ? 'bg-white/45' : 'bg-foreground/20')} style={{ left: `calc(1rem + (100% - 2rem) * ${levels.length > 1 ? k / (levels.length - 1) : 0})` }} />
              ))}
            </Slider.Track>
            <Slider.Thumb
              aria-label="Thinking effort"
              aria-valuetext={EFFORT_LABEL[level]}
              className={cn('relative block size-8 rounded-full bg-white shadow-[0_1px_5px_rgb(0_0_0/0.3)] outline-none transition-transform active:scale-95 focus-visible:ring-4 focus-visible:ring-ring/50', burst && 'effort-pop')}
            >
              {/* rings spread from the knob over the whole card; a new key plays them again */}
              {!!burst && [0, 0.2, 0.4].map((d) => <span key={`${burst}-${d}`} className="effort-ripple pointer-events-none absolute inset-0 rounded-full border-2 border-violet-400" style={{ animationDelay: `${d}s` }} />)}
            </Slider.Thumb>
          </Slider.Root>
          {/* always two lines high: a card that grew with a longer hint no longer fit above and flipped below the button */}
          <p className="mt-2 min-h-[2lh] text-center text-[11px] leading-snug text-muted-foreground">
            {level !== picked ? `${name} doesn't take ${EFFORT_LABEL[picked]}: it uses ${EFFORT_LABEL[level]}.`
            : isAuto ? 'Applied to the model Auto picks, capped to what it takes.'
            : level === 'ultra' ? `${isAuto ? 'Its' : EFFORT_LABEL[own.at(-1)!]} thinking, twice the limits, helpers for wide jobs, checks everything.`
            : EFFORT_HINT[level]}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
