import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, FlaskConical, MoreHorizontal, Plus, Power, Search, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { modelIconsQuery, modelsQuery, providersQuery, queryClient } from '@/api/queries.ts';
import IconPicker from '@/components/models/IconPicker.tsx';
import ModelPicker, { CUSTOM, type ModelChoice, type PickerTab } from '@/components/models/ModelPicker.tsx';
import PriceEditor from '@/components/models/PriceEditor.tsx';
import TestStatus from '@/components/models/TestStatus.tsx';
import type { TestResult } from '@/state/store.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { iconFor } from '@/lib/model-icons.ts';
import { FREE, modelLabel } from '@/lib/model-name.ts';
import Pager from '@/components/ui/pager.tsx';
import { cn } from '@/lib/utils';

const PAGE = 20;
const FILTERS = { all: 'All', free: 'Free' } as const;
const same = (a: ModelChoice | null | undefined, providerId: string, model: string) => a?.providerId === providerId && a.model === model;

/** The models a tab (Embedding, Image, Voice, Title, Decision) can use, from the provider picked above the table: the
 *  same table as the Text tab (icon, name, price, test, a ⋯ menu), with "Use this model" in the menu.
 *  `testBody`: what the tab's test request sends besides the choice; `shown(r)`: what a passed test shows (a picture). */
