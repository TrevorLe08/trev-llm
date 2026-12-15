import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { deletePreset, saveModelSettings, savePreset } from '@/state/models.ts';
import { api } from '@/api/client.ts';
import { modelPricesQuery, modelSettingsQuery, modelsQuery, presetsQuery, queryClient } from '@/api/queries.ts';
import type { ModelSettings, Params } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { ask } from '@/components/layout/AskDialog.tsx';

type NumKey = Exclude<keyof Params, 'stop' | 'json_schema' | 'reasoning_effort'>;
const EFFORTS = [
  ['default', 'Default'],
  ['none', 'Off'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
] as const;
// `def` is only the slider's resting position; an unset param is not sent, so the model's own default applies.
const DEFS: { key: NumKey; label: string; min?: number; max?: number; step?: number; def?: number; llamaOnly?: boolean }[] = [
  { key: 'temperature', label: 'Temperature', min: 0, max: 2, step: 0.05, def: 0.8 },
  { key: 'top_p', label: 'Top P', min: 0, max: 1, step: 0.01, def: 0.95 },
  { key: 'top_k', label: 'Top K', min: 0, max: 200, step: 1, def: 40, llamaOnly: true },
  { key: 'min_p', label: 'Min P', min: 0, max: 1, step: 0.01, def: 0.05, llamaOnly: true },
  { key: 'repeat_penalty', label: 'Repeat penalty', min: 0.5, max: 2, step: 0.01, def: 1.1, llamaOnly: true },
  { key: 'presence_penalty', label: 'Presence penalty', min: -2, max: 2, step: 0.1, def: 0 },
  { key: 'frequency_penalty', label: 'Frequency penalty', min: -2, max: 2, step: 0.1, def: 0 },
  { key: 'max_tokens', label: 'Max tokens' },
  { key: 'seed', label: 'Seed' },
  { key: 'auto_compact_pct', label: 'Auto-compact (%)', min: 10, max: 90, step: 5, def: 90 },
];

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-3">
    <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
    {children}
  </section>
);

const num = (v: string) => (v.trim() === '' || Number.isNaN(+v) ? undefined : +v);

export interface ConfigTarget {
  providerId: string; // '*' for the defaults of every model
  model: string;
  title: string;
  llama: boolean; // show the llama.cpp-only samplers
}

// Settings for one model (or the defaults for all), edited as a draft and saved on "Save". Empty = inherit.
export default function ModelConfigDialog({ target, onClose }: { target: ConfigTarget | null; onClose: () => void }) {
  // the form starts from the saved values, so it waits for them
  const { data: all } = useQuery({ ...modelSettingsQuery, enabled: !!target });
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-2xl">
        {target && (all ? <Form key={`${target.providerId}:${target.model}`} target={target} all={all} onClose={onClose} /> : <Spinner className="m-auto size-5 text-muted-foreground" />)}
      </DialogContent>
    </Dialog>
  );
}

