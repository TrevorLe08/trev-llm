import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Pencil, Search, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { modelsQuery, providersQuery, queryClient, rolesSummaryQuery } from '@/api/queries.ts';
import { makersQuery, type Makers, type Options } from '@/components/generation/boards.ts';
import { Heading, PictureThinkingPicker } from '@/components/generation/Segments.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import ModelIcon, { ProviderModelIcon } from '@/components/models/ModelIcon.tsx';
import ModelPicker, { type ModelChoice } from '@/components/models/ModelPicker.tsx';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { modelLabel, modelRoute } from '@/lib/model-name.ts';
import { buildModelOptions, filterModelOptions, optionLabel } from '@/lib/model-options.ts';
import { cn } from '@/lib/utils';

// Which model makes it, changed without leaving the page. It is the same choice as on the Models page (Image, Video).
// `wide`: a row of the options panel.
export default function ModelButton({ kind, makers, wide }: { kind: Options['kind']; makers?: Makers; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const maker = makers?.[kind];
  return (
    <>
      <Button type="button" size="sm" variant={makers && !maker ? 'default' : 'ghost'} className={cn('min-w-0 shrink', wide && 'h-9 w-full justify-start rounded-lg px-3', wide && maker && 'bg-muted hover:bg-accent')} onClick={() => setOpen(true)} title={maker ? `${maker.model} at ${maker.provider}: click to change` : undefined}>
        {maker ? <ProviderModelIcon providerId={maker.providerId} model={maker.model} className="size-4" /> : <Sparkles />}
        <span className="max-w-48 truncate">{maker ? modelLabel(maker.model) : 'Choose a model'}</span>
        <ChevronDown className={cn('opacity-60', wide && 'ml-auto')} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-3 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{kind === 'image' ? 'Picture model' : 'Video model'}</DialogTitle>
            <DialogDescription>Click one to use it, here and in chats.</DialogDescription>
          </DialogHeader>
          <Models kind={kind} />
          {kind === 'image' && <PictureThinkingPicker makers={makers} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

// The provider, then its models in sight: a click puts one to use.
function Models({ kind }: { kind: Options['kind'] }) {
  const key = [`${kind}-model`]; // as ImagePanel and VideoPanel keep it
  const { data } = useQuery({ queryKey: key, queryFn: () => api<{ choice: ModelChoice | null }>(`/settings/${kind}`) });
  const [from, setFrom] = useState<ModelChoice | null>(null); // another provider being looked at
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const used = data?.choice;
  const at = from ?? used ?? { providerId: '', model: '' };
  const { data: providers = [] } = useQuery(providersQuery);
  const provider = providers.find((p) => p.id === at.providerId);
  const { data: ids = [], error, isFetching } = useQuery({
    queryKey: [`${kind}-models`, at.providerId], // the same list ModelPicker fetches
    queryFn: () => api<string[]>(`/settings/${kind}/models`, 'POST', { providerId: at.providerId }),
    enabled: !!at.providerId,
    staleTime: 60_000,
    retry: false,
  });
  const { data: meta = [] } = useQuery({ ...modelsQuery(at.providerId), enabled: !!provider && provider.kind !== 'llamacpp', retry: false });
  const inUse = at.providerId === used?.providerId ? used.model : '';
  const options = buildModelOptions(inUse && !isFetching && !ids.includes(inUse) ? [inUse, ...ids] : ids, meta);
  const found = filterModelOptions(options, q);
  const typed = q.trim();
  const use = async (model: string) => {
    if (model === inUse || busy) return;
    setBusy(model);
    try {
      queryClient.setQueryData(key, await api(`/settings/${kind}`, 'PUT', { choice: { ...at, model } }));
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      await queryClient.invalidateQueries({ queryKey: makersQuery.queryKey });
      setFrom(null);
      setQ('');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const row = 'flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50';

  return (
    <>
      <div className="space-y-1.5 [&_[data-slot=select-trigger]]:w-full">
        <Heading>Provider</Heading>
        <ModelPicker tab={kind} value={at} onChange={(c) => (setFrom(c), setQ(''))} label={kind === 'image' ? 'Picture' : 'Video'} browse />
      </div>
      {at.providerId && (
        <div className="space-y-1.5">
          <Heading>Model</Heading>
          <div className="overflow-hidden rounded-xl border">
            {/* also where a model the list does not have is typed */}
            <label className="flex items-center gap-2 border-b px-3">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && typed && (e.preventDefault(), void use(found[0]?.id ?? typed))} placeholder="Search, or type a model's name" aria-label="Search, or type a model's name" className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
              {(isFetching || busy) && <Spinner kind="busy" className="size-4" />}
            </label>
            <div role="group" aria-label="Models" className="max-h-64 space-y-0.5 overflow-y-auto p-1">
              {found.map((m) => (
                <button key={m.id} type="button" aria-pressed={m.id === inUse} disabled={!!busy} onClick={() => void use(m.id)} title={m.id} className={cn(row, m.id === inUse && 'bg-primary/10')}>
                  <ModelIcon model={m.id} icon={m.icon} className="size-5 shrink-0" />
                  <span className={cn('truncate', m.id === inUse && 'font-medium')}>{optionLabel(m)}</span>
                  {modelRoute(m.id) && <span className="min-w-0 truncate text-xs text-muted-foreground">{modelRoute(m.id)}</span>}
                  {m.id === inUse && <Check className="ml-auto size-4 shrink-0 text-primary" />}
                </button>
              ))}
              {typed && !options.some((m) => m.id === typed) && (
                <button type="button" disabled={!!busy} onClick={() => void use(typed)} className={cn(row, 'text-muted-foreground')}>
                  <Pencil className="size-4 shrink-0" /> <span className="truncate">Use “{typed}”</span>
                </button>
              )}
              {(error || (!found.length && !typed)) && <p className={cn('px-3 py-5 text-center text-sm text-muted-foreground', error && 'text-destructive')}>{error ? `Its list did not load: ${(error as Error).message}` : isFetching ? 'Loading models…' : 'It lists no models for this: type the name above'}</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
