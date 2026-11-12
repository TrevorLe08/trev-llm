import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { saveLoadConfig } from '@/api/llama.ts';
import { llamaConfigQuery } from '@/api/queries.ts';
import type { LlamaLoadConfig } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';

export interface LoadTarget {
  model: string; // '*' = defaults for every llama.cpp model
  title: string;
  maxContext?: number | null; // what the model was trained for
}

type Key = keyof LlamaLoadConfig;
const CACHE_TYPES = ['f16', 'bf16', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0', 'iq4_nl', 'f32'];
// llama.cpp's own defaults, shown when nothing is set here or in the defaults for every model
const BUILTIN: LlamaLoadConfig = {
  'ctx-size': 8192,
  'n-gpu-layers': 'auto',
  'batch-size': 2048,
  'ubatch-size': 512,
  'flash-attn': 'auto',
  'cache-type-k': 'f16',
  'cache-type-v': 'f16',
  'load-mode': 'auto',
  'reasoning-budget': -1,
};

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-3 rounded-lg border p-4">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </section>
);

const Row = ({ id, label, help, children }: { id: string; label: string; help?: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-3">
    <div className="min-w-0">
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
    {children}
  </div>
);

// Load settings for one llama.cpp model (or the defaults for all), saved into the router's presets.
export default function LlamaLoadDialog({ target, onClose }: { target: LoadTarget | null; onClose: () => void }) {
  // the form starts from the saved values, so it waits for them
  const { data: configs } = useQuery({ ...llamaConfigQuery, enabled: !!target });
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-2xl">
        {target && (configs ? <Form key={target.model} target={target} configs={configs} onClose={onClose} /> : <Spinner className="m-auto size-5 text-muted-foreground" />)}
      </DialogContent>
    </Dialog>
  );
}