function Form({ target, all, onClose }: { target: ConfigTarget; all: ModelSettings[]; onClose: () => void }) {
  const { data: presets = [] } = useQuery(presetsQuery);
  const isAll = target.providerId === '*';
  const saved = all.find((s) => s.providerId === target.providerId && s.model === target.model);
  const base: ModelSettings | undefined = isAll ? undefined : all.find((s) => s.providerId === '*');
  const [systemPrompt, setSystemPrompt] = useState(saved?.systemPrompt ?? '');
  const [params, setParams] = useState<Params>(saved?.params ?? {});
  const set = (patch: Partial<Params>) => setParams((p) => ({ ...p, ...patch }));
  // USD per million tokens, for the cost shown under replies; a model's own, so not on "Defaults for all models"
  const { data: prices = [] } = useQuery(modelPricesQuery);
  const had = prices.find((p) => p.providerId === target.providerId && p.model === target.model);
  const listed = useQuery({ ...modelsQuery(target.providerId), enabled: !isAll }).data?.find((m) => m.id === target.model)?.price; // the provider's own (OpenRouter)
  const [price, setPrice] = useState({ input: had?.input.toString() ?? '', cached: had?.cached?.toString() ?? '', output: had?.output.toString() ?? '' });
  // What applies when a field is left empty: the defaults for every model (shown as placeholders), else the model's own.
  const inherited = (k: keyof Params) => base?.params[k];

  const row = (d: (typeof DEFS)[number]) => {
    const fallback = inherited(d.key) as number | undefined;
    return (
      <div key={d.key} className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`cfg-${d.key}`} className="font-normal">
            {d.label}
          </Label>
          <Input
            id={`cfg-${d.key}`}
            type="number"
            step={d.step ?? 1}
            min={d.min}
            max={d.max}
            className="h-7 w-24 text-right"
            placeholder={fallback?.toString() ?? d.def?.toString() ?? 'auto'}
            value={params[d.key] ?? ''}
            onChange={(e) => set({ [d.key]: num(e.target.value) })}
          />
        </div>
        {d.def !== undefined && (
          <Slider
            min={d.min}
            max={d.max}
            step={d.step}
            value={[params[d.key] ?? fallback ?? d.def]}
            onValueChange={([v]) => set({ [d.key]: v })}
            className={cn(params[d.key] === undefined && 'opacity-40')}
            aria-label={d.label}
          />
        )}
      </div>
    );
  };

  const save = async () => {
    // unset fields are dropped, so they keep following the defaults
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')) as Params;
    await saveModelSettings({ providerId: target.providerId, model: target.model, systemPrompt, params: clean });
    if (!isAll) {
      const [input, cached, output] = [price.input, price.cached, price.output].map((v) => (v.trim() === '' ? null : Number(v)));
      const next = input === null && output === null ? null : { input: input ?? 0, cached, output: output ?? 0 };
      if (next || had)
        try {
          queryClient.setQueryData(modelPricesQuery.queryKey, await api('/model-prices', 'PUT', { providerId: target.providerId, prices: [{ model: target.model, price: next }] }));
        } catch (err) {
          toast.error((err as Error).message);
          return;
        }
    }
    onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-all">{target.title}</DialogTitle>
        <DialogDescription>
          {isAll
            ? 'Applies to every model, except what that model configures itself.'
            : `Empty = use "Defaults for all models" (shown dimmed), or else the model's own default.`}
        </DialogDescription>
      </DialogHeader>

      <div className="-mx-6 min-h-0 flex-1 space-y-6 overflow-y-auto px-6">
        <Section title="Preset">
          <div className="flex gap-2">
            <Select
              value=""
              onValueChange={(id) => {
                const p = presets.find((x) => x.id === id);
                if (!p) return;
                setSystemPrompt(p.system_prompt);
                setParams(p.params);
              }}
              disabled={!presets.length}
            >
              <SelectTrigger className="flex-1" aria-label="Apply preset">
                <SelectValue placeholder={presets.length ? 'Apply preset…' : 'No presets yet'} />
              </SelectTrigger>
              <SelectContent>
                {presets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              onClick={async () => {
                const name = await ask({ title: 'Save preset', description: 'Save the system prompt and parameters being edited.', input: '', confirm: 'Save' });
                if (name) void savePreset(name, systemPrompt, params);
              }}
            >
              <Save /> Save preset
            </Button>
          </div>
          {presets.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {presets.map((p) => (
                <li key={p.id} className="flex items-center gap-0.5 rounded-md border pl-2 text-xs text-muted-foreground">
                  {p.name}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={async () => {
                      if ((await ask({ title: `Delete preset "${p.name}"?`, confirm: 'Delete', destructive: true })) !== null) void deletePreset(p.id);
                    }}
                    aria-label={`Delete preset ${p.name}`}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="System prompt">
          <Textarea
            className="max-h-64 min-h-28"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder={base?.systemPrompt || 'You are a helpful assistant…'}
            aria-label="System prompt"
          />
        </Section>

        <Section title="Generation">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="cfg-reasoning" className="font-normal">
              Reasoning
            </Label>
            <Select value={params.reasoning_effort ?? 'default'} onValueChange={(v) => set({ reasoning_effort: v === 'default' ? undefined : (v as Params['reasoning_effort']) })}>
              <SelectTrigger id="cfg-reasoning" size="sm" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EFFORTS.map(([v, text]) => (
                  <SelectItem key={v} value={v}>
                    {text}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {DEFS.filter((d) => !d.llamaOnly).map(row)}
          <div className="space-y-2">
            <Label htmlFor="cfg-stop" className="font-normal">
              Stop strings <span className="text-xs text-muted-foreground">(one per line, up to 4)</span>
            </Label>
            <Textarea
              id="cfg-stop"
              className="min-h-14 font-mono"
              value={(params.stop ?? []).join('\n')}
              onChange={(e) => {
                const stop = e.target.value.split('\n').slice(0, 4);
                set({ stop: stop.some(Boolean) ? stop : undefined });
              }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cfg-schema" className="font-normal">
              Structured output <span className="text-xs text-muted-foreground">(JSON schema)</span>
            </Label>
            <Textarea
              id="cfg-schema"
              className="min-h-20 font-mono text-xs md:text-xs"
              placeholder='{"type":"object","properties":{…}}'
              value={params.json_schema ?? ''}
              onChange={(e) => set({ json_schema: e.target.value.trim() ? e.target.value : undefined })}
            />
          </div>
        </Section>

        {!isAll && (
          <Section title="Price (USD per 1M tokens)">
            <div className="grid grid-cols-3 gap-3">
              {(['input', 'cached', 'output'] as const).map((k) => (
                <div key={k} className="space-y-1">
                  <Label htmlFor={`price-${k}`} className="font-normal">
                    {k === 'input' ? 'Input' : k === 'cached' ? 'Cached input' : 'Output'}
                  </Label>
                  <Input
                    id={`price-${k}`}
                    type="number"
                    min={0}
                    step="any"
                    className="h-8"
                    placeholder={listed?.[k]?.toString() ?? (k === 'cached' ? 'as input' : '0')}
                    value={price[k]}
                    onChange={(e) => setPrice((p) => ({ ...p, [k]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {listed
                ? "This provider lists its prices (shown dimmed): they are used unless you type others. "
                : "OpenAI, Gemini, Claude and 9Router do not list prices with their models: copy them from the provider's price page. "}
              Shows what each reply cost, under it and in the chat's Context panel. Empty: not shown.
            </p>
          </Section>
        )}

        {/* Only llama.cpp understands these; the server never sends them to other providers. */}
        {(target.llama || isAll) && <Section title={isAll ? 'llama.cpp only (others ignore these)' : 'llama.cpp only'}>{DEFS.filter((d) => d.llamaOnly).map(row)}</Section>}
      </div>

      <DialogFooter className="sm:justify-between">
        <Button
          variant="ghost"
          onClick={() => {
            setSystemPrompt('');
            setParams({});
          }}
        >
          <RotateCcw /> Clear all (use defaults)
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()}>Save</Button>
        </div>
      </DialogFooter>
    </>
  );
}
