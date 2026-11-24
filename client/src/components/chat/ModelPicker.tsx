import { useState } from 'react';
import { Popover } from 'radix-ui';
import { Check, ChevronDown, Eye, Search, Sparkles, Star } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { AUTO, pickable, setModel, useModels } from '@/state/models.ts';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { cn } from '@/lib/utils';
import { modelLabel, modelRoute } from '@/lib/model-name.ts';

// The model, in the chat box (as Gemini and Antigravity have it): "<icon> DeepSeek V4.1 Flash". It opens a search over
// the provider's models, Auto first, then the starred ones. The effort is its own button (EffortPicker.tsx).
export default function ModelPicker() {
  const model = useStore((s) => s.model);
  const busy = useStore((s) => !!s.streaming);
  const { models, error, loading } = useModels();
  const list = pickable(models, model);
  const info = list.find((m) => m.id === model);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  // the id, the provider's name and the label written out: "gemini 3.6" finds gemini-3.6-flash
  const found = list.filter((m) => !query || `${m.id} ${m.name ?? ''} ${modelLabel(m.id, m.name)}`.toLowerCase().includes(query));
  const showAuto = !query || 'auto'.includes(query);
  const pick = (id: string) => {
    setModel(id);
    setOpen(false);
  };
  const label = model === AUTO ? 'Auto' : model ? modelLabel(model, info?.name) : 'Pick a model';

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ('');
      }}
    >
      <Popover.Trigger
        disabled={busy}
        title={busy ? 'The model can be changed once this reply is done' : `${model === AUTO ? 'Auto' : model}: change the model`}
        className="group flex h-8 max-w-64 min-w-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-sm outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-60 data-[state=open]:bg-muted"
      >
        {loading && !info && model !== AUTO ? <Spinner kind="busy" className="size-4" /> : model === AUTO ? <Sparkles className="size-4 shrink-0 text-primary" /> : <ModelIcon model={model} icon={info?.icon} className="size-4 shrink-0" />}
        <span className="truncate font-medium">{label}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 flex max-h-(--radix-popover-content-available-height) w-88 max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector('input')?.focus();
          }}
        >
          <label className="flex shrink-0 items-center gap-2 border-b px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const first = showAuto ? AUTO : found[0]?.id;
                if (first) pick(first);
              }}
              placeholder={loading ? 'Loading models…' : `Search ${list.length} models`}
              aria-label="Search the models"
              className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
          {/* a router lists hundreds: the list scrolls and gives way when the room is short, the search stays */}
          <div role="listbox" aria-label="Model" className="max-h-72 min-h-16 flex-1 overflow-y-auto p-1">
            {showAuto && (
              <Row selected={model === AUTO} onPick={() => pick(AUTO)}>
                <Sparkles className="size-4 shrink-0 text-primary" />
                <span className="truncate">Auto</span>
                <span className="truncate text-xs text-muted-foreground">picks a model</span>
              </Row>
            )}
            {found.map((m) => (
              <Row key={m.id} selected={m.id === model} onPick={() => pick(m.id)} title={m.id}>
                {m.loaded.length > 0 && <span className="size-2 shrink-0 rounded-full bg-emerald-500" title="Loaded" />}
                <ModelIcon model={m.id} icon={m.icon} className="size-4 shrink-0" />
                <span className="truncate">{modelLabel(m.id, m.name)}</span>
                {/* the route, muted: two routers may serve the same model */}
                {modelRoute(m.id) && <span className="min-w-0 truncate text-xs text-muted-foreground">{modelRoute(m.id)}</span>}
                {m.starred && <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label="Starred" />}
                {(m.params || m.quant) && <span className="shrink-0 text-xs text-muted-foreground">{[m.params, m.quant].filter(Boolean).join(' · ')}</span>}
                {m.vision && <Eye className="size-3.5 shrink-0 text-emerald-600" aria-label="Sees images" />}
                <ModelErrorBadge error={m.error} />
              </Row>
            ))}
            {!found.length && !showAuto && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{error ? `Could not load models: ${error}` : loading ? 'Loading models…' : 'No model matches'}</p>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const Row = ({ selected, onPick, title, children }: { selected: boolean; onPick: () => void; title?: string; children: React.ReactNode }) => (
  <button
    type="button"
    role="option"
    aria-selected={selected}
    title={title}
    onClick={onPick}
    className={cn('flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] outline-none hover:bg-accent focus-visible:bg-accent', selected && 'font-medium')}
  >
    {children}
    <span className="flex-1" />
    {selected && <Check className="size-4 shrink-0 text-primary" />}
  </button>
);
