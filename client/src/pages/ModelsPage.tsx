import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Fragment, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { ChevronLeft, ChevronRight, Cpu, Eye, EyeOff, SlidersHorizontal, Star, FlaskConical, MessageSquare, RefreshCw, Search, Trash2, Undo2 } from 'lucide-react';
import { useStore, type TestResult } from '@/state/store.ts';
import { loadModel, loadModels, setModel, setModelIcon, setHidden, setRemoved, setProvider, starredFirst, toggleStar, testKey, testModel, testModels, unloadModel, useCurrentProvider, useModels } from '@/state/models.ts';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import { embeddingQuery, modelSettingsQuery, providersQuery, removedModelsQuery } from '@/api/queries.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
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
import ImagePanel from '@/components/models/ImagePanel.tsx';
import VoicePanel from '@/components/models/VoicePanel.tsx';
import TitlePanel from '@/components/models/TitlePanel.tsx';
import DecisionPanel from '@/components/models/DecisionPanel.tsx';
import AgentModelsPanel from '@/components/models/AgentModelsPanel.tsx';
import PriceList from '@/components/models/PriceList.tsx';

const PAGE = 20; // models per page of the table
type Facts = { tests: Record<string, TestResult>; providerId: string; customized: Set<string> };
// The quick filters above the table, each with what it keeps.
const FILTERS = {
  all: ['All', () => true],
  starred: ['Starred', (m) => !!m.starred],
  shown: ['Not hidden', (m) => !m.hidden],
  hidden: ['Hidden', (m) => !!m.hidden],
  vision: ['Vision', (m) => !!m.vision],
  free: ['Free', (m) => /(^|[:/_-])free\b/i.test(m.id) || (m.price?.input === 0 && m.price.output === 0)],
  customized: ['Customized', (m, f) => f.customized.has(m.id)],
  failed: ['Failed', (m, f) => !!m.error || f.tests[testKey(f.providerId, m.id)]?.status === 'error'],
} satisfies Record<string, [string, (m: ModelInfo, f: Facts) => boolean]>;