export default function RoleModels({
  tab,
  browse,
  onBrowse,
  inUse,
  onUse,
  onOff,
  sameModel,
  busy,
  per,
  testBody,
  shown,
  onSettings,
  added,
  onAdd,
  onRemove,
}: {
  tab: PickerTab;
  browse: ModelChoice;
  onBrowse: (c: ModelChoice) => void;
  inUse: ModelChoice | null | undefined;
  onUse: (c: ModelChoice) => void;
  onOff?: () => void;
  sameModel?: { label?: string; description?: string; selected: boolean; onPick: () => void };
  busy?: boolean;
  per?: string;
  testBody?: (c: ModelChoice) => Record<string, unknown>;
  shown?: (r: Record<string, unknown>) => { text: string; extra?: ReactNode };
  onSettings?: (c: ModelChoice) => void;
  added?: ModelChoice[]; // with onAdd: more models in use besides `inUse` (the Agent tab's subagent pool)
  onAdd?: (c: ModelChoice) => void;
  onRemove?: (c: ModelChoice) => void;
}) {
  const { providerId } = browse;
  const { data: providers = [] } = useQuery(providersQuery);
  const provider = providers.find((p) => p.id === providerId);
  const reuseProvider = (tab === 'agent' || tab === 'title' || tab === 'ocr') && !!provider && provider.kind !== 'llamacpp' && providerId !== CUSTOM;
  const { data: fetchedIds = [], error: fetchedError, isFetching: fetchedBusy } = useQuery({
    queryKey: [`${tab}-models`, providerId], // the same list ModelPicker fetches
    queryFn: () => api<string[]>(`/settings/${tab}/models`, 'POST', { providerId }),
    enabled: !!providerId && providerId !== CUSTOM && !reuseProvider,
    staleTime: 60_000,
    retry: false,
  });
  // names, context and listed prices where the provider lists them (never llama.cpp's: listing can start llama-server)
  const metaQuery = useQuery({ ...modelsQuery(providerId), enabled: !!provider && provider.kind !== 'llamacpp', retry: false });
  const meta = metaQuery.data ?? [];
  const ids = reuseProvider ? meta.filter((m) => m.type !== 'embedding').map((m) => m.id) : fetchedIds;
  const error = reuseProvider ? metaQuery.error : fetchedError;
  const isFetching = reuseProvider ? metaQuery.isFetching : fetchedBusy;
  const { data: icons = [] } = useQuery(modelIconsQuery);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<keyof typeof FILTERS>('all');
  const [typed, setTyped] = useState('');
  const [tests, setTests] = useState<Record<string, TestResult & { extra?: ReactNode }>>({});
  const [pg, setPg] = useState({ key: '', n: 0 });

  // the one in use first, when it is this provider's
  const list = inUse?.providerId === providerId && inUse.model && !ids.includes(inUse.model) ? [inUse.model, ...ids] : [...ids].sort((a, b) => +same(inUse, providerId, b) - +same(inUse, providerId, a));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matched = list.filter((id) => {
    const hay = `${id} ${meta.find((m) => m.id === id)?.name ?? ''}`.toLowerCase();
    return words.every((w) => (w.startsWith('-') && w.length > 1 ? !hay.includes(w.slice(1)) : hay.includes(w)));
  });
  const isFree = (id: string) => FREE.test(id);
  const rows = only === 'free' ? matched.filter(isFree) : matched;
  const filterKey = `${providerId}\n${q}\n${only}`;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = pg.key === filterKey ? Math.min(pg.n, pages - 1) : 0;

  const choiceOf = (model: string): ModelChoice => ({ ...browse, model });
  const keyOf = (model: string) => `${providerId}\n${model}`;
  const test = async (model: string) => {
    const k = keyOf(model);
    setTests((t) => ({ ...t, [k]: { status: 'busy' } }));
    const t0 = Date.now();
    try {
      const r = await api<Record<string, unknown>>(`/settings/${tab}/test`, 'POST', { choice: choiceOf(model), ...testBody?.(choiceOf(model)) });
      const s = shown?.(r) ?? { text: String(r.sample ?? '') };
      setTests((t) => ({ ...t, [k]: { status: 'ok', ms: Date.now() - t0, reply: s.text, extra: s.extra } }));
    } catch (err) {
      setTests((t) => ({ ...t, [k]: { status: 'error', ms: Date.now() - t0, error: (err as Error).message } }));
    }
  };
  const pickIcon = async (model: string, icon: string | null) => {
    try {
      queryClient.setQueryData(modelIconsQuery.queryKey, await api<typeof icons>('/model-icons', 'PUT', { providerId, model, icon }));
      void queryClient.invalidateQueries({ queryKey: modelsQuery(providerId).queryKey });
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs" aria-label="Models to pick from">
      <div className="space-y-2.5 border-b bg-muted/20 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <ModelPicker tab={tab} label={tab} value={browse} onChange={onBrowse} browse />
          <div className="relative w-64 sm:w-72">
            <Search className="pointer-events-none z-10 absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-8" placeholder="Filter: words to match, -word to leave out…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter models" />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Show only">
            {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={only === k}
                onClick={() => setOnly(k)}
                className={cn('filter-pill cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors', only === k ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground/80 hover:text-foreground')}
              >
                {FILTERS[k]} <span className="tabular-nums opacity-80">{k === 'all' ? matched.length : matched.filter(isFree).length}</span>
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {rows.length} model{rows.length === 1 ? '' : 's'}
          </span>
        </div>
        {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      </div>

      <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Model</TableHead>
              <TableHead className="text-right">Context</TableHead>
              <TableHead className="text-right" title={per ? `USD per 1M tokens, and per ${per}` : 'USD per 1M tokens, input / output'}>
                Price{per ? '' : ' in / out'}
              </TableHead>
              <TableHead>Test</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sameModel && (
              <TableRow className={cn(sameModel.selected && 'bg-primary/5')}>
                <TableCell className="pl-4">
                  <div className="flex items-center gap-2">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10">
                      <Sparkles className="size-4 text-primary" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium">
                        {sameModel.label ?? 'Same model'}
                        {sameModel.selected && (
                          <Badge variant="secondary" className="text-primary">
                            <Check /> In use
                          </Badge>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{sameModel.description ?? "Uses the run's chat model"}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="text-right text-muted-foreground">—</TableCell>
                <TableCell className="text-right text-muted-foreground">—</TableCell>
                <TableCell className="text-xs text-muted-foreground">Follows chat model</TableCell>
                <TableCell>
                  <div className="flex justify-end">
                    {!sameModel.selected && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={sameModel.onPick}>
                        Use
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            )}
            {rows.slice(page * PAGE, (page + 1) * PAGE).map((id) => {
              const m = meta.find((x) => x.id === id);
              const isDefault = same(inUse, providerId, id);
              const inPool = isDefault || !!added?.some((a) => same(a, providerId, id));
              const used = inPool;
              const label = modelLabel(id, m?.name);
              const r = tests[keyOf(id)];
              return (
                <TableRow key={id} className={cn(used && 'bg-primary/5')}>
                  <TableCell className="pl-4">
                    <div className="flex items-center gap-2">
                      <IconPicker name={id} icon={icons.find((i) => i.providerId === providerId && i.model === id)?.icon ?? m?.icon} guess={iconFor(id)} onPick={(i) => void pickIcon(id, i)} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium">
                          {label}
                          {used && (
                            <Badge variant="secondary" className="text-primary">
                              <Check /> {onAdd ? (isDefault ? 'Default' : 'In list') : 'In use'}
                            </Badge>
                          )}
                        </div>
                        {(onAdd || label !== id) && <div className="truncate font-mono text-xs text-muted-foreground">{id}</div>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{m?.maxContext ? m.maxContext.toLocaleString() : ''}</TableCell>
                  <TableCell className="text-right">
                    <PriceEditor providerId={providerId} model={id} listed={m?.price} per={per} className="-mr-1.5" />
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex items-center gap-2">
                      <TestStatus r={r} model={id} />
                      {r?.status === 'ok' && r.extra}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {!used && (
                        onAdd ? (
                          <Button variant="outline" size="sm" disabled={busy} onClick={() => onAdd(choiceOf(id))}>
                            <Plus className="size-3.5" /> Add
                          </Button>
                        ) : (
                          <Button variant="outline" size="sm" disabled={busy} onClick={() => onUse(choiceOf(id))}>
                            Use
                          </Button>
                        )
                      )}
                      {used && onRemove && (
                        <Button variant="ghost" size="sm" disabled={busy} className="text-muted-foreground hover:text-destructive" onClick={() => onRemove(choiceOf(id))}>
                          Remove
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`More for ${id}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {!isDefault && (
                            <DropdownMenuItem disabled={busy} onSelect={() => onUse(choiceOf(id))}>
                              <Check /> {onAdd ? 'Set as default' : 'Use this model'}
                            </DropdownMenuItem>
                          )}
                          {!used && onAdd && (
                            <DropdownMenuItem disabled={busy} onSelect={() => onAdd(choiceOf(id))}>
                              <Plus /> Add to subagent list
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem disabled={r?.status === 'busy'} onSelect={() => void test(id)}>
                            <FlaskConical /> Test
                          </DropdownMenuItem>
                          {onSettings && provider && (
                            <DropdownMenuItem onSelect={() => onSettings(choiceOf(id))}>
                              <SlidersHorizontal /> Settings
                            </DropdownMenuItem>
                          )}
                          {used && (onRemove || onOff) && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => (onRemove ? onRemove(choiceOf(id)) : onOff?.())}>
                                {onRemove ? <Trash2 /> : <Power />} {onRemove ? 'Remove from list' : 'Turn off'}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {(!rows.length || (isFetching && !ids.length)) && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  {!providerId ? 'Pick a provider to see its models' : isFetching ? 'Loading…' : list.length ? 'No models match the filter' : 'This provider lists none: type a model name below'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {page * PAGE + 1}–{Math.min((page + 1) * PAGE, rows.length)} of {rows.length}
            </span>
            <Pager page={page} pages={pages} onPage={(n) => setPg({ key: filterKey, n })} label="Model pages" prevLabel="Previous models" nextLabel="Next models" />
          </div>
        )}
        {/* a model the provider does not list (a sub provider without a list, a new one) */}
        {providerId && (
          <form
            className="flex flex-wrap items-center gap-2 border-t bg-muted/10 px-4 py-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!typed.trim()) return;
              const c = choiceOf(typed.trim());
              if (onAdd) {
                onAdd(c);
                setTyped('');
              } else {
                onUse(c);
              }
            }}
          >
            <span className="text-xs text-muted-foreground">Not listed?</span>
            <Input className="h-8 w-72" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Model name" aria-label="Model name to use" />
            <Button type="submit" variant="outline" size="sm" disabled={busy || !typed.trim()}>
              {onAdd ? 'Add' : 'Use'}
            </Button>
          </form>
        )}
    </section>
  );
}
