import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Popover } from 'radix-ui';
import { toast } from 'sonner';
import { FlaskConical, Info, Power, SlidersHorizontal } from 'lucide-react';
import { api } from '@/api/client.ts';
import { modelIconsQuery, modelsQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import PriceEditor from '@/components/models/PriceEditor.tsx';
import type { ModelChoice } from '@/components/models/ModelPicker.tsx';
import { Button } from '@/components/ui/button';
import { iconFor } from '@/lib/model-icons.ts';
import { modelLabel } from '@/lib/model-name.ts';

/** Concise 1-line summary for a role panel, with an optional "Details" popover for longer notes and an optional cloud warning. */
export function RoleHeader({ summary, details, warning }: { summary: string; details?: ReactNode; warning?: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{summary}</p>
        {details && (
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground">
                <Info className="size-3.5" /> Details
              </Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content align="end" sideOffset={6} className="z-50 max-w-md space-y-2 rounded-xl border bg-popover p-3.5 text-xs leading-relaxed text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=open]:fade-in-0">
                {details}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
      </div>
      {warning && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
          {warning}
        </div>
      )}
    </div>
  );
}

/** Dashed full-width card shown when a role has no active model assigned. */
export function EmptyModelCard({ text }: { text: string }) {
  return (
    <div className="w-full rounded-xl border border-dashed bg-card/60 px-5 py-4 text-sm text-muted-foreground">
      {text}
    </div>
  );
}

/** The model a tab (Embedding, Image, Voice, Title, Decision) uses, the same on every tab: icon, name, price, then the
 *  tab's own settings (`children`) and what it tries (`footer`); Test, Settings and Turn off in the same place.
 *  `per`: what a call makes, when it is priced per call too ("picture"). `onTest` resolves to what the test showed. */
export default function ModelCard({
  choice,
  provider,
  per,
  onTest,
  testTitle = 'Send the model a short sample to see that it answers',
  onSettings,
  onOff,
  offLabel = 'Turn off',
  busy,
  children,
  footer,
}: {
  choice: ModelChoice;
  provider?: string;
  per?: string;
  onTest?: () => Promise<ReactNode>;
  testTitle?: string;
  onSettings?: () => void;
  onOff?: () => void;
  offLabel?: string;
  busy?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const { data: icons = [] } = useQuery(modelIconsQuery);
  const { data: providers = [] } = useQuery(providersQuery);
  const prov = providers.find((p) => p.id === choice.providerId);
  const { data: listed = [] } = useQuery({ ...modelsQuery(choice.providerId), enabled: !!prov && prov.kind !== 'llamacpp', retry: false });
  const ctx = listed.find((m) => m.id === choice.model)?.maxContext;
  const icon = icons.find((i) => i.providerId === choice.providerId && i.model === choice.model)?.icon;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: ReactNode; ms: number } | null>(null);
  const pick = async (next: string | null) => {
    try {
      queryClient.setQueryData(modelIconsQuery.queryKey, await api<typeof icons>('/model-icons', 'PUT', { providerId: choice.providerId, model: choice.model, icon: next }));
      void queryClient.invalidateQueries({ queryKey: modelsQuery(choice.providerId).queryKey }); // the pickers show it too
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  const test = async () => {
    setTesting(true);
    setResult(null);
    const t0 = Date.now();
    try {
      const text = await onTest!();
      setResult({ ok: true, text, ms: Date.now() - t0 });
    } catch (err) {
      setResult({ ok: false, text: (err as Error).message, ms: Date.now() - t0 });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="w-full rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
          <IconPicker name={choice.model} icon={icon} guess={iconFor(choice.model)} onPick={(i) => void pick(i)} size="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{modelLabel(choice.model)}</div>
          <div className="truncate text-xs text-muted-foreground" title={choice.model}>
            {choice.model} · {provider ?? 'provider removed'}
          </div>
        </div>
        <div className="flex gap-1.5">
          {onTest && (
            <Button variant="outline" size="sm" disabled={testing} onClick={() => void test()} title={testTitle}>
              {testing ? <Spinner kind="busy" /> : <FlaskConical />} Test
            </Button>
          )}
          {onSettings && (
            <Button variant="outline" size="sm" onClick={onSettings} title="System prompt, reasoning, generation parameters">
              <SlidersHorizontal /> Settings
            </Button>
          )}
          {onOff && (
            <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={busy} onClick={onOff} title="Stop using a model for this">
              <Power /> {offLabel}
            </Button>
          )}
        </div>
      </div>
      {result && (
        <div className={result.ok ? 'mt-2 text-sm text-emerald-600' : 'mt-2 text-sm text-destructive'}>
          {result.ok ? 'Works' : 'Failed'} · {(result.ms / 1000).toFixed(1)}s{result.text ? <>: {result.text}</> : null}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-3 border-t pt-3">
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">Price{per ? '' : ' per 1M tokens (in / out)'}</div>
          <PriceEditor providerId={choice.providerId} model={choice.model} per={per} align="start" className="-ml-1.5" />
        </div>
        {ctx && (
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">Context</div>
            <div className="py-0.5 text-sm tabular-nums">{ctx.toLocaleString()} tokens</div>
          </div>
        )}
        {children}
      </div>
      {footer && <div className="mt-3 space-y-3 border-t pt-3">{footer}</div>}
    </div>
  );
}
