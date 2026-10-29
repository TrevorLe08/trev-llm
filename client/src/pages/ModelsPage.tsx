import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { Cpu, Eye, EyeOff, SlidersHorizontal, Star, FlaskConical, Loader2, MessageSquare, RefreshCw, Search } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { loadModel, loadModels, setModel, setModelIcon, setHidden, setProvider, starredFirst, toggleStar, testKey, testModel, testModels, unloadModel, useCurrentProvider, useModels } from '@/state/models.ts';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import { embeddingQuery, modelSettingsQuery, providersQuery } from '@/api/queries.ts';
import type { ModelInfo } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn, formatBytes } from '@/lib/utils';
import ModelConfigDialog, { type ConfigTarget } from '@/components/models/ModelConfig.tsx';
import LlamaLoadDialog, { type LoadTarget } from '@/components/models/LlamaLoadDialog.tsx';
import LlamaPanel from '@/components/models/LlamaPanel.tsx';
import { useLlamaProgress } from '@/api/llama.ts';
import TestStatus from '@/components/models/TestStatus.tsx';
import LlamaState from '@/components/models/LlamaState.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { iconFor } from '@/lib/model-icons.ts';
import EmbeddingPanel from '@/components/models/EmbeddingPanel.tsx';
import { cn as join } from '@/lib/utils';