function Form({ target, configs, onClose }: { target: LoadTarget; configs: Record<string, LlamaLoadConfig>; onClose: () => void }) {
  const isAll = target.model === '*';
  const [cfg, setCfg] = useState<LlamaLoadConfig>(configs[target.model] ?? {});
  const inherited: LlamaLoadConfig = { ...BUILTIN, ...(isAll ? {} : configs['*']) };
  const set = (k: Key, v: LlamaLoadConfig[Key] | undefined) =>
    setCfg((c) => {
      const next = { ...c, [k]: v };
      if (v === undefined || v === '') delete next[k];
      return next;
    });
  const shown = <K extends Key>(k: K) => (cfg[k] ?? inherited[k]) as LlamaLoadConfig[K];

  // A number field; with `slide` also a slider (dimmed while the value is inherited, like on the Settings dialog).
  const num = (k: Key, label: string, help?: string, extra?: { min?: number; max?: number; step?: number }, slide?: { min: number; max: number; step: number }) => {
    const own = cfg[k] as number | undefined;
    const fallback = typeof inherited[k] === 'number' ? (inherited[k] as number) : undefined;
    return (
      <div className="space-y-2">
        <Row id={`ll-${k}`} label={label} help={help}>
          <Input
            id={`ll-${k}`}
            type="number"
            className="h-8 w-28 text-right"
            min={extra?.min}
            max={extra?.max}
            step={extra?.step}
            placeholder={inherited[k] !== undefined ? String(inherited[k]) : 'auto'}
            value={own ?? ''}
            onChange={(e) => set(k, e.target.value.trim() === '' ? undefined : Number(e.target.value))}
          />
        </Row>
        {slide && (
          <Slider
            min={slide.min}
            max={slide.max}
            step={slide.step}
            value={[Math.min(slide.max, Math.max(slide.min, own ?? fallback ?? slide.min))]}
            onValueChange={([v]) => set(k, v)}
            className={cn(own === undefined && 'opacity-40')}
            aria-label={label}
          />
        )}
      </div>
    );
  };

  const choice = (k: Key, label: string, options: [string, string][], help?: string) => (
    <Row id={`ll-${k}`} label={label} help={help}>
      <Select value={(cfg[k] as string | undefined) ?? 'default'} onValueChange={(v) => set(k, v === 'default' ? undefined : (v as never))}>
        <SelectTrigger id={`ll-${k}`} size="sm" className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="default">Default ({options.find(([v]) => v === String(inherited[k]))?.[1] ?? String(inherited[k] ?? 'auto')})</SelectItem>
          {options.map(([v, text]) => (
            <SelectItem key={v} value={v}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Row>
  );

  const gpu = cfg['n-gpu-layers'];
  const save = async () => {
    if (await saveLoadConfig(target.model, cfg)) onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-all">{target.title}</DialogTitle>
        <DialogDescription>
          {isAll
            ? 'Applies when loading any llama.cpp model, except what that model sets itself.'
            : 'Empty = use "Defaults for all models" (shown dimmed). A loaded model is reloaded with the new settings the next time it is used.'}
        </DialogDescription>
      </DialogHeader>

      <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6 text-sm">
        <Group title="Context and performance">
          {num('ctx-size', 'Context length', target.maxContext ? `The model supports up to ${target.maxContext.toLocaleString()} tokens` : 'How many tokens the model remembers in a conversation', { min: 0, step: 1024 }, { min: 512, max: Math.min(target.maxContext ?? 131_072, 262_144), step: 512 })}
          <div className="space-y-2">
          <Row id="ll-ngl" label="GPU offload (layers on GPU)" help="Auto: llama.cpp picks what fits in VRAM. All: put everything on the GPU.">
            <div className="flex items-center gap-2">
              <Select value={gpu === undefined ? 'default' : typeof gpu === 'number' ? 'n' : gpu} onValueChange={(v) => set('n-gpu-layers', v === 'default' ? undefined : v === 'n' ? 32 : (v as 'auto' | 'all'))}>
                <SelectTrigger id="ll-ngl" size="sm" className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default ({String(inherited['n-gpu-layers']) === 'auto' ? 'auto' : String(inherited['n-gpu-layers'])})</SelectItem>
                  <SelectItem value="auto">Auto</SelectItem>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="n">Layer count…</SelectItem>
                </SelectContent>
              </Select>
              {typeof gpu === 'number' && (
                <Input type="number" min={0} max={999} className="h-8 w-20 text-right" value={gpu} onChange={(e) => set('n-gpu-layers', Math.max(0, Number(e.target.value) || 0))} aria-label="Layers on GPU" />
              )}
            </div>
          </Row>
          {typeof gpu === 'number' && (
            // shortcut: the model's real layer count is not known before it loads, so the slider stops at 99 (type more if needed)
            <Slider min={0} max={99} step={1} value={[Math.min(99, gpu)]} onValueChange={([v]) => set('n-gpu-layers', v)} aria-label="Layers on GPU" />
          )}
          </div>
          {num('threads', 'CPU threads', 'Empty: llama.cpp decides', { min: 1, max: 256 }, { min: 1, max: navigator.hardwareConcurrency || 16, step: 1 })}
          {num('batch-size', 'Evaluation batch size', 'Prompt tokens read per step (logical)', { min: 1 }, { min: 64, max: 8192, step: 64 })}
          {num('ubatch-size', 'Physical batch size', 'Tokens actually processed per step', { min: 1 }, { min: 64, max: 4096, step: 64 })}
          {num('parallel', 'Parallel requests', 'Requests share the context; empty = auto', { min: 1, max: 64 }, { min: 1, max: 8, step: 1 })}
          {choice('flash-attn', 'Flash Attention', [
            ['auto', 'Auto'],
            ['on', 'On'],
            ['off', 'Off'],
          ])}
        </Group>

        <Group title="Reasoning">
          <Row id="ll-think" label="Let the model think" help="Only affects models that reason before they answer">
            <Switch id="ll-think" checked={shown('reasoning-budget') !== 0} onCheckedChange={(on) => set('reasoning-budget', on ? undefined : 0)} />
          </Row>
          {shown('reasoning-budget') !== 0 && num('reasoning-budget', 'Thinking token budget', '-1 = unlimited (type -1 in the box)', { min: -1 }, { min: 0, max: 16_384, step: 256 })}
        </Group>

        <Group title="Memory">
          <Row id="ll-kvo" label="Offload KV cache to GPU" help="Turn off to save VRAM (slower)">
            <Switch id="ll-kvo" checked={!shown('no-kv-offload')} onCheckedChange={(on) => set('no-kv-offload', on ? undefined : true)} />
          </Row>
          {choice('cache-type-k', 'KV cache type (K)', CACHE_TYPES.map((t) => [t, t]), 'q8_0 ≈ half the memory of f16')}
          {choice('cache-type-v', 'KV cache type (V)', CACHE_TYPES.map((t) => [t, t]), 'Quantizing V needs Flash Attention')}
          {choice(
            'load-mode',
            'Load mode',
            [
              ['auto', 'Auto (mmap)'],
              ['mmap', 'mmap'],
              ['mlock', 'Lock in RAM (mlock)'],
              ['none', 'Read directly (no mmap)'],
            ],
            'mlock: never swapped to disk when RAM runs low',
          )}
        </Group>

        <Group title="Advanced">
          {num('rope-freq-base', 'RoPE frequency base', 'Empty = from the model', { min: 0 })}
          {num('rope-freq-scale', 'RoPE frequency scale', 'Empty = from the model', { min: 0, step: 0.01 })}
          <div className="space-y-1.5">
            <Label htmlFor="ll-extra" className="font-normal">
              Other llama-server options <span className="text-xs text-muted-foreground">(one per line: name = value)</span>
            </Label>
            <Textarea
              id="ll-extra"
              className="min-h-16 font-mono text-xs md:text-xs"
              placeholder={'spec-draft-model = C:/path/to/draft.gguf\nchat-template = chatml'}
              value={cfg.extra ?? ''}
              onChange={(e) => set('extra', e.target.value)}
            />
          </div>
        </Group>
      </div>

      <DialogFooter className="sm:justify-between">
        <Button variant="ghost" onClick={() => setCfg({})}>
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
