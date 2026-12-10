import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Popover } from 'radix-ui';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { modelPricesQuery, providersQuery, queryClient } from '@/api/queries.ts';
import type { ModelInfo, ModelPrice } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type ModelInfoPrice = NonNullable<ModelInfo['price']>;
type Key = 'input' | 'cached' | 'output' | 'picture' | 'perCall';
const TOKEN_KEYS = ['input', 'cached', 'output'] as const;
const LABEL: Record<Key, string> = { input: 'Input', cached: 'Cached', output: 'Output', picture: 'Picture tokens', perCall: 'Each' };
const usd = (v: number) => `$${+v.toPrecision(4)}`;
const bad = (v: string) => v.trim() !== '' && !(Number(v) >= 0 && Number(v) <= 10_000);
const num = (v: string) => (v.trim() === '' ? null : Number(v));
const RATES = ['*', '360p', '480p', '720p', '1080p', '4k'] as const; // a video's USD per second, for any or one resolution (server chat/videos.ts)
// Google's own rates of Gemini Omni (server chat/videos.ts OMNI_PER_SECOND): what a Google key's Omni clip costs with no price typed
const OMNI = { '360p': 0.023172, '720p': 0.069504, '1080p': 0.104256, '4k': 0.208512 };

// What a price reads as in a cell: "$0.15 / $0.6" (input / output per 1M tokens), "$0.003 / picture", or both.
export function priceText(p: Partial<Pick<ModelPrice, 'input' | 'output' | 'perCall' | 'picture' | 'perSecond'>> | undefined, per?: string) {
  if (!p) return '';
  if (per === 'second') {
    const v = Object.values(p.perSecond ?? {});
    return v.length ? `${usd(Math.min(...v))}${v.length > 1 ? `–${usd(Math.max(...v))}` : ''} / s` : '';
  }
  const tokens = p.input !== undefined && p.output !== undefined && (p.input || p.output || !(p.perCall || p.picture)) ? `${usd(p.input)} / ${usd(p.output)}` : '';
  const pictureTokens = per && p.picture ? `${usd(p.picture)} / 1M ${per} tokens` : '';
  const each = per && p.perCall != null ? `${usd(p.perCall)} / ${per}` : '';
  return [tokens, pictureTokens, each].filter(Boolean).join(' + ');
}

/** A model's price, typed in a popover from the cell that shows it: USD per 1M tokens, and per `per` (one picture) when given.
 *  `listed` is the provider's own price (OpenRouter), shown dimmed until one is typed. */
export default function PriceEditor({ providerId, model, listed, per, align = 'end', className }: { providerId: string; model: string; listed?: ModelInfoPrice; per?: string; align?: 'start' | 'end'; className?: string }) {
  const { data: prices = [] } = useQuery(modelPricesQuery);
  const saved = prices.find((p) => p.providerId === providerId && p.model === model);
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Record<Key, string>>({ input: '', cached: '', output: '', picture: '', perCall: '' });
  const [sec, setSec] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const video = per === 'second';
  const keys: Key[] = per ? [...TOKEN_KEYS, 'picture', 'perCall'] : [...TOKEN_KEYS];
  const invalid = video ? RATES.some((r) => bad(sec[r] ?? '')) : keys.some((k) => bad(d[k]));
  const shown = priceText(saved, per);
  const { data: providers = [] } = useQuery(providersQuery);
  const google = video && /omni/i.test(model) && providers.find((p) => p.id === providerId)?.kind === 'gemini' ? `Google's rates · ${priceText({ perSecond: OMNI }, per)}` : '';

  const start = (o: boolean) => {
    if (o) setSec(Object.fromEntries(Object.entries(saved?.perSecond ?? {}).map(([r, v]) => [r, String(v)])));
    if (o) setD({ input: saved?.input.toString() ?? '', cached: saved?.cached?.toString() ?? '', output: saved?.output.toString() ?? '', picture: saved?.picture?.toString() ?? '', perCall: saved?.perCall?.toString() ?? '' });
    setOpen(o);
  };
  // all empty forgets the price; an empty input or output counts as 0, as in a model's Settings
  const save = async () => {
    const [input, cached, output, picture, perCall] = (['input', 'cached', 'output', 'picture', 'perCall'] as const).map((k) => num(d[k]));
    const perSecond = Object.fromEntries(RATES.flatMap((r) => (num(sec[r] ?? '') === null ? [] : [[r, num(sec[r])!]])));
    const price = video
      ? Object.keys(perSecond).length ? { input: 0, cached: null, output: 0, perSecond } : null
      : input === null && output === null && perCall === null && picture === null ? null : { input: input ?? 0, cached, output: output ?? 0, ...(per && { perCall, picture }) };
    setSaving(true);
    try {
      queryClient.setQueryData(modelPricesQuery.queryKey, await api<ModelPrice[]>('/model-prices', 'PUT', { providerId, prices: [{ model, price }] }));
      setOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={start}>
      <Popover.Trigger
        aria-label={`Price of ${model}`}
        title={shown ? 'Change the price' : listed || google ? "The provider's price: click to type your own" : 'Add a price'}
        className={cn('cursor-pointer rounded px-1.5 py-0.5 text-sm tabular-nums hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none', !shown && 'text-muted-foreground', className)}
      >
        {shown || priceText(listed, per) || google || 'Add price'}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align} sideOffset={6} className="z-50 w-72 space-y-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=open]:fade-in-0">
          {video ? (
            <p className="text-xs text-muted-foreground">USD per second of video, for any resolution or for one (it wins). For the cost under Usage. All empty: no price; Google's Omni then counts at Google's own rates.</p>
          ) : <p className="text-xs text-muted-foreground">USD per 1M tokens{per && `, and per ${per}`}. For the cost under replies and on Usage; Auto takes the cheaper model when it can. All empty: no price.{per && ' Picture tokens: Google counts a picture in tokens, more for a bigger one (Nano Banana: $30 per 1M).'}</p>}
          <div className="grid grid-cols-2 gap-2">
            {video && RATES.map((r) => (
              <label key={r} className="space-y-1 text-xs text-muted-foreground">
                {r === '*' ? 'Any resolution' : r}
                <Input type="number" min={0} step="any" inputMode="decimal" aria-invalid={bad(sec[r] ?? '') || undefined} className="h-8" value={sec[r] ?? ''} onChange={(e) => setSec({ ...sec, [r]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && !invalid && void save()} />
              </label>
            ))}
            {!video && keys.map((k) => (
              <label key={k} className="space-y-1 text-xs text-muted-foreground">
                {k === 'perCall' ? `Per ${per}` : LABEL[k]}
                <Input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  aria-invalid={bad(d[k]) || undefined}
                  className="h-8"
                  placeholder={k === 'perCall' || k === 'picture' ? '' : (listed?.[k]?.toString() ?? (k === 'cached' ? 'as input' : ''))}
                  value={d[k]}
                  onChange={(e) => setD({ ...d, [k]: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && !invalid && void save()}
                />
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={invalid || saving} onClick={() => void save()} title={invalid ? 'A price is a number from 0 to 10000' : undefined}>
              Save
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
