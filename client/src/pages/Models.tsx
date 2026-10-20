import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { CheckCircle2, Copy, Cpu, Eye, SlidersHorizontal, Star, FlaskConical, Loader2, MessageSquare, RefreshCw, Search, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { loadModel, loadModels, setModel, setProvider, starredFirst, toggleStar, testKey, testModel, testModels, unloadModel, useCurrentProvider, useModels, useStore, type TestResult } from '../store.ts';
import ModelErrorBadge from '../components/ModelErrorBadge.tsx';
import { modelSettingsQuery, providersQuery } from '../queries.ts';
import type { ModelInfo } from '../types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn, formatBytes } from '@/lib/utils';
import LoadDialog from '../components/LoadDialog.tsx';
import ModelConfigDialog, { type ConfigTarget } from '../components/ModelConfig.tsx';
import LlamaLoadDialog, { type LoadTarget } from '../components/LlamaLoadDialog.tsx';
import LlamaPanel from '../components/LlamaPanel.tsx';
import { useLlamaProgress } from '../llama.ts';

function TestStatus({ r, model }: { r?: TestResult; model: string }) {
  const [open, setOpen] = useState(false);
  if (!r) return <span className="text-xs text-muted-foreground">Not tested</span>;
  if (r.status === 'busy')
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Testing…
      </span>
    );
  if (r.status === 'ok')
    return (
      <Badge variant="success" title={`Reply: ${r.reply || '(empty)'}`}>
        <CheckCircle2 /> Works · {(r.ms / 1000).toFixed(1)}s
      </Badge>
    );
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex max-w-xs flex-col items-start gap-0.5 rounded-md text-left outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        aria-label={`View error for ${model}`}
      >
        <Badge variant="destructive">
          <XCircle /> Error · view details
        </Badge>
        <span className="w-full truncate text-xs text-destructive">{r.error}</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Error testing {model}</DialogTitle>
            <DialogDescription>Sau {(r.ms / 1000).toFixed(1)}s</DialogDescription>
          </DialogHeader>
          <pre className="max-h-80 overflow-y-auto rounded-md border bg-muted p-3 font-mono text-xs break-all whitespace-pre-wrap text-destructive">{r.error}</pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => void navigator.clipboard.writeText(r.error).then(() => toast.success('Error copied'))}>
              <Copy /> Copy
            </Button>
            <DialogClose asChild>
              <Button>Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function ModelsPage() {
  const s = useStore(useShallow((st) => ({ providerId: st.providerId, tests: st.tests })));
  const navigate = useNavigate();
  const [loading, setLoading] = useState<ModelInfo | null>(null);
  const [q, setQ] = useState('');
  const [testingAll, setTestingAll] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const { data: settings = [] } = useQuery(modelSettingsQuery);
  const { data: providers = [] } = useQuery(providersQuery);
  const { models, error: modelsError, loading: modelsLoading } = useModels();
  const provider = useCurrentProvider();
  const isLms = provider?.kind === 'lmstudio';
  const isLlama = provider?.kind === 'llamacpp';
  const [loadCfg, setLoadCfg] = useState<LoadTarget | null>(null);
  const progress = useLlamaProgress(isLlama);

  const shown = starredFirst(models).filter((m) => `${m.id} ${m.name ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  // Testing an unloaded LM Studio model would make LM Studio load it, so "test all" sticks to loaded ones there.
  const testable = shown.filter((m) => m.type !== 'embedding' && ((!isLms && !isLlama) || m.loaded.length)).map((m) => m.id);
  const results = shown.map((m) => s.tests[testKey(s.providerId, m.id)]);
  const okCount = results.filter((r) => r?.status === 'ok').length;
  const errCount = results.filter((r) => r?.status === 'error').length;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <h1 className="text-xl font-semibold">Models</h1>
            <p className="text-sm text-muted-foreground">Configure each model (system prompt, parameters), test whether models work, and load / unload local models.</p>
          </div>
          <Select value={s.providerId} onValueChange={(v) => void setProvider(v)}>
            <SelectTrigger className="ml-auto w-48" aria-label="Provider">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {providers.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => void loadModels()}>
            <RefreshCw /> Reload
          </Button>
          <Button variant="outline" onClick={() => setConfig({ providerId: '*', model: '*', title: 'Defaults for all models', lmstudio: true })}>
            <SlidersHorizontal /> Defaults for all models
          </Button>
        </div>

        {isLlama && <LlamaPanel onDefaults={() => setLoadCfg({ model: '*', title: 'Default load settings for all llama.cpp models' })} />}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-8" placeholder="Filter models…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter models" />
          </div>
          <Button
            disabled={testingAll || !testable.length}
            onClick={async () => {
              setTestingAll(true);
              await testModels(testable);
              setTestingAll(false);
            }}
          >
            {testingAll ? <Loader2 className="animate-spin" /> : <FlaskConical />}
            {isLms || isLlama ? 'Test loaded models' : 'Test all'} ({testable.length})
          </Button>
          {(okCount > 0 || errCount > 0) && (
            <span className="text-sm text-muted-foreground">
              <span className="text-emerald-600">{okCount} working</span> · <span className="text-destructive">{errCount} failed</span>
            </span>
          )}
        </div>

        {modelsError && <p className="text-sm text-destructive">{modelsError}</p>}
        {modelsLoading && !models.length && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Model</TableHead>
                {isLms && (
                  <>
                    <TableHead>Type</TableHead>
                    <TableHead>Params</TableHead>
                    <TableHead>Quant</TableHead>
                    <TableHead className="text-right">Size</TableHead>
                  </>
                )}
                {isLlama && (
                  <>
                    <TableHead>Quant</TableHead>
                    <TableHead className="text-right">Size</TableHead>
                  </>
                )}
                <TableHead className="text-right">Max context</TableHead>
                {isLms && <TableHead>Loaded</TableHead>}
                {isLlama && <TableHead>Status</TableHead>}
                <TableHead>Test</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((m) => {
                const r = s.tests[testKey(s.providerId, m.id)];
                return (
                  <TableRow key={m.id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-1.5 font-medium">
                        <button
                          onClick={() => void toggleStar(m.id, !m.starred)}
                          aria-pressed={!!m.starred}
                          aria-label={m.starred ? `Unstar ${m.id}` : `Star ${m.id}`}
                          title={m.starred ? 'Unstar' : 'Star: moves to the top of the list, Auto prefers it'}
                          className="-ml-1 cursor-pointer rounded p-0.5 text-muted-foreground/60 hover:text-amber-500 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <Star className={cn('size-4', m.starred && 'fill-amber-400 text-amber-400')} />
                        </button>
                        {m.name ?? m.id}
                        {m.vision && <Eye className="size-3.5 text-emerald-600" aria-label="Vision" />}
                        <ModelErrorBadge error={m.error} />
                        {settings.some((x) => x.providerId === s.providerId && x.model === m.id) && (
                          <Badge variant="secondary" title="This model has its own settings">
                            customized
                          </Badge>
                        )}
                      </div>
                      {m.name && <div className="text-xs text-muted-foreground">{m.id}</div>}
                    </TableCell>
                    {isLms && (
                      <>
                        <TableCell>{m.type && <Badge variant="secondary">{m.type}</Badge>}</TableCell>
                        <TableCell>{m.params ?? ''}</TableCell>
                        <TableCell>{m.quant ?? ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatBytes(m.sizeBytes)}</TableCell>
                      </>
                    )}
                    {isLlama && (
                      <>
                        <TableCell>{m.quant ?? ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatBytes(m.sizeBytes)}</TableCell>
                      </>
                    )}
                    <TableCell className="text-right tabular-nums">{m.maxContext?.toLocaleString() ?? ''}</TableCell>
                    {isLlama && (
                      <TableCell>
                        <LlamaState m={m} pct={progress[m.id]} />
                      </TableCell>
                    )}
                    {isLms && (
                      <TableCell>
                        {m.loaded.map((i) => (
                          <div key={i.id} className="flex items-center gap-2">
                            <Badge variant="success">ctx {i.contextLength?.toLocaleString() ?? '?'}</Badge>
                            <Button variant="link" size="sm" className="h-auto p-0 text-destructive" onClick={() => void unloadModel(i.id)}>
                              Unload
                            </Button>
                          </div>
                        ))}
                      </TableCell>
                    )}
                    <TableCell className="whitespace-normal">{m.type !== 'embedding' && <TestStatus r={r} model={m.id} />}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {m.type !== 'embedding' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setConfig({ providerId: s.providerId, model: m.id, title: `Settings: ${m.name ?? m.id}`, lmstudio: isLms || isLlama })}
                            aria-label={`Settings for ${m.id}`}
                            title="System prompt, reasoning, generation parameters"
                          >
                            <SlidersHorizontal /> Settings
                          </Button>
                        )}
                        {m.type !== 'embedding' && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={r?.status === 'busy'}
                            onClick={() => void testModel(m.id)}
                            title={isLms && !m.loaded.length ? 'LM Studio will load this model to test it' : 'Send a short message to test'}
                          >
                            <FlaskConical /> Test
                          </Button>
                        )}
                        {isLms && (
                          <Button variant="outline" size="sm" onClick={() => setLoading(m)}>
                            Load
                          </Button>
                        )}
                        {isLlama && (
                          <>
                            {m.loaded.length ? (
                              <Button variant="outline" size="sm" onClick={() => void unloadModel(m.id)}>
                                Unload
                              </Button>
                            ) : (
                              <Button variant="outline" size="sm" disabled={m.state === 'loading' || m.state === 'downloading'} onClick={() => void loadModel({ model: m.id })}>
                                Load
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setLoadCfg({ model: m.id, title: `Load settings: ${m.id}`, maxContext: m.maxContext })}
                              title="Context, GPU offload, batch, Flash Attention, KV cache…"
                            >
                              <Cpu /> Load settings
                            </Button>
                          </>
                        )}
                        {m.type !== 'embedding' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setModel(m.id);
                              navigate('/chat');
                            }}
                          >
                            <MessageSquare /> Chat
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!shown.length && (
                <TableRow>
                  <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                    {models.length ? 'No models match the filter' : 'No models'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
      <LlamaLoadDialog target={loadCfg} onClose={() => setLoadCfg(null)} />
      {loading && <LoadDialog key={loading.id} model={loading} open onOpenChange={(o) => !o && setLoading(null)} />}
    </div>
  );
}

// Load state of a llama.cpp model, with live progress while it loads or downloads.
function LlamaState({ m, pct }: { m: ModelInfo; pct?: number }) {
  const s = m.state ?? 'unloaded';
  if (s === 'loaded') return <Badge variant="success">Loaded{m.loaded[0]?.contextLength ? ` · ctx ${m.loaded[0].contextLength.toLocaleString()}` : ''}</Badge>;
  if (s === 'loading') return <Badge variant="warning">Loading{pct !== undefined ? ` ${pct}%` : '…'}</Badge>;
  if (s === 'downloading') return <Badge variant="warning">Downloading{pct !== undefined ? ` ${pct}%` : '…'}</Badge>;
  if (s === 'failed') return <Badge variant="destructive" title="See the llama-server log in the panel above">Load failed</Badge>;
  if (s === 'sleeping') return <Badge variant="secondary">Sleeping</Badge>;
  if (s === 'incomplete') return <Badge variant="outline">Incomplete</Badge>;
  return <span className="text-xs text-muted-foreground">Not loaded</span>;
}
