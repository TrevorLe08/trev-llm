import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Popover, Slider } from 'radix-ui';
import { ChevronDown, Sparkles, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { modelsQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { agentModelsQuery, type AgentModelsConfig } from '@/components/models/AgentModelsPanel.tsx';
import { setBoardEffort, setEffort, useStore } from '@/state/store.ts';
import { AUTO, useSelectedModel } from '@/state/models.ts';
import { reducedMotion } from '@/state/appearance.ts';
import { AGENT_LEVELS, CHAT_LEVELS, EFFORT_LABEL, PLAN_EFFORTS, capEffort, effortOf, type Effort } from '@/types.ts';
import { cn } from '@/lib/utils';

export { EFFORT_LABEL };
const SHORT_LABEL: Record<Exclude<Effort, 'ultra'>, string> = { none: 'Off', low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', max: 'Max' };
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

// How hard the model thinks for the next replies: the levels this mode and model take. Chats go up to High; an agent
// run up to Ultracode. A level picked earlier above what this model takes is shown at its cap. Null: the model has
// no reasoning control.
// `board`: a generation's agent, which keeps its own level.
export function useEffort(agent: boolean, board = false) {
  const isAuto = useStore((s) => s.model === AUTO);
  const info = useSelectedModel();
  const raw = useStore((s) => (agent ? s.agentEffort : board ? s.boardEffort : s.effort));
  const picked = effortOf(raw, agent);
  const auto = !agent && isAuto && !raw; // a chat with Auto and no level picked: the decision model picks it per message
  const all = agent ? AGENT_LEVELS : CHAT_LEVELS;
  // Auto: every level (the server caps it to the model Auto picks). Ultra is the model's top level plus longer limits
  // and a check-everything prompt (server: ultraOptions), so any model that thinks has it.
  const own = isAuto ? all : all.filter((e) => e !== 'ultra' && info?.reasoning?.includes(e));
  const levels = !agent || isAuto || !own.length ? own : [...own, 'ultra' as const];
  if (!levels.length) return null;
  const level = capEffort(levels, picked) ?? levels[0];
  const i = levels.indexOf(level);
  const top = agent && i === levels.length - 1 && i > levels.indexOf('high'); // an agent's highest level above High
  return { isAuto, auto, name: isAuto ? 'Auto' : (info?.name ?? info?.id ?? ''), picked, own, levels, level, i, top, tone: top ? 'text-violet-600 dark:text-violet-400' : 'text-primary' };
}

// The effort slider, with what the level is for under it.
export function EffortSlider({ agent, board }: { agent: boolean; board?: boolean }) {
  const e = useEffort(agent, board);
  const providerId = useStore((s) => s.providerId);
  const activeModel = useStore((s) => s.model);
  const { data: agentModels } = useQuery({ ...agentModelsQuery, enabled: agent });
  const { data: providers = [] } = useQuery({ ...providersQuery, enabled: agent });
  const hasSeparatePlanner = agent && !!agentModels?.plan && (agentModels.plan.providerId !== providerId || agentModels.plan.model !== activeModel);
  const planProv = providers.find((p) => p.id === agentModels?.plan?.providerId);
  const { data: planListed = [] } = useQuery({ ...modelsQuery(agentModels?.plan?.providerId ?? ''), enabled: hasSeparatePlanner && planProv?.kind !== 'llamacpp', retry: false });
  const planMeta = agentModels?.plan ? planListed.find((m) => m.id === agentModels.plan!.model) : undefined;
  const planLevels = planMeta?.reasoning?.length ? PLAN_EFFORTS.filter((x) => planMeta.reasoning!.includes(x)) : PLAN_EFFORTS;
  const [savingPlan, setSavingPlan] = useState(false);
  const setPlanEffort = async (next: Exclude<Effort, 'ultra'> | null) => {
    setSavingPlan(true);
    try {
      const res = await api<AgentModelsConfig>('/settings/agent-models', 'PUT', { planEffort: next });
      queryClient.setQueryData(agentModelsQuery.queryKey, res);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingPlan(false);
    }
  };
  // moved up to the top level just now: ripples and a violet glow for a few seconds (not on opening)
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!burst) return;
    const t = setTimeout(() => setBurst(0), 2500);
    return () => clearTimeout(t);
  }, [burst]);
  if (!e) return null;
  const { levels, level, picked, i, top, tone, name, isAuto, auto, own } = e;
  return (
    <div data-burst={burst ? '' : undefined} className="relative">
      <div className="p-3.5">
      <p className={cn('mb-2.5 text-center text-sm font-semibold', top && tone)}>
        {top ? (
          hasSeparatePlanner ? 'Consumes tokens faster · Execute' : 'Consumes tokens faster'
        ) : (
          <>
            {hasSeparatePlanner && <span className="text-muted-foreground font-normal">Execute: </span>}
            <span className={tone}>{auto ? 'Auto' : EFFORT_LABEL[level]}</span> effort
          </>
        )}
      </p>
      {/* a chat with Auto: the decision model may pick the level per message; moving the slider picks one instead */}
      {isAuto && !agent && !board && (
        <button
          type="button"
          aria-pressed={auto}
          onClick={() => setEffort(auto ? level : '', false)}
          className={cn('mb-2.5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors', auto ? 'border-primary/60 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted')}
        >
          <Sparkles className="size-3.5" /> Let the decision model pick
        </button>
      )}
      <Slider.Root
        min={0}
        max={Math.max(levels.length - 1, 1)}
        step={1}
        value={[i]}
        disabled={levels.length < 2}
        onValueChange={([v]) => {
          if (board) setBoardEffort(levels[v]);
          else setEffort(levels[v], agent);
          if (agent && v === levels.length - 1 && v > levels.indexOf('high')) setBurst(Date.now());
        }}
        // the knob (Radix's wrapper span) and the fill glide to each level instead of jumping
        className={cn('relative flex h-8 w-full touch-none items-center select-none data-[disabled]:opacity-60 [&>span]:transition-[left] [&>span]:duration-300 [&>span]:ease-out motion-reduce:[&>span]:transition-none', auto && 'opacity-50')}
      >
        <Slider.Track className={cn('relative h-full grow overflow-hidden rounded-full bg-muted transition-shadow duration-500', top && 'shadow-[0_0_18px_rgb(139_92_246/0.55)]')}>
          {/* not Slider.Range: its end is the value's % of the whole track, while Radix keeps the knob inside it, so the
              fill stopped short of the knob's centre. This one ends at the knob's right edge, under the knob. */}
          <span
            className="absolute inset-y-0 left-0 overflow-hidden rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none"
            style={{ width: `calc(2rem + (100% - 2rem) * ${levels.length > 1 ? i / (levels.length - 1) : 0})` }}
          >
            <span className={cn('ultracode-bar absolute inset-0 transition-opacity duration-500', !top && 'opacity-0')} />
          </span>
          {top && SPARKS.map(([y, t, d, px]) => <span key={y} className="effort-spark absolute rounded-full bg-white" style={{ top: `${y}%`, width: px, height: px, animationDuration: `${t}s`, animationDelay: `-${d}s` }} />)}
          {/* a dot per level, under the knob's centre at that level (Radix keeps the knob inside the track) */}
          {levels.map((l, k) => (
            <span key={l} className={cn('absolute top-1/2 size-1 -translate-1/2 rounded-full', k <= i ? 'bg-white/45' : 'bg-foreground/20')} style={{ left: `calc(1rem + (100% - 2rem) * ${levels.length > 1 ? k / (levels.length - 1) : 0})` }} />
          ))}
        </Slider.Track>
        <Slider.Thumb
          aria-label="Thinking effort"
          aria-valuetext={EFFORT_LABEL[level]}
          className={cn('relative block size-8 rounded-full bg-white shadow-[0_1px_5px_rgb(0_0_0/0.3)] outline-none transition-transform active:scale-95 focus-visible:ring-4 focus-visible:ring-ring/50', burst && 'effort-pop')}
        >
          {/* rings spread from the knob; a new key plays them again */}
          {!!burst && [0, 0.2, 0.4].map((d) => <span key={`${burst}-${d}`} className="effort-ripple pointer-events-none absolute inset-0 rounded-full border-2 border-violet-400" style={{ animationDelay: `${d}s` }} />)}
        </Slider.Thumb>
      </Slider.Root>
      {/* always two lines high, so the picker does not jump as the hint changes */}
      <p className="mt-2 min-h-[2lh] text-center text-[11px] leading-snug text-muted-foreground">
        {auto ? 'The decision model (Roles → Decision) picks it for each message; without one, Medium.'
        : level !== picked ? `${name} doesn't take ${EFFORT_LABEL[picked]}: it uses ${EFFORT_LABEL[level]}.`
        : isAuto ? 'Applied to the model Auto picks, capped to what it takes.'
        : level === 'ultra' ? `${isAuto ? 'Its' : EFFORT_LABEL[own.at(-1)!]} thinking, twice the limits, helpers for wide jobs, checks everything.`
        : EFFORT_HINT[level]}
      </p>
      </div>
      {hasSeparatePlanner && (
        <div className="border-t bg-muted/20 px-3.5 py-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-foreground">Plan effort</span>
            <span className="truncate font-mono text-[10px] text-muted-foreground" title={agentModels!.plan!.model}>
              {agentModels!.plan!.model}
            </span>
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Planning effort">
            <button
              type="button"
              disabled={savingPlan}
              onClick={() => void setPlanEffort(null)}
              className={cn(
                'cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50',
                !agentModels?.planEffort ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              Same
            </button>
            {planLevels.map((lvl) => (
              <button
                key={lvl}
                type="button"
                disabled={savingPlan}
                onClick={() => void setPlanEffort(lvl)}
                className={cn(
                  'cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50',
                  agentModels?.planEffort === lvl ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {SHORT_LABEL[lvl]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// How hard the model thinks, beside Send in the chat box: "⚡ High", Ultracode in its gradient. It opens the slider.
// Nothing for a model without reasoning control.
export default function EffortPicker({ agent, board, locked }: { agent: boolean; board?: boolean; locked?: boolean }) {
  const [open, setOpen] = useState(false);
  const gradId = useId();
  const e = useEffort(agent, board);
  const providerId = useStore((s) => s.providerId);
  const activeModel = useStore((s) => s.model);
  const { data: agentModels } = useQuery({ ...agentModelsQuery, enabled: agent });
  if (!e) return null;
  const ultra = e.level === 'ultra';
  const animate = typeof window !== 'undefined' && !reducedMotion();
  const hasSeparatePlanner = agent && !!agentModels?.plan && (agentModels.plan.providerId !== providerId || agentModels.plan.model !== activeModel);
  const planNote = hasSeparatePlanner ? ` · Plan: ${agentModels.planEffort ? EFFORT_LABEL[agentModels.planEffort] : 'Same as execute'}` : '';
  return (
    <Popover.Root open={open && !locked} onOpenChange={setOpen}>
      <Popover.Trigger
        disabled={locked}
        title={`Thinking effort: ${e.auto ? 'Auto' : EFFORT_LABEL[e.level]}${planNote} — ${locked ? 'locked while the AI is running' : 'click to change'}`}
        aria-label={`Thinking effort: ${e.auto ? 'Auto' : EFFORT_LABEL[e.level]}${planNote}`}
        className="disabled:pointer-events-none disabled:opacity-50 group relative flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-muted @[400px]:gap-1.5 @[400px]:px-2.5"
      >
        {ultra && (
          <svg width="0" height="0" className="pointer-events-none absolute" aria-hidden>
            <defs>
              <linearGradient id={gradId} gradientUnits="objectBoundingBox" x1="0" y1="0" x2="2" y2="0" spreadMethod="repeat">
                <stop offset="0%" stopColor="#3b82f6" />
                <stop offset="50%" stopColor="#8b5cf6" />
                <stop offset="100%" stopColor="#3b82f6" />
                {animate && <animateTransform attributeName="gradientTransform" type="translate" from="0 0" to="-2 0" dur="4s" repeatCount="indefinite" />}
              </linearGradient>
            </defs>
          </svg>
        )}
        <Zap
          className={cn('size-3.5 shrink-0 fill-current', !ultra && 'text-muted-foreground')}
          style={ultra ? { fill: `url(#${gradId})`, stroke: `url(#${gradId})` } : undefined}
        />
        {/* the narrow box of a generation's agent: the level always in sight, in short, and the room goes to the model's name */}
        <span className={cn('font-medium', !board && 'hidden @[400px]:inline', ultra ? 'ultracode-text' : e.tone)}>{e.auto ? 'Auto' : board && e.level !== 'ultra' ? SHORT_LABEL[e.level] : EFFORT_LABEL[e.level]}</span>
        {!board && <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="effort-popover relative z-50 w-64 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border bg-popover p-0 text-popover-foreground shadow-lg transition-[box-shadow,border-color] duration-700 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <EffortSlider agent={agent} board={board} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
