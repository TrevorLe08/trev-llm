import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, ArrowUpDown, ChartArea, ChartColumnStacked, ChartLine, ChartNoAxesColumn, ChartPie, ChevronDown, ChevronRight, Info, Minus, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { providersQuery, usageQuery } from '@/api/queries.ts';
import { usePriceBook } from '@/state/models.ts';
import type { ChatMode, ModelPrice, Provider, UsageFilter, UsageKind, UsageReport, UsageSums } from '@/types.ts';
import { cn } from '@/lib/utils';
import { fmtUsd, tokenCost } from '@/lib/cost.ts';
import ModelIcon, { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import Chart, { fmt } from '@/components/ui-intelligent/Chart.tsx';
import { curve } from '@/components/ui-intelligent/curve.ts';
import Pager from '@/components/ui/pager.tsx';
import { compact, groupModels, modelKey, type ModelGroup } from '@/lib/usage.ts';
import { modelLabel } from '@/lib/model-name.ts';

type Metric = 'tokens' | 'requests' | 'cost';
const METRICS = [
  ['tokens', 'Tokens'],
  ['requests', 'Requests'],
  ['cost', 'Cost'],
] as const;
// the cards' colours, kept by the charts: orange input, sky cache, emerald output, amber cost
const [REQUESTS, INPUT, CACHED, OUTPUT, COST] = ['#6366f1', '#f97316', '#0ea5e9', '#10b981', '#f59e0b'];
const BAR: Record<Metric, string> = {
  tokens: '#3b82f6',
  requests: REQUESTS,
  cost: COST,
};
// a series or slice each, told apart in both themes; grey is the rest added up
const PALETTE = ['#6366f1', '#f97316', '#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#14b8a6'];
const DONUT = 8; // slices of a donut, the last the rest added up
const OTHER = '#94a3b8';
type View = 'area' | 'bar' | 'line';
const VIEWS: [View, React.ReactNode, string][] = [
  ['area', <ChartArea className="size-3.5" />, 'Stacked area'],
  ['bar', <ChartColumnStacked className="size-3.5" />, 'Stacked bars'],
  ['line', <ChartLine className="size-3.5" />, 'Lines'],
];
type Split = 'type' | 'model' | 'provider' | 'use';
const SPLITS: [Split, string][] = [
  ['type', 'Token type'],
  ['model', 'Model'],
  ['provider', 'Provider'],
  ['use', 'Use'],
];
const SPLIT_TOP = 5; // series of a split time chart before the rest add up to one
const usd = (v: number) => (v >= 1e4 ? `$${compact(v)}` : fmtUsd(v));

const RANGES = [
  ['today', 'Today'],
  ['24h', '24h'],
  ['7d', '7 days'],
  ['30d', '30 days'],
  ['all', 'All'],
] as const;

const KINDS: Record<UsageKind, string> = {
  chat: 'Chat replies',
  search: 'Question rewrites (notebook search)',
  compact: '/compact summaries',
  studio: 'Studio',
  summary: 'Source summaries',
  embed: 'Embedding',
  image: 'Pictures',
  video: 'Videos',
  speech: 'Voices (podcasts)',
  ocr: 'Vision OCR',
  title: 'Chat titles',
  decision: 'Decisions (Auto)',
  test: 'Connection tests',
};

// Chat replies by the chat they were for; none: a chat deleted before the mode was kept with the call.
const MODES: Record<ChatMode, string> = {
  agent: 'Agent mode',
  notebook: 'Notebook chats',
  trev: 'Trev chats',
  chat: 'Ordinary chats',
};
const useLabel = (kind: UsageKind, mode: ChatMode | null) => (kind === 'chat' ? (mode ? MODES[mode] : 'Deleted chats (mode unknown)') : (KINDS[kind] ?? kind));
const useKey = (kind: string, mode: string | null) => `${kind}:${mode ?? ''}`;

// A tag of the filters: included (only calls with it, or another included tag of its group) or excluded.
type TagState = 'in' | 'out';
type Group = 'kind' | 'provider' | 'model';
type Tags = Record<Group, Record<string, TagState>>;
const NO_TAGS: Tags = { kind: {}, provider: {}, model: {} };
const nextState = (s?: TagState): TagState | undefined => (s === undefined ? 'in' : s === 'in' ? 'out' : undefined);
const asParams = (g: Record<string, TagState>) => Object.entries(g).map(([v, s]) => (s === 'out' ? `!${v}` : v));

const n = (v: number | null | undefined) => v ?? 0;
const exact = (v: number) => Math.round(v).toLocaleString(); // whole numbers: 1,412,345 rather than 1.4M (some old rows hold estimates with decimals)
const pad = (x: number) => String(x).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ago = (ms: number) => {
  const s = (Date.now() - ms) / 1000;
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86_400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86_400)}d ago`;
};

// Every bucket of the range, empty ones too, so the chart shows time evenly: hours of today or the last 24 h, days
// since the start (for "all", from the first call).
function buckets(r: UsageReport, range: string): string[] {
  const now = new Date();
  if (r.hourly) {
    const start = range === 'today' ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : new Date(now.getTime() - 23 * 3600_000);
    const out: string[] = [];
    for (let t = new Date(start); t <= now; t = new Date(t.getTime() + 3600_000)) out.push(`${day(t)} ${pad(t.getHours())}:00`);
    return out;
  }
  const first = range === 'all' ? (r.series[0]?.t ?? day(now)) : day(new Date(r.from));
  const out: string[] = [];
  for (let t = new Date(`${first}T00:00`); day(t) <= day(now); t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1)) out.push(day(t));
  return out;
}

// What the app's model calls used: tokens and, where a price is known, what they cost. Counted by the server as each
// call ends (core/usage.ts), so deleted chats still count.
export default function UsagePage() {
  const [range, setRange] = useState<string>('today');
  const [show, setShow] = useState<Metric>('tokens'); // what every chart shows
  const [view, setView] = useState<View>('area'); // how the time chart is drawn
  const [split, setSplit] = useState<Split>('type'); // what its series are
  const [page, setPage] = useState(0); // of the latest calls
  const [text, setText] = useState(''); // the search box; q follows it once typing pauses
  const [q, setQ] = useState('');
  const [tags, setTags] = useState<Tags>(NO_TAGS);
  const [open, setOpen] = useState(false); // the filters
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [text]);
  const filter: UsageFilter = {
    q,
    kind: asParams(tags.kind),
    provider: asParams(tags.provider),
    model: asParams(tags.model),
  };
  const filtered = !!q || Object.values(tags).some((g) => Object.keys(g).length > 0);
  const {
    data: r,
    error,
    isFetching,
  } = useQuery({
    ...usageQuery(range, page, filter),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const { data: providers = [] } = useQuery(providersQuery);
  const ids = useMemo(() => [...new Set(r?.byModel.map((m) => m.providerId) ?? [])], [r]);
  const prices = usePriceBook(ids);
  const priceOf = (providerId: string, model: string): ModelPrice | undefined => prices.find((p) => p.providerId === providerId && p.model === model);
  // the tokens at their price, a picture's own tokens at theirs, plus a price per call (a picture that counts no tokens),
  // plus what videos cost (worked out when made)
  const costOf = (s: UsageSums & { providerId: string; model: string }) => {
    const p = priceOf(s.providerId, s.model);
    const made = n(s.usd);
    return p ? tokenCost({ input: n(s.input), cached: n(s.cached), output: n(s.output) }, p) + (n(s.picture) * (p.picture ?? 0)) / 1e6 + s.requests * (p.perCall ?? 0) + made : made || undefined;
  };
  const provider = (id: string) => providers.find((p) => p.id === id);
  const savedNames = useMemo(() => {
    const m = new Map<string, string>();
    if (!r) return m;
    for (const x of [...r.byModel, ...r.tags, ...r.cells, ...r.recent]) {
      if (x.providerName && !m.has(x.providerId)) m.set(x.providerId, x.providerName);
    }
    return m;
  }, [r]);
  const removedLabel = (id: string) => {
    const saved = savedNames.get(id);
    return saved ? `${saved} (removed)` : id ? 'Removed provider' : 'Unknown';
  };
  const toggle = (g: Group, v: string) => {
    setTags((t) => {
      const { [v]: was, ...rest } = t[g];
      const s = nextState(was);
      return { ...t, [g]: s ? { ...rest, [v]: s } : rest };
    });
    setPage(0);
  };

  if (error) return <p className="text-sm text-destructive">{error.message}</p>;
  if (!r) return <Spinner className="m-auto size-5 text-muted-foreground" />;

  const costs = r.byModel.map(costOf);
  const priced = costs.filter((c) => c !== undefined) as number[];
  const unpriced = r.byModel.filter((_, i) => costs[i] === undefined).length;
  const total = priced.reduce((a, b) => a + b, 0);
  const keys = buckets(r, range);
  // the tags to pick from with their calls, most used first; a picked one stays even when this range has none of it
  const options = (g: Group, pick: (t: UsageReport['tags'][number]) => string) => {
    const m = new Map<string, number>();
    for (const t of r.tags) m.set(pick(t), (m.get(pick(t)) ?? 0) + t.requests);
    for (const v of Object.keys(tags[g])) if (!m.has(v)) m.set(v, 0);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const picked = Object.values(tags).reduce((a, g) => a + Object.keys(g).length, 0);
  const at = new Map(r.series.map((s) => [s.t, s]));
  const label = (k: string) => (r.hourly ? k.slice(11, 13) + 'h' : `${Number(k.slice(8, 10))}/${Number(k.slice(5, 7))}`);
  // what the priced calls cost, per time bucket, provider and use (cells: per model, so each is priced at its own rate)
  const costAt = new Map<string, number>();
  const costBy = {
    provider: new Map<string, number>(),
    kind: new Map<string, number>(),
  };
  for (const c of r.cells) {
    const v = costOf(c);
    if (v === undefined) continue;
    costAt.set(c.t, (costAt.get(c.t) ?? 0) + v);
    costBy.provider.set(c.providerId, (costBy.provider.get(c.providerId) ?? 0) + v);
    costBy.kind.set(useKey(c.kind, c.mode), (costBy.kind.get(useKey(c.kind, c.mode)) ?? 0) + v);
  }
  const groups = groupModels(r.byModel, costOf);
  // each bar list's value for the metric shown; cost: none where nothing is priced
  const pick = (s: { requests: number; tokens: number; cost?: number }) => (show === 'requests' ? s.requests : show === 'cost' ? s.cost : s.tokens);
  const fmtMetric = (v: number) => (show === 'cost' ? usd(v) : compact(v));
  const byProvider = [...new Set(r.byModel.map((m) => m.providerId))].map((id) => {
    const rows = r.byModel.filter((m) => m.providerId === id);
    return {
      key: id,
      text: provider(id)?.name ?? removedLabel(id),
      icon: provider(id) && <ProviderIcon provider={provider(id)!} className="size-3.5 shrink-0" />,
      label: <ProviderName p={provider(id)} id={id} savedName={savedNames.get(id)} />,
      value: pick({
        requests: rows.reduce((a, m) => a + m.requests, 0),
        tokens: rows.reduce((a, m) => a + n(m.input) + n(m.output), 0),
        cost: costBy.provider.get(id),
      }),
    };
  });
  const byKind = r.byKind.map((k) => ({
    key: useKey(k.kind, k.mode),
    text: useLabel(k.kind, k.mode),
    label: useLabel(k.kind, k.mode),
    value: pick({
      requests: k.requests,
      tokens: n(k.input) + n(k.output),
      cost: costBy.kind.get(useKey(k.kind, k.mode)),
    }),
    // pictures from a model that counts no tokens (Flux through 9Router): their calls, not a bare 0
    note: show === 'tokens' && !n(k.input) && !n(k.output) && k.requests ? `${k.requests.toLocaleString()} call${k.requests === 1 ? '' : 's'}, no token count` : undefined,
  }));
  const byGroup = groups.map((g) => ({
    key: g.key,
    text: g.name,
    icon: <ModelIcon model={g.rows[0].model} className="size-3.5 shrink-0" />,
    label: (
      <span className="flex min-w-0 items-center gap-1.5" title={g.rows.map((m) => m.model).join('\n')}>
        <ModelIcon model={g.rows[0].model} className="size-3.5 shrink-0" />
        <span className="truncate">{g.name}</span>
      </span>
    ),
    value: pick({
      requests: g.requests,
      tokens: g.input + g.output,
      cost: g.cost,
    }),
  }));
  // the time chart split by model, provider or use: the biggest SPLIT_TOP of the range, the rest as one
  const splitSeries = () => {
    const per = new Map<string, { name: string; total: number; at: Map<string, number> }>();
    for (const c of r.cells) {
      const v = show === 'requests' ? c.requests : show === 'cost' ? (costOf(c) ?? 0) : n(c.input) + n(c.output);
      const key = split === 'model' ? modelKey(c.model) : split === 'provider' ? c.providerId : useKey(c.kind, c.mode);
      const name = split === 'model' ? modelLabel(c.model) : split === 'provider' ? (provider(c.providerId)?.name ?? (c.providerName ? `${c.providerName} (removed)` : removedLabel(c.providerId))) : useLabel(c.kind, c.mode);
      const e = per.get(key) ?? { name, total: 0, at: new Map() };
      e.total += v;
      e.at.set(c.t, (e.at.get(c.t) ?? 0) + v);
      per.set(key, e);
    }
    const ranked = [...per.values()].filter((e) => e.total > 0).sort((a, b) => b.total - a.total);
    const top = ranked.length > SPLIT_TOP + 1 ? ranked.slice(0, SPLIT_TOP) : ranked; // "1 other" would hide no more than showing it
    const rest = ranked.slice(top.length);
    const series = top.map((e) => ({
      name: e.name,
      values: keys.map((k) => e.at.get(k) ?? 0),
    }));
    const colors = top.map((_, i) => PALETTE[i % PALETTE.length]);
    if (rest.length) {
      series.push({
        name: `${rest.length} others`,
        values: keys.map((k) => rest.reduce((a, e) => a + (e.at.get(k) ?? 0), 0)),
      });
      colors.push(OTHER);
    }
    return { series, colors };
  };
  const spark = (f: (s: UsageSums) => number) =>
    keys.map((k) => {
      const s = at.get(k);
      return s ? f(s) : 0;
    });
  const cachedShare = r.totals.input ? n(r.totals.cached) / n(r.totals.input) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="flex items-center gap-2 text-xl font-semibold">Usage {isFetching && <Spinner className="size-4 text-muted-foreground" />}</h1>
          <p className="text-sm text-muted-foreground">Tokens every model call of this app used, as the providers counted them, and what they cost where a price is known.</p>
        </div>
        <div role="radiogroup" aria-label="Time range" className="inline-flex rounded-lg bg-muted p-0.5">
          {RANGES.map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={range === k}
              onClick={() => {
                setRange(k);
                setPage(0);
              }}
              className={cn('rounded-md px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground', range === k && 'bg-background text-foreground shadow-xs')}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search models, providers and chat titles" aria-label="Search usage" className="pl-8" />
          </div>
          <Button variant={open ? 'secondary' : 'outline'} onClick={() => setOpen(!open)} aria-expanded={open} className="w-40 justify-start">
            <ChevronDown className={cn('transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} /> {open ? 'Hide filters' : 'Show filters'}
            {picked > 0 && <span className="ml-auto rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">{picked}</span>}
          </Button>
        </div>
        {/* slides open: a grid row growing from 0fr to 1fr takes the panel's own height, whatever it is */}
        <div inert={!open} className={cn('grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
          <div className="overflow-hidden">
            <div className="mt-3 space-y-4 rounded-xl border bg-card p-4">
              <div className="flex items-center gap-2">
                <p className="mr-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Info className="size-3.5 shrink-0" /> Click a tag once to include only it, again to exclude it, once more to clear it.
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!filtered && !text}
                  onClick={() => {
                    setTags(NO_TAGS);
                    setText('');
                    setPage(0);
                  }}
                >
                  Reset
                </Button>
              </div>
              <TagGroup title="What for" values={options('kind', (t) => t.kind).map(([v]) => v)} state={tags.kind} onToggle={(v) => toggle('kind', v)} label={(v) => KINDS[v as UsageKind] ?? v} />
              <TagGroup title="Provider" values={options('provider', (t) => t.providerId).map(([v]) => v)} state={tags.provider} onToggle={(v) => toggle('provider', v)} label={(v) => <ProviderName p={provider(v)} id={v} savedName={savedNames.get(v)} />} />
              <ModelTags options={options('model', (t) => t.model)} state={tags.model} onToggle={(v) => toggle('model', v)} />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Requests" value={r.totals.requests} color={REQUESTS} spark={spark((s) => s.requests)} />
        <Stat label="Input tokens" value={n(r.totals.input)} tone="text-orange-600 dark:text-orange-400" color={INPUT} spark={spark((s) => n(s.input))} />
        <Stat label="Cached input" value={n(r.totals.cached)} tone="text-sky-600 dark:text-sky-400" color={CACHED} spark={spark((s) => n(s.cached))}>
          <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" role="meter" aria-label="Share of input from cache" aria-valuenow={Math.round(cachedShare * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.min(100, cachedShare * 100)}%` }} />
            </div>
            <span className="whitespace-nowrap tabular-nums">{Math.round(cachedShare * 100)}% of input</span>
          </div>
        </Stat>
        <Stat label="Output tokens" value={n(r.totals.output)} tone="text-emerald-600 dark:text-emerald-400" color={OUTPUT} spark={spark((s) => n(s.output))} />
        <Stat
          label="Est. cost"
          value={priced.length ? total : undefined}
          money
          tone="text-amber-600 dark:text-amber-400"
          color={COST}
          spark={keys.map((k) => costAt.get(k) ?? 0)}
          note={unpriced ? `${unpriced} model${unpriced === 1 ? '' : 's'} without a price: Models → Price` : 'Estimated, not the provider’s bill'}
        />
      </div>

      <section className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-medium">{r.hourly ? 'By hour' : 'By day'}</h2>
          <Segmented label="Split by" value={split} onChange={setSplit} options={SPLITS.map(([k, l]): [Split, string] => [k, k === 'type' && show !== 'tokens' ? 'Total' : l])} />
          <Segmented label="Drawn as" value={view} onChange={setView} options={VIEWS} />
          <Segmented label="Charts show" value={show} onChange={setShow} options={METRICS} />
        </div>
        {!r.totals.requests ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{filtered ? 'No model call in this range matches the search and filters.' : 'No model call in this range.'}</p>
        ) : show === 'cost' && !priced.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No model used here has a price yet: set one in Models, in the Price column or on a model’s card.</p>
        ) : (
          <>
            <Chart
              type="chart"
              kind={view}
              stacked={view === 'bar'}
              labels={keys.map(label)}
              format={show === 'cost' ? (v: number) => `$${fmt(v)}` : undefined}
              {...(split !== 'type'
                ? splitSeries()
                : show === 'tokens'
                  ? {
                      colors: [INPUT, CACHED, OUTPUT],
                      series: [
                        {
                          name: 'Input (new)',
                          values: spark((s) => Math.max(0, n(s.input) - n(s.cached))),
                        },
                        {
                          name: 'Cached input',
                          values: spark((s) => n(s.cached)),
                        },
                        { name: 'Output', values: spark((s) => n(s.output)) },
                      ],
                    }
                  : show === 'requests'
                    ? {
                        colors: [REQUESTS],
                        series: [
                          {
                            name: 'Requests',
                            values: spark((s) => s.requests),
                          },
                        ],
                      }
                    : {
                        colors: [COST],
                        series: [
                          {
                            name: 'Cost',
                            values: keys.map((k) => costAt.get(k) ?? 0),
                          },
                        ],
                      })}
            />
            {show === 'cost' && unpriced > 0 && <p className="text-xs text-muted-foreground">Leaves out {unpriced} model{unpriced === 1 ? '' : 's'} without a price.</p>}
          </>
        )}
      </section>

      {r.totals.requests > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <BarList title="By provider" rows={byProvider} format={fmtMetric} color={BAR[show]} />
          <BarList title="By use" rows={byKind} format={fmtMetric} color={BAR[show]} />
          <BarList title="Top models" rows={byGroup} format={fmtMetric} color={BAR[show]} max={8} />
        </div>
      )}

      <ModelTable groups={groups} provider={provider} savedNames={savedNames} />

      <Table
        title="Latest calls"
        head={['When', 'What for', 'Model', 'In', 'Out', 'Chat']}
        footer={
          r.totals.requests > r.pageSize && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {(r.page * r.pageSize + 1).toLocaleString()}–{Math.min((r.page + 1) * r.pageSize, r.totals.requests).toLocaleString()} of {r.totals.requests.toLocaleString()}
              </span>
              <Pager page={page} pages={Math.ceil(r.totals.requests / r.pageSize)} onPage={setPage} label="Pages of the latest calls" prevLabel="Newer calls" nextLabel="Older calls" />
            </div>
          )
        }
      >
        {r.recent.map((c) => {
          const href = c.conversationId && c.chat ? (c.notebookId ? `/notebooks/${c.notebookId}/chat/${c.conversationId}` : c.projectId ? `/trevs/${c.projectId}/chat/${c.conversationId}` : `/chat/${c.conversationId}`) : null;
          return (
            <tr key={c.id} className="border-t">
              <td className="py-1.5 whitespace-nowrap text-muted-foreground" title={new Date(c.at).toLocaleString()}>
                {ago(c.at)}
              </td>
              <td className="py-1.5 pl-4 whitespace-nowrap">{useLabel(c.kind, c.mode)}</td>
              <td className="max-w-56 py-1.5 pl-4 font-mono text-xs" title={c.model}>
                <span className="flex items-center gap-1.5">
                  <ModelIcon model={c.model} className="size-3.5" />
                  <span className="truncate">{c.model}</span>
                </span>
              </td>
              <Num className="text-orange-600 dark:text-orange-400">{exact(c.input)}</Num>
              <Num className="text-emerald-600 dark:text-emerald-400">{exact(c.output)}</Num>
              <td className="max-w-56 truncate py-1.5 pl-4" title={c.chat ?? undefined}>
                {href ? (
                  <Link to={href} className="hover:underline">
                    {c.chat}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{c.conversationId ? 'deleted chat' : '—'}</span>
                )}
              </td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}

const GroupTitle = ({ title }: { title: string }) => (
  <div className="flex items-center gap-3">
    <h3 className="text-sm font-medium">{title}</h3>
    <div className="h-px flex-1 bg-border" />
  </div>
);

function Tag({ s, onClick, children }: { s?: TagState; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={s === 'in' ? 'Included: click to exclude' : s === 'out' ? 'Excluded: click to clear' : 'Click to include only this'}
      className={cn(
        'flex items-center gap-1 rounded-md border bg-muted px-2 py-1 text-xs transition-colors',
        !s && 'border-transparent text-foreground/80 hover:border-border hover:text-foreground',
        s === 'in' && 'border-dashed border-primary text-primary',
        s === 'out' && 'border-dashed border-destructive text-destructive line-through',
      )}
    >
      {s === 'in' && <Plus className="size-3" />}
      {s === 'out' && <Minus className="size-3" />}
      {children}
      <span className="sr-only">{s === 'in' ? ', included' : s === 'out' ? ', excluded' : ''}</span>
    </button>
  );
}

function TagGroup({ title, values, state, label, onToggle }: { title: string; values: string[]; state: Record<string, TagState>; label: (v: string) => React.ReactNode; onToggle: (v: string) => void }) {
  if (!values.length) return null;
  return (
    <div className="space-y-2">
      <GroupTitle title={title} />
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => (
          <Tag key={v} s={state[v]} onClick={() => onToggle(v)}>
            {label(v)}
          </Tag>
        ))}
      </div>
    </div>
  );
}

// Models are too many for tags: a menu like the model picker, each click cycling include → exclude → clear (the menu stays
// open); the picked ones also show as tags beside it.
function ModelTags({ options, state, onToggle }: { options: [string, number][]; state: Record<string, TagState>; onToggle: (v: string) => void }) {
  if (!options.length) return null;
  const picked = options.filter(([v]) => state[v]);
  return (
    <div className="space-y-2">
      <GroupTitle title="Model" />
      <div className="flex flex-wrap items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="w-56 justify-between font-normal">
              {picked.length ? `${picked.length} of ${options.length} models picked` : `Any of ${options.length} models`}
              <ChevronDown className="opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))]">
            {options.map(([v, count]) => {
              const s = state[v];
              return (
                <DropdownMenuItem
                  key={v}
                  onSelect={(e) => {
                    e.preventDefault(); // stay open to pick more
                    onToggle(v);
                  }}
                  className="py-1 text-[0.8125rem]"
                >
                  <span className="flex w-3.5 justify-center">
                    {s === 'in' && <Plus className="size-3.5 text-primary" />}
                    {s === 'out' && <Minus className="size-3.5 text-destructive" />}
                  </span>
                  <ModelIcon model={v} className="size-3.5" />
                  <span className={cn(s === 'out' && 'text-destructive line-through')}>{v}</span>
                  <span className="sr-only">{s === 'in' ? ', included' : s === 'out' ? ', excluded' : ''}</span>
                  <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums" title="Calls in this range">
                    {count.toLocaleString()}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        {picked.map(([v]) => (
          <Tag key={v} s={state[v]} onClick={() => onToggle(v)}>
            <ModelIcon model={v} className="size-3" />
            {v}
          </Tag>
        ))}
      </div>
    </div>
  );
}

// A total, a few characters however big it grows (in full under it and on hover), and its trend over the range.
function Stat({ label, value, money, tone, color, note, spark, children }: { label: string; value?: number; money?: boolean; tone?: string; color: string; note?: string; spark: number[]; children?: React.ReactNode }) {
  const short = value === undefined ? '—' : money ? `~${usd(value)}` : compact(value);
  const full = value === undefined ? undefined : money ? `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : exact(value);
  return (
    <div className="flex min-w-0 flex-col rounded-xl border bg-card px-4 pt-3 pb-2">
      <p className="truncate text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className={cn('mt-1 truncate text-2xl font-semibold tabular-nums', tone)} title={full}>
        {short}
      </p>
      {value !== undefined && Math.abs(value) >= 1e4 && <p className="truncate text-xs text-muted-foreground tabular-nums">{full}</p>}
      {children}
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
      <Spark values={spark} color={color} />
    </div>
  );
}

// The trend under a total, as wide as its card; nothing drawn for a single point.
function Spark({ values, color }: { values: number[]; color: string }) {
  const top = Math.max(0, ...values);
  if (values.length < 2) return <div className="mt-auto h-9" />;
  const line = curve(values.map((v, i) => [(i / (values.length - 1)) * 100, 27 - (top ? (v / top) * 24 : 0)]));
  return (
    <div className="mt-auto pt-2">
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="block h-7 w-full" aria-hidden>
        <path d={`${line}L100,28L0,28Z`} fill={color} fillOpacity={0.15} />
        <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

// A bar per row, biggest first, its name above it and the value at the end; past `max` rows the rest add up to one.
// Or, picked in its corner, a donut of the same rows (at most DONUT slices, as more would not tell apart).
function BarList({
  title,
  rows,
  format,
  color,
  max,
}: {
  title: string;
  rows: {
    key: string;
    text: string; // the label as words, for a donut's legend
    icon?: React.ReactNode; // and its icon there
    label: React.ReactNode;
    value?: number;
    note?: string;
  }[];
  format: (v: number) => string;
  color: string;
  max?: number;
}) {
  const [as, setAs] = useState<'bars' | 'donut'>('bars');
  const cap = as === 'donut' ? Math.min(max ?? DONUT, DONUT) : max;
  const sorted = [...rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const other = cap && sorted.length > cap;
  const shown: typeof rows = other
    ? [
        ...sorted.slice(0, cap - 1),
        {
          key: '\0other',
          text: `${sorted.length - cap + 1} others`,
          label: <span className="text-muted-foreground">{sorted.length - cap + 1} others</span>,
          value: sorted.slice(cap - 1).reduce<number | undefined>((a, r) => (r.value === undefined ? a : (a ?? 0) + r.value), undefined),
        },
      ]
    : sorted;
  const top = Math.max(0, ...shown.map((r) => r.value ?? 0)) || 1;
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-sm font-medium">{title}</h2>
        <Segmented
          label={`${title}, drawn as`}
          value={as}
          onChange={setAs}
          options={[
            ['bars', <ChartNoAxesColumn className="size-3.5 rotate-90" />, 'Bars'],
            ['donut', <ChartPie className="size-3.5" />, 'Donut'],
          ]}
        />
      </div>
      {as === 'donut' ? (
        <Chart type="chart" kind="pie" labels={shown.map((r) => r.text)} icons={shown.map((r) => r.icon)} series={[{ name: title, values: shown.map((r) => r.value ?? 0) }]} format={format} colors={shown.map((r, i) => (r.key === '\0other' ? OTHER : PALETTE[i % PALETTE.length]))} />
      ) : (
        <ul className="space-y-2.5 text-sm">
          {shown.map((r) => (
            <li key={r.key} className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {r.label}
                  {r.note && <span className="ml-1.5 text-xs text-muted-foreground">· {r.note}</span>}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{r.value === undefined ? '—' : format(r.value)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                  style={{
                    width: `${((r.value ?? 0) / top) * 100}%`,
                    background: color,
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// A row of choices, one picked (a radio group); an option is a word, or an icon named by its tooltip.
function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, React.ReactNode, string?])[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-muted p-0.5">
      {options.map(([k, l, name]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          aria-label={name}
          title={name}
          onClick={() => onChange(k)}
          className={cn('flex h-6 items-center rounded-md px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground', value === k && 'bg-background text-foreground shadow-xs')}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

const MODELS_SHOWN = 10; // rows of the model table at first
type SortKey = 'name' | 'providers' | 'requests' | 'input' | 'cached' | 'output' | 'cost' | 'last';
const COLS: [SortKey, string][] = [
  ['name', 'Model'],
  ['providers', 'Providers'],
  ['requests', 'Requests'],
  ['input', 'Input'],
  ['cached', 'Cached'],
  ['output', 'Output'],
  ['cost', 'Cost'],
  ['last', 'Last used'],
];
const CostCell = ({ cost }: { cost?: number }) => (cost === undefined ? <span title="No price for this model: set one in Models → Price">—</span> : <>{fmtUsd(cost)}</>);

// A row per model whichever provider served it, its providers inside; sorted by a column, else most tokens first.
function ModelTable({ groups, provider, savedNames }: { groups: ModelGroup[]; provider: (id: string) => Provider | undefined; savedNames: Map<string, string> }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean } | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(MODELS_SHOWN); // rows shown in the order picked; See more adds as many again
  if (!groups.length) return null;
  const val = (g: ModelGroup, k?: SortKey) => (k === 'name' ? g.name.toLowerCase() : k === 'providers' ? g.rows.length : k === 'cost' ? (g.cost ?? -1) : k ? g[k] : g.input + g.output);
  const sorted = [...groups].sort((a, b) => {
    const [x, y] = [val(a, sort?.key), val(b, sort?.key)];
    const c = x < y ? -1 : x > y ? 1 : 0;
    return sort && !sort.desc ? c : -c;
  });
  const flip = (key: string) =>
    setOpen((s) => {
      const t = new Set(s);
      if (!t.delete(key)) t.add(key);
      return t;
    });
  return (
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="text-sm font-medium">By model</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              {COLS.map(([k, l], i) => {
                const on = sort?.key === k;
                return (
                  <th key={k} aria-sort={on ? (sort.desc ? 'descending' : 'ascending') : undefined} className={cn('pb-1.5 font-medium whitespace-nowrap', i > 0 && 'pl-4', i > 1 && 'text-right')}>
                    <button type="button" onClick={() => setSort(on ? { key: k, desc: !sort.desc } : { key: k, desc: k !== 'name' })} className={cn('inline-flex items-center gap-1 transition-colors hover:text-foreground', on && 'text-foreground')}>
                      {l}
                      {on ? sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, limit).map((g) => {
              const many = g.rows.length > 1;
              const shown = open.has(g.key);
              return (
                <Fragment key={g.key}>
                  <tr className="border-t">
                    <td className="max-w-72 py-1.5">
                      <span className="flex items-center gap-1.5">
                        {many ? (
                          <button type="button" onClick={() => flip(g.key)} aria-expanded={shown} aria-label={`${shown ? 'Hide' : 'Show'} the providers of ${g.name}`} className="-m-0.5 shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                            <ChevronRight className={cn('size-3.5 transition-transform duration-200 motion-reduce:transition-none', shown && 'rotate-90')} />
                          </button>
                        ) : (
                          <span className="w-3.5 shrink-0" />
                        )}
                        <ModelIcon model={g.rows[0].model} className="size-3.5 shrink-0" />
                        <span className="truncate font-medium" title={g.rows.map((m) => m.model).join('\n')}>
                          {g.name}
                        </span>
                      </span>
                    </td>
                    <td className="py-1.5 pl-4">
                      {many ? (
                        <button type="button" tabIndex={-1} onClick={() => flip(g.key)} className="flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground hover:text-foreground">
                          {[...new Set(g.rows.map((m) => m.providerId))].slice(0, 3).map((id) => {
                            const p = provider(id);
                            return p && <ProviderIcon key={id} provider={p} className="size-4" />;
                          })}
                          {g.rows.length} providers
                        </button>
                      ) : (
                        <ProviderName p={provider(g.rows[0].providerId)} id={g.rows[0].providerId} savedName={savedNames.get(g.rows[0].providerId)} />
                      )}
                    </td>
                    <Num>{g.requests.toLocaleString()}</Num>
                    <Num>{exact(g.input)}</Num>
                    <Num>{g.cached ? exact(g.cached) : '—'}</Num>
                    <Num>{exact(g.output)}</Num>
                    <Num>
                      <CostCell cost={g.cost} />
                    </Num>
                    <Num>{ago(g.last)}</Num>
                  </tr>
                  {many &&
                    shown &&
                    g.rows.map((m) => (
                      <tr key={`${m.providerId}:${m.model}`} className="bg-muted/40 text-muted-foreground">
                        <td className="max-w-72 py-1 pl-9 font-mono text-xs">
                          <span className="block truncate" title={m.model}>
                            {m.model}
                          </span>
                        </td>
                        <td className="py-1 pl-4">
                          <ProviderName p={provider(m.providerId)} id={m.providerId} savedName={savedNames.get(m.providerId)} />
                        </td>
                        <Num>{m.requests.toLocaleString()}</Num>
                        <Num>{exact(n(m.input))}</Num>
                        <Num>{m.cached ? exact(m.cached) : '—'}</Num>
                        <Num>{exact(n(m.output))}</Num>
                        <Num>
                          <CostCell cost={m.cost} />
                        </Num>
                        <Num>{ago(m.last)}</Num>
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {sorted.length > limit && (
        <div className="flex justify-center border-t pt-2">
          <Button variant="ghost" size="sm" onClick={() => setLimit(limit + MODELS_SHOWN)}>
            <ChevronDown /> See more ({Math.min(MODELS_SHOWN, sorted.length - limit)} of {sorted.length - limit} left)
          </Button>
        </div>
      )}
    </section>
  );
}

function Table({ title, head, children, footer }: { title: string; head: string[]; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="text-sm font-medium">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              {head.map((h, i) => (
                <th key={i} className={cn('pb-1.5 font-medium whitespace-nowrap', i > 0 && 'pl-4', i > 0 && h && !['Provider', 'What for', 'Model', 'Chat'].includes(h) && 'text-right')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {footer}
    </section>
  );
}

const Num = ({ children, className }: { children: React.ReactNode; className?: string }) => <td className={cn('py-1.5 pl-4 text-right whitespace-nowrap tabular-nums', className)}>{children}</td>;

function ProviderName({ p, id, savedName }: { p?: Provider; id: string; savedName?: string }) {
  return p ? (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <ProviderIcon provider={p} className="size-4" /> {p.name}
    </span>
  ) : (
    <span className="text-muted-foreground" title={id}>
      {savedName ? `${savedName} (removed)` : id ? 'removed provider' : 'unknown'}
    </span>
  );
}
