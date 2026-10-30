import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { providersQuery, usageQuery } from '@/api/queries.ts';
import { usePriceBook } from '@/state/models.ts';
import type { ModelPrice, Provider, UsageKind, UsageReport, UsageSums } from '@/types.ts';
import { cn } from '@/lib/utils';
import { fmtUsd, tokenCost } from '@/lib/cost.ts';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import Chart from '@/components/ui-intelligent/Chart.tsx';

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
};

const n = (v: number | null | undefined) => v ?? 0;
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
  const [show, setShow] = useState<'tokens' | 'requests'>('tokens');
  const [page, setPage] = useState(0); // of the latest calls
  const { data: r, error, isFetching } = useQuery({ ...usageQuery(range, page), placeholderData: keepPreviousData, refetchInterval: 30_000 });
  const { data: providers = [] } = useQuery(providersQuery);
  const ids = useMemo(() => [...new Set(r?.byModel.map((m) => m.providerId) ?? [])], [r]);
  const prices = usePriceBook(ids);
  const priceOf = (providerId: string, model: string): ModelPrice | undefined => prices.find((p) => p.providerId === providerId && p.model === model);
  const costOf = (s: UsageSums & { providerId: string; model: string }) => {
    const p = priceOf(s.providerId, s.model);
    return p ? tokenCost({ input: n(s.input), cached: n(s.cached), output: n(s.output) }, p) : undefined;
  };
  const provider = (id: string) => providers.find((p) => p.id === id);

  if (error) return <p className="text-sm text-destructive">{error.message}</p>;
  if (!r) return <Loader2 className="m-auto size-5 animate-spin text-muted-foreground" />;

  const costs = r.byModel.map(costOf);
  const priced = costs.filter((c) => c !== undefined) as number[];
  const unpriced = r.byModel.filter((_, i) => costs[i] === undefined && n(r.byModel[i].input) + n(r.byModel[i].output) > 0).length;
  const total = priced.reduce((a, b) => a + b, 0);
  const keys = buckets(r, range);
  const at = new Map(r.series.map((s) => [s.t, s]));
  const label = (k: string) => (r.hourly ? k.slice(11, 13) + 'h' : `${Number(k.slice(8, 10))}/${Number(k.slice(5, 7))}`);
  // per provider, from the per-model rows
  const byProvider = [...new Set(r.byModel.map((m) => m.providerId))].map((id) => {
    const rows = r.byModel.filter((m) => m.providerId === id);
    const c = rows.map(costOf);
    return {
      id,
      requests: rows.reduce((a, m) => a + m.requests, 0),
      tokens: rows.reduce((a, m) => a + n(m.input) + n(m.output), 0),
      cost: c.some((x) => x !== undefined) ? c.reduce<number>((a, x) => a + (x ?? 0), 0) : undefined,
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="flex items-center gap-2 text-xl font-semibold">Usage {isFetching && <Loader2 className="size-4 animate-spin text-muted-foreground" />}</h1>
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

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card label="Requests" value={r.totals.requests.toLocaleString()} />
        <Card label="Input tokens" value={fmtTokens(n(r.totals.input))} tone="text-orange-600 dark:text-orange-400" />
        <Card label="Cached input" value={fmtTokens(n(r.totals.cached))} tone="text-sky-600 dark:text-sky-400" note={r.totals.input ? `${Math.round((100 * n(r.totals.cached)) / n(r.totals.input))}% of input` : undefined} />
        <Card label="Output tokens" value={fmtTokens(n(r.totals.output))} tone="text-emerald-600 dark:text-emerald-400" />
        <Card
          label="Est. cost"
          value={priced.length ? `~${fmtUsd(total)}` : '—'}
          tone="text-amber-600 dark:text-amber-400"
          note={unpriced ? `${unpriced} model${unpriced === 1 ? '' : 's'} without a price: Models → Settings` : 'Estimated, not the provider’s bill'}
        />
      </div>

      <section className="space-y-3 rounded-xl border p-4">
        <div className="flex items-center gap-2">
          <h2 className="mr-auto text-sm font-medium">{r.hourly ? 'By hour' : 'By day'}</h2>
          <div role="radiogroup" aria-label="Chart shows" className="inline-flex rounded-lg bg-muted p-0.5">
            {(['tokens', 'requests'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={show === k} onClick={() => setShow(k)} className={cn('rounded-md px-3 py-0.5 text-xs capitalize text-muted-foreground', show === k && 'bg-background text-foreground shadow-xs')}>
                {k}
              </button>
            ))}
          </div>
        </div>
        {r.totals.requests ? (
          <Chart
            type="chart"
            kind="bar"
            labels={keys.map(label)}
            series={
              show === 'tokens'
                ? [
                    { name: 'Input', values: keys.map((k) => n(at.get(k)?.input)) },
                    { name: 'Output', values: keys.map((k) => n(at.get(k)?.output)) },
                  ]
                : [{ name: 'Requests', values: keys.map((k) => at.get(k)?.requests ?? 0) }]
            }
          />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">No model call in this range.</p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Table title="By provider" head={['Provider', 'Requests', 'Tokens', 'Cost']}>
          {byProvider.map((p) => (
            <tr key={p.id} className="border-t">
              <td className="py-1.5">
                <ProviderName p={provider(p.id)} id={p.id} />
              </td>
              <Num>{p.requests.toLocaleString()}</Num>
              <Num>{fmtTokens(p.tokens)}</Num>
              <Num>{p.cost === undefined ? '—' : fmtUsd(p.cost)}</Num>
            </tr>
          ))}
        </Table>
        <Table title="By use" head={['What for', 'Requests', 'Tokens', '']}>
          {r.byKind.map((k) => (
            <tr key={k.kind} className="border-t">
              <td className="py-1.5">{KINDS[k.kind] ?? k.kind}</td>
              <Num>{k.requests.toLocaleString()}</Num>
              <Num>{fmtTokens(n(k.input) + n(k.output))}</Num>
              <td />
            </tr>
          ))}
        </Table>
      </div>

      <Table title="By model" head={['Model', 'Provider', 'Requests', 'Input', 'Cached', 'Output', 'Cost', 'Last used']}>
        {r.byModel.map((m, i) => (
          <tr key={`${m.providerId}:${m.model}`} className="border-t">
            <td className="max-w-64 truncate py-1.5 font-mono text-xs" title={m.model}>
              {m.model}
            </td>
            <td className="py-1.5 pl-4">
              <ProviderName p={provider(m.providerId)} id={m.providerId} />
            </td>
            <Num>{m.requests.toLocaleString()}</Num>
            <Num>{fmtTokens(n(m.input))}</Num>
            <Num>{m.cached ? fmtTokens(m.cached) : '—'}</Num>
            <Num>{fmtTokens(n(m.output))}</Num>
            <Num>{costs[i] === undefined ? <span title="No price for this model: Models → its Settings → Price">—</span> : fmtUsd(costs[i]!)}</Num>
            <Num>{ago(m.last)}</Num>
          </tr>
        ))}
      </Table>

      <Table
        title="Latest calls"
        head={['When', 'What for', 'Model', 'In', 'Out', 'Chat']}
        footer={
          r.totals.requests > r.pageSize && (
            <div className="flex items-center justify-end gap-2 pt-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {(r.page * r.pageSize + 1).toLocaleString()}–{Math.min((r.page + 1) * r.pageSize, r.totals.requests).toLocaleString()} of {r.totals.requests.toLocaleString()}
              </span>
              <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Newer calls" title="Newer calls">
                <ChevronLeft />
              </Button>
              <Button variant="outline" size="icon-sm" disabled={(page + 1) * r.pageSize >= r.totals.requests} onClick={() => setPage(page + 1)} aria-label="Older calls" title="Older calls">
                <ChevronRight />
              </Button>
            </div>
          )
        }
      >
        {r.recent.map((c) => {
          const href = c.conversationId && c.chat ? (c.notebookId ? `/notebooks/${c.notebookId}/chat/${c.conversationId}` : c.projectId ? `/projects/${c.projectId}/chat/${c.conversationId}` : `/chat/${c.conversationId}`) : null;
          return (
            <tr key={c.id} className="border-t">
              <td className="py-1.5 whitespace-nowrap text-muted-foreground" title={new Date(c.at).toLocaleString()}>
                {ago(c.at)}
              </td>
              <td className="py-1.5 pl-4 whitespace-nowrap">{KINDS[c.kind] ?? c.kind}</td>
              <td className="max-w-56 truncate py-1.5 pl-4 font-mono text-xs" title={c.model}>
                {c.model}
              </td>
              <Num className="text-orange-600 dark:text-orange-400">{fmtTokens(c.input)}</Num>
              <Num className="text-emerald-600 dark:text-emerald-400">{fmtTokens(c.output)}</Num>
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

function Card({ label, value, tone, note }: { label: string; value: string; tone?: string; note?: string }) {
  return (
    <div className="rounded-xl border px-4 py-3">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className={cn('mt-1 text-2xl font-semibold tabular-nums', tone)}>{value}</p>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function Table({ title, head, children, footer }: { title: string; head: string[]; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-xl border p-4">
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

function ProviderName({ p, id }: { p?: Provider; id: string }) {
  return p ? (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <ProviderIcon provider={p} className="size-4" /> {p.name}
    </span>
  ) : (
    <span className="text-muted-foreground" title={id}>
      {id ? 'removed provider' : 'unknown'}
    </span>
  );
}