export default function ModelsPage() {
  const s = useStore(useShallow((st) => ({ providerId: st.providerId, tests: st.tests })));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const embedding = params.get('tab') === 'embedding'; // text models chat; an embedding model only helps notebook search
  const [q, setQ] = useState('');
  const [testingAll, setTestingAll] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const { data: settings = [] } = useQuery(modelSettingsQuery);
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: embed } = useQuery(embeddingQuery);
  const { models, error: modelsError, loading: modelsLoading } = useModels();
  const provider = useCurrentProvider();
  const isLlama = provider?.kind === 'llamacpp';
  const [loadCfg, setLoadCfg] = useState<LoadTarget | null>(null);
  const progress = useLlamaProgress(isLlama);

  // hidden models sink to the bottom, so the ones you chat with stay together at the top; embedding models (llama.cpp
  // files in the same folders) after them
  const shown = starredFirst(models)
    .sort((a, b) => +!!a.hidden - +!!b.hidden || +(a.type === 'embedding') - +(b.type === 'embedding'))
    .filter((m) => `${m.id} ${m.name ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const toHide = shown.filter((m) => !m.hidden).map((m) => m.id);
  const toShow = shown.filter((m) => m.hidden).map((m) => m.id);
  // Testing an unloaded llama.cpp model would load it (gigabytes), so "test all" sticks to loaded ones there.
  const testable = shown.filter((m) => m.type !== 'embedding' && (!isLlama || m.loaded.length)).map((m) => m.id);
  const results = shown.map((m) => s.tests[testKey(s.providerId, m.id)]);
  const okCount = results.filter((r) => r?.status === 'ok').length;
  const errCount = results.filter((r) => r?.status === 'error').length;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Models</h1>
          <p className="text-sm text-muted-foreground">
            {embedding
              ? 'The model notebook search uses to find passages by meaning.'
              : 'Configure each model (system prompt, parameters), test whether models work, and load / unload local models.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Model type">
            {(
              [
                ['', 'Text', 'Models that chat and write'],
                ['embedding', 'Embedding', 'The model that turns passages into vectors for notebook search'],
              ] as const
            ).map(([tab, label, title]) => (
              <button
                key={label}
                role="tab"
                aria-selected={embedding === !!tab}
                title={title}
                onClick={() => setParams(tab ? { tab } : {}, { replace: true })}
                className={cn('cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors', embedding === !!tab && 'bg-background text-foreground shadow-sm')}
              >
                {label}
              </button>
            ))}
          </div>
          {!embedding && (
            <>
              <Select value={s.providerId} onValueChange={(v) => void setProvider(v)}>
                <SelectTrigger className="ml-auto w-48" aria-label="Provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <ProviderIcon provider={p} className="size-4" />
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={() => void loadModels()}>
                <RefreshCw /> Reload
              </Button>
              <Button variant="outline" onClick={() => setConfig({ providerId: '*', model: '*', title: 'Defaults for all models', llama: true })}>
                <SlidersHorizontal /> Defaults for all models
              </Button>
            </>
          )}
        </div>

        {embedding ? (
          <EmbeddingPanel />
        ) : (
          <>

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
                {isLlama ? 'Test loaded models' : 'Test all'} ({testable.length})
              </Button>
              {/* acts on what the filter shows: filter "gemini", hide those, then show the few you want */}
              {toHide.length > 0 && (
                <Button variant="outline" onClick={() => void setHidden(toHide, true)} title="Hidden models are not offered when you chat, and Auto skips them. They are not deleted.">
                  <EyeOff /> Hide {q.trim() ? 'shown' : 'all'} ({toHide.length})
                </Button>
              )}
              {toShow.length > 0 && (
                <Button variant="outline" onClick={() => void setHidden(toShow, false)}>
                  <Eye /> Show {q.trim() ? 'shown' : 'all'} hidden ({toShow.length})
                </Button>
              )}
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
                    {isLlama && (
                      <>
                        <TableHead>Quant</TableHead>
                        <TableHead className="text-right">Size</TableHead>
                  </>
                )}
                <TableHead className="text-right">Max context</TableHead>
                {isLlama && <TableHead>Status</TableHead>}
                <TableHead>Test</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((m) => {
                const r = s.tests[testKey(s.providerId, m.id)];
                return (
                  <TableRow key={m.id} className={cn(m.hidden && 'opacity-60')}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-1.5 font-medium">
                        <button
                          onClick={() => void setHidden([m.id], !m.hidden)}
                          aria-pressed={!!m.hidden}
                          aria-label={m.hidden ? `Show ${m.id}` : `Hide ${m.id}`}
                          title={m.hidden ? 'Hidden from the model list and Auto. Click to show it again' : 'Hide from the model list and Auto (not deleted)'}
                          className="-ml-1 cursor-pointer rounded p-0.5 text-muted-foreground/60 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          {m.hidden ? <Eye className="size-4 text-foreground" /> : <EyeOff className="size-4" />}
                        </button>
                        <button
                          onClick={() => void toggleStar(m.id, !m.starred)}
                          aria-pressed={!!m.starred}
                          aria-label={m.starred ? `Unstar ${m.id}` : `Star ${m.id}`}
                          title={m.starred ? 'Unstar' : 'Star: moves to the top of the list, Auto prefers it'}
                          className="-ml-1 cursor-pointer rounded p-0.5 text-muted-foreground/60 hover:text-amber-500 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <Star className={cn('size-4', m.starred && 'fill-amber-400 text-amber-400')} />
                        </button>
                        <IconPicker name={m.id} icon={m.icon} guess={iconFor(m.id)} onPick={(icon) => void setModelIcon(m.id, icon)} />
                        {m.name ?? m.id}
                        {m.vision && <Eye className="size-3.5 text-emerald-600" aria-label="Vision" />}
                        <ModelErrorBadge error={m.error} />
                        {m.type === 'embedding' && (
                          <Badge variant="outline" title="Turns passages into vectors for notebook search; it does not chat. Pick it on the Embedding tab.">
                            {embed?.choice?.providerId === s.providerId && embed.choice.model === m.id ? 'embedding · in use' : 'embedding'}
                          </Badge>
                        )}
                        {m.hidden && (
                          <Badge variant="secondary" title="Not offered when you chat, and Auto skips it">
                            hidden
                          </Badge>
                        )}
                        {settings.some((x) => x.providerId === s.providerId && x.model === m.id) && (
                          <Badge variant="secondary" title="This model has its own settings">
                            customized
                          </Badge>
                        )}
                      </div>
                      {m.name && <div className="text-xs text-muted-foreground">{m.id}</div>}
                    </TableCell>
                    {isLlama && (
                      <>
                        <TableCell>{m.quant ?? ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatBytes(m.sizeBytes)}</TableCell>
                      </>
                    )}
                    <TableCell className="text-right tabular-nums">{m.maxContext?.toLocaleString() ?? ''}</TableCell>
                    {isLlama && (
                      <TableCell>
                        {m.type !== 'embedding' && <LlamaState m={m} pct={progress[m.id]} />}
                      </TableCell>
                    )}
                    <TableCell className="whitespace-normal">{m.type !== 'embedding' && <TestStatus r={r} model={m.id} />}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {m.type !== 'embedding' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setConfig({ providerId: s.providerId, model: m.id, title: `Settings: ${m.name ?? m.id}`, llama: isLlama })}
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
                            title="Send a short message to test"
                          >
                            <FlaskConical /> Test
                          </Button>
                        )}
                        {isLlama && (
                          <>
                            {m.type === 'embedding' ? null : m.loaded.length ? (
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
                              navigate('/');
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
          </>
        )}
      </div>
      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
      <LlamaLoadDialog target={loadCfg} onClose={() => setLoadCfg(null)} />
    </div>
  );
}
