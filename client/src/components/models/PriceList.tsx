import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Save, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { modelPricesQuery, queryClient } from '@/api/queries.ts';
import type { ModelInfo, ModelPrice } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import ModelIcon from '@/components/models/ModelIcon.tsx';

const PAGE = 20;
const KEYS = ['input', 'cached', 'output'] as const;
const LABEL = { input: 'Input', cached: 'Cached', output: 'Output' };
type Draft = Record<(typeof KEYS)[number], string>;
const asText = (p?: ModelPrice): Draft => ({ input: p?.input.toString() ?? '', cached: p?.cached?.toString() ?? '', output: p?.output.toString() ?? '' });
const same = (a: Draft, b: Draft) => KEYS.every((k) => a[k].trim() === b[k].trim());
const bad = (v: string) => v.trim() !== '' && !(Number(v) >= 0 && Number(v) <= 10_000);
// Input and output both empty forget the price; one of them empty counts as 0, as in a model's own settings.
const toPrice = (d: Draft) => {
  const [input, cached, output] = KEYS.map((k) => (d[k].trim() === '' ? null : Number(d[k])));
  return input === null && output === null ? null : { input: input ?? 0, cached, output: output ?? 0 };
};

/** The prices of many models at once: the ones the page's filter shows, PAGE a page, typed in place and saved together. */
export default function PriceList({ providerId, models, filterKey }: { providerId: string; models: ModelInfo[]; filterKey: string }) {
  const { data: prices = [] } = useQuery(modelPricesQuery);
  const saved = new Map(prices.filter((p) => p.providerId === providerId).map((p) => [p.model, asText(p)]));
  // typed but not saved yet, across pages and filters; another provider starts clean
  const [drafts, setDrafts] = useState<{ providerId: string; rows: Record<string, Draft> }>({ providerId, rows: {} });
  const typed = drafts.providerId === providerId ? drafts.rows : {};
  const changed = Object.entries(typed).filter(([id, d]) => !same(d, saved.get(id) ?? asText()));
  const invalid = changed.some(([, d]) => KEYS.some((k) => bad(d[k])));
  const [saving, setSaving] = useState(false);
  const [pg, setPg] = useState({ key: '', n: 0 });
  const pages = Math.max(1, Math.ceil(models.length / PAGE));
  const page = pg.key === filterKey ? Math.min(pg.n, pages - 1) : 0;

  const save = async () => {
    setSaving(true);
    try {
      queryClient.setQueryData(modelPricesQuery.queryKey, await api<ModelPrice[]>('/model-prices', 'PUT', { providerId, prices: changed.map(([model, d]) => ({ model, price: toPrice(d) })) }));
      setDrafts({ providerId, rows: {} });
      toast.success(`Saved the prices of ${changed.length} model${changed.length === 1 ? '' : 's'}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-lg border bg-card" aria-label="Prices">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-medium">Prices (USD per 1M tokens)</h2>
          <p className="text-xs text-muted-foreground">
            For the cost under each reply, and for Auto, which takes the cheaper model when it can. Lists the models the filter above shows; dimmed numbers are the provider&apos;s own. Input and output empty: no price.
          </p>
        </div>
        {changed.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setDrafts({ providerId, rows: {} })}>
            <Undo2 /> Discard
          </Button>
        )}
        <Button size="sm" disabled={!changed.length || invalid || saving} onClick={() => void save()} title={invalid ? 'A price must be a number from 0 to 10000' : undefined}>
          {saving ? <Spinner kind="busy" /> : <Save />} Save{changed.length ? ` (${changed.length})` : ''}
        </Button>
      </div>
      <ul className="divide-y">
        {models.slice(page * PAGE, (page + 1) * PAGE).map((m) => {
          const was = saved.get(m.id) ?? asText();
          const d = typed[m.id] ?? was;
          return (
            <li key={m.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2', !same(d, was) && 'bg-primary/5')}>
              <span className="flex min-w-0 flex-1 basis-56 items-center gap-2">
                <ModelIcon model={m.id} icon={m.icon} className="size-4 shrink-0" />
                <span className="truncate font-mono text-xs" title={m.id}>
                  {m.id}
                </span>
              </span>
              {KEYS.map((k) => (
                <label key={k} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {LABEL[k]}
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    aria-label={`${LABEL[k]} price of ${m.id}`}
                    aria-invalid={bad(d[k]) || undefined}
                    className="h-7 w-20 text-xs"
                    placeholder={m.price?.[k]?.toString() ?? (k === 'cached' ? 'as input' : '')}
                    value={d[k]}
                    onChange={(e) => setDrafts({ providerId, rows: { ...typed, [m.id]: { ...d, [k]: e.target.value } } })}
                  />
                </label>
              ))}
            </li>
          );
        })}
        {!models.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No models match the filter</li>}
      </ul>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {page * PAGE + 1}–{Math.min((page + 1) * PAGE, models.length)} of {models.length}
          </span>
          <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => setPg({ key: filterKey, n: page - 1 })} aria-label="Previous prices" title="Previous prices">
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" disabled={page >= pages - 1} onClick={() => setPg({ key: filterKey, n: page + 1 })} aria-label="Next prices" title="Next prices">
            <ChevronRight />
          </Button>
        </div>
      )}
    </section>
  );
}