export default function ModelsPage() {
  const s = useStore(useShallow((st) => ({ providerId: st.providerId, tests: st.tests })));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // text models chat; an embedding model only helps notebook search; an image model draws for image_create; a title model names chats; agent picks plan/subagent models
  const tab = (['embedding', 'image', 'voice', 'title', 'decision', 'agent'] as const).find((t) => t === params.get('tab')) ?? '';
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<keyof typeof FILTERS>('all');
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
  const { data: removed = [] } = useQuery(removedModelsQuery(s.providerId));

  // Starred first, hidden models sunk to the bottom (the ones you chat with stay together at the top), embedding models
  // (llama.cpp files in the same folders) after them. Sorted when the list arrives or changes, not each time a model is
  // starred, hidden or removed: the rows stay where they are while you go down the list clicking. Another provider, or a
  // model the order has not seen (a new one listed, one brought back), sorts again.
  const [order, setOrder] = useState({ providerId: '', rank: new Map<string, number>(), sunk: new Set<string>() });
  if (models.length && (order.providerId !== s.providerId || models.some((m) => !order.rank.has(m.id)))) {
    const sorted = starredFirst(models).sort((a, b) => +!!a.hidden - +!!b.hidden || +(a.type === 'embedding') - +(b.type === 'embedding'));
    setOrder({ providerId: s.providerId, rank: new Map(sorted.map((m, i) => [m.id, i])), sunk: new Set(models.filter((m) => m.hidden).map((m) => m.id)) });
  }
  // The filter: every word somewhere in the id or name, in any order ("gemini flash"); "-word" leaves those out
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matched = [...models]
    .sort((a, b) => (order.rank.get(a.id) ?? 0) - (order.rank.get(b.id) ?? 0))
    .filter((m) => {
      const hay = `${m.id} ${m.name ?? ''}`.toLowerCase();
      return words.every((w) => (w.startsWith('-') && w.length > 1 ? !hay.includes(w.slice(1)) : hay.includes(w)));
    });
  const facts = { tests: s.tests, providerId: s.providerId, customized: new Set(settings.filter((x) => x.providerId === s.providerId).map((x) => x.model)) };
  const shown = matched.filter((m) => FILTERS[only][1](m, facts));
  const narrowed = words.length > 0 || only !== 'all'; // the bulk buttons act on what is shown (every page)
  // PAGE rows at a time, so a router listing hundreds stays quick; another filter starts again at the first page, hiding or
  // removing a model keeps the page (the last one if it ran out)
  const filterKey = `${s.providerId}\n${q}\n${only}`;
  const [pg, setPg] = useState({ key: '', n: 0 });
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const page = pg.key === filterKey ? Math.min(pg.n, pages - 1) : 0;
  const rows = shown.slice(page * PAGE, (page + 1) * PAGE);
  const table = useRef<HTMLDivElement>(null);
  const goTo = (n: number) => {
    setPg({ key: filterKey, n });
    if (table.current && table.current.getBoundingClientRect().top < 0) table.current.scrollIntoView({ block: 'start' }); // the new page from its top
  };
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
            {tab === 'embedding'
              ? 'The model notebook search uses to find passages by meaning.'
              : tab === 'image'
                ? 'The model the AI draws pictures with in chats, Trevs and agent runs.'
                : tab === 'voice'
                  ? "The model that reads a notebook's podcasts aloud."
                  : tab === 'title'
                    ? 'The model that names a chat after its first exchange.'
                    : tab === 'decision'
                      ? 'The model Auto asks what each message needs before it picks a model.'
                    : tab === 'agent'
                      ? 'Models used for Agent planning rounds and read-only subagents (across any provider).'
                      : 'Configure each model (system prompt, parameters), test whether models work, and load / unload local models.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Model type">
            {(
              [
                ['', 'Text', 'Models that chat and write'],
                ['embedding', 'Embedding', 'The model that turns passages into vectors for notebook search'],
                ['image', 'Image', 'The model the AI draws pictures with'],
                ['voice', 'Voice', "The model that reads a notebook's podcasts aloud"],
                ['title', 'Title', 'The model that names a chat after its first exchange'],
                ['decision', 'Decision', 'The model Auto asks what each message needs'],
                ['agent', 'Agent', 'Models used for Agent planning and subagents'],
              ] as const
            ).map(([id, label, title]) => (
              <button
                key={label}
                role="tab"
                aria-selected={tab === id}
                title={title}
                onClick={() => setParams(id ? { tab: id } : {}, { replace: true })}
                className={cn('cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors', tab === id && 'bg-background text-foreground shadow-sm')}
              >
                {label}
              </button>
            ))}
          </div>
          {!tab && (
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

        {tab === 'agent' ? (
          <AgentModelsPanel />
        ) : tab === 'title' ? (
          <TitlePanel />
        ) : tab === 'decision' ? (
          <DecisionPanel />
        ) : tab === 'voice' ? (
          <VoicePanel />
        ) : tab === 'image' ? (
          <ImagePanel />
        ) : tab === 'embedding' ? (
          <EmbeddingPanel />
        ) : (
          <>

            {isLlama && <LlamaPanel onDefaults={() => setLoadCfg({ model: '*', title: 'Default load settings for all llama.cpp models' })} />}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-72">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-8" placeholder="Filter: words to match, -word to leave out…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter models" title="Every word must appear in the model's name, in any order; -word leaves those out" />
              </div>
              <Button
                disabled={testingAll || !testable.length}
                onClick={async () => {
                  setTestingAll(true);
                  await testModels(testable);
                  setTestingAll(false);
                }}
              >
                {testingAll ? <Spinner kind="busy" /> : <FlaskConical />}
                {isLlama ? 'Test loaded models' : 'Test all'} ({testable.length})
              </Button>
              {/* acts on what the filter shows: filter "gemini", hide those, then show the few you want */}
              {toHide.length > 0 && (
                <Button variant="outline" onClick={() => void setHidden(toHide, true)} title="Hidden models are not offered when you chat, and Auto skips them. They are not deleted.">
                  <EyeOff /> Hide {narrowed ? 'shown' : 'all'} ({toHide.length})
                </Button>
              )}
              {toShow.length > 0 && (
                <Button variant="outline" onClick={() => void setHidden(toShow, false)}>
                  <Eye /> Show {narrowed ? 'shown' : 'all'} hidden ({toShow.length})
                </Button>
              )}
              {narrowed && shown.length > 0 && (
                <Button
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  title="Take them off every list in this app, Auto included. The provider keeps them: bring them back under Removed models"
                  onClick={async () => {
                    const ok = await ask({ title: `Remove ${shown.length} model${shown.length === 1 ? '' : 's'}?`, description: 'They leave every list in this app, Auto included. The provider keeps them, and you can bring them back under Removed models at the bottom of this page.', confirm: 'Remove', destructive: true });
                    if (ok !== null) void setRemoved(shown.map((m) => m.id), true);
                  }}
                >
                  <Trash2 /> Remove shown ({shown.length})
                </Button>
              )}
              {(okCount > 0 || errCount > 0) && (
                <span className="text-sm text-muted-foreground">
                  <span className="text-emerald-600">{okCount} working</span> · <span className="text-destructive">{errCount} failed</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Show only">
              {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((k) => {
                const n = k === 'all' ? matched.length : matched.filter((m) => FILTERS[k][1](m, facts)).length;
                if (!n && k !== 'all' && only !== k) return null;
                return (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={only === k}
                    onClick={() => setOnly(k)}
                    className={cn('cursor-pointer rounded-full border px-2.5 py-0.5 text-xs transition-colors', only === k ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {FILTERS[k][0]} <span className="tabular-nums opacity-70">{n}</span>
                  </button>
                );
              })}
            </div>

            {modelsError && <p className="text-sm text-destructive">{modelsError}</p>}
            {modelsLoading && !models.length && <Spinner className="size-4 text-muted-foreground" />}
            <div ref={table} className="scroll-mt-4 rounded-lg border bg-card">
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
              {rows.map((m, i) => {
                const r = s.tests[testKey(s.providerId, m.id)];
                return (
                  <Fragment key={m.id}>
                  {/* hidden ones come last, under their own heading */}
                  {order.sunk.has(m.id) && !order.sunk.has(rows[i - 1]?.id) && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={10} className="bg-muted/60 py-1.5 pl-4 text-xs font-medium text-muted-foreground">
                        <EyeOff className="mr-1.5 inline size-3.5" /> Hidden: not offered when you chat, Auto skips them
                      </TableCell>
                    </TableRow>
                  )}
                  <TableRow className={cn(m.hidden && 'bg-muted/30 text-muted-foreground [&_img]:opacity-50')}>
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
                          <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400" title="Not offered when you chat, and Auto skips it">
                            <EyeOff /> hidden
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
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => void setRemoved([m.id], true)}
                          aria-label={`Remove ${m.id}`}
                          title="Remove from every list in this app, Auto included (the provider keeps it: bring it back under Removed models)"
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  </Fragment>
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
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, shown.length)} of {shown.length}
              </span>
              <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => goTo(page - 1)} aria-label="Previous models" title="Previous models">
                <ChevronLeft />
              </Button>
              <Button variant="outline" size="icon-sm" disabled={page >= pages - 1} onClick={() => goTo(page + 1)} aria-label="Next models" title="Next models">
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
            {!isLlama && <PriceList providerId={s.providerId} models={shown} filterKey={filterKey} />}
            {removed.length > 0 && (
              <details className="rounded-lg border bg-card px-4 py-2 text-sm">
                <summary className="cursor-pointer text-muted-foreground">
                  Removed models ({removed.length}): not listed anywhere in this app
                </summary>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => void setRemoved(removed, false)}>
                    <Undo2 /> Bring all back
                  </Button>
                  {removed.map((id) => (
                    <button key={id} onClick={() => void setRemoved([id], false)} title="Bring it back" className="flex cursor-pointer items-center gap-1 rounded-md bg-muted px-2 py-1 font-mono text-xs hover:bg-muted/60">
                      <Undo2 className="size-3" /> {id}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </div>
      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
      <LlamaLoadDialog target={loadCfg} onClose={() => setLoadCfg(null)} />
    </div>
  );
}
