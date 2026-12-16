import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Fragment, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeft, Cpu, Eye, EyeOff, MoreHorizontal, SlidersHorizontal, Star, FlaskConical, MessageSquare, RefreshCw, Search, Trash2, Undo2 } from 'lucide-react';
import { useStore, type TestResult } from '@/state/store.ts';
import { loadModel, reloadModelsNow, setModel, setModelIcon, setHidden, setRemoved, setProvider, starredFirst, toggleStar, testKey, testModel, testModels, unloadModel, useCurrentProvider, useModels } from '@/state/models.ts';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import { modelSettingsQuery, providersQuery, removedModelsQuery } from '@/api/queries.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import type { ModelInfo } from '@/types.ts';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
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
import VideoPanel from '@/components/models/VideoPanel.tsx';
import VoicePanel from '@/components/models/VoicePanel.tsx';
import OcrModelPanel from '@/components/models/OcrModelPanel.tsx';
import TitlePanel from '@/components/models/TitlePanel.tsx';
import DecisionPanel from '@/components/models/DecisionPanel.tsx';
import AgentModelsPanel from '@/components/models/AgentModelsPanel.tsx';
import PriceEditor from '@/components/models/PriceEditor.tsx';
import RolesOverview, { useConfiguredRolesCount } from '@/components/models/RolesOverview.tsx';
import Pager from '@/components/ui/pager.tsx';
import { modelLabel } from '@/lib/model-name.ts';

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

// Specialized role views (opened from the Roles overview grid or the quick pill bar inside a role).
const ROLES = [
  ['embedding', 'Embedding', 'Semantic search & reranking for notebooks.'],
  ['image', 'Image', 'Image generation and editing for chats, Trevs and agents.'],
  ['video', 'Video', 'Short video clips for chats, Trevs and agents.'],
  ['voice', 'Voice', 'Speech models that read notebook podcasts aloud.'],
  ['ocr', 'Vision OCR', 'Dedicated vision model for re-reading low-confidence scanned pages (defaults to chat model).'],
  ['title', 'Title', 'Automatic chat naming after the first exchange.'],
  ['decision', 'Decision', 'Auto routing, notebook retries, risky commands & secret checks.'],
  ['agent', 'Agent', 'Dedicated models for Agent planning rounds and subagents.'],
] as const;
type RoleTab = (typeof ROLES)[number][0];

export default function ModelsPage() {
  const s = useStore(useShallow((st) => ({ providerId: st.providerId, tests: st.tests })));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const roleTab = ROLES.find(([id]) => id === rawTab)?.[0];
  const tab: '' | 'roles' | RoleTab = roleTab ?? (rawTab === 'roles' ? 'roles' : '');
  const rolesMode = tab !== '';
  const { configured, total } = useConfiguredRolesCount();

  const [q, setQ] = useState('');
  const [only, setOnly] = useState<keyof typeof FILTERS>('all');
  const [testingAll, setTestingAll] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const { data: settings = [] } = useQuery(modelSettingsQuery);
  const { data: providers = [] } = useQuery(providersQuery);
  const { models: listed, error: modelsError, loading: modelsLoading } = useModels();
  const models = listed.filter((m) => m.type !== 'embedding'); // they only search notebooks: the Embedding role
  const provider = useCurrentProvider();
  const isLlama = provider?.kind === 'llamacpp';
  const [loadCfg, setLoadCfg] = useState<LoadTarget | null>(null);
  const progress = useLlamaProgress(isLlama);
  const { data: removed = [] } = useQuery(removedModelsQuery(s.providerId));

  // Starred first, hidden models sunk to the bottom (the ones you chat with stay together at the top). Sorted when the list arrives or changes, not each time a model is
  // starred, hidden or removed: the rows stay where they are while you go down the list clicking. Another provider, or a
  // model the order has not seen (a new one listed, one brought back), sorts again.
  const [order, setOrder] = useState({ providerId: '', rank: new Map<string, number>(), sunk: new Set<string>() });
  if (models.length && (order.providerId !== s.providerId || models.some((m) => !order.rank.has(m.id)))) {
    const sorted = starredFirst(models).sort((a, b) => +!!a.hidden - +!!b.hidden);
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

  const activeRoleMeta = roleTab ? ROLES.find(([id]) => id === roleTab) : undefined;
  const subtitle = activeRoleMeta
    ? activeRoleMeta[2]
    : tab === 'roles'
      ? 'Specialized models assigned to search, pictures, voices, titles, Auto and Agent.'
      : 'Chat and writing models: star, test, price, configure and load local ones.';

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{activeRoleMeta ? `Models · ${activeRoleMeta[1]}` : 'Models'}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
          <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Models view">
            <button
              type="button"
              role="tab"
              aria-selected={!rolesMode}
              onClick={() => setParams({}, { replace: true })}
              className={cn('cursor-pointer rounded-md px-3.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors', !rolesMode && 'bg-background text-foreground shadow-sm')}
            >
              Chat models
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rolesMode}
              onClick={() => setParams({ tab: 'roles' }, { replace: true })}
              className={cn('flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors', rolesMode && 'bg-background text-foreground shadow-sm')}
            >
              Roles
              <span className="rounded-full bg-muted-foreground/15 px-1.5 py-0.2 text-[11px] tabular-nums">
                {configured}/{total}
              </span>
            </button>
          </div>
        </div>

        {roleTab && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setParams({ tab: 'roles' }, { replace: true })}>
              <ArrowLeft /> All roles
            </Button>
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Role">
              {ROLES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={roleTab === id}
                  onClick={() => setParams({ tab: id }, { replace: true })}
                  className={cn('filter-pill cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors', roleTab === id ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground/80 hover:text-foreground')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'roles' ? (
          <RolesOverview
            onOpen={(nextTab, opts) => {
              const search = opts?.role ? `?tab=${nextTab}&role=${opts.role}` : `?tab=${nextTab}`;
              navigate({ pathname: '/models', search, hash: opts?.hash ? `#${opts.hash}` : '' }, { replace: true });
            }}
          />
        ) : tab === 'agent' ? (
          <AgentModelsPanel />
        ) : tab === 'title' ? (
          <TitlePanel />
        ) : tab === 'decision' ? (
          <DecisionPanel />
        ) : tab === 'voice' ? (
          <VoicePanel />
        ) : tab === 'ocr' ? (
          <OcrModelPanel />
        ) : tab === 'image' ? (
          <ImagePanel />
        ) : tab === 'video' ? (
          <VideoPanel />
        ) : tab === 'embedding' ? (
          <EmbeddingPanel />
        ) : (
          <>
            {isLlama && <LlamaPanel onDefaults={() => setLoadCfg({ model: '*', title: 'Default load settings for all llama.cpp models' })} />}

            <div ref={table} className="scroll-mt-4 overflow-hidden rounded-xl border bg-card shadow-xs">
              <div className="space-y-2.5 border-b bg-muted/20 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={s.providerId} onValueChange={(v) => void setProvider(v)}>
                    <SelectTrigger className="w-48" aria-label="Provider">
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
                  <Button variant="outline" size="icon" onClick={() => void reloadModelsNow()} aria-label="Reload the model list" title="Reload the model list">
                    <RefreshCw />
                  </Button>
                  {s.providerId && (
                    <Button variant="outline" size="sm" asChild title="Connection, guardrails & model catalog">
                      <Link to={`/settings/providers/${s.providerId}`}>Provider</Link>
                    </Button>
                  )}
                  <div className="relative w-64 sm:w-72">
                    <Search className="pointer-events-none z-10 absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-8" placeholder="Filter: words to match, -word to leave out…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter models" title="Every word must appear in the model's name, in any order; -word leaves those out" />
                  </div>
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => setConfig({ providerId: '*', model: '*', title: 'Defaults for all models', llama: true })} title="The system prompt and parameters every model starts from">
                      <SlidersHorizontal /> Defaults
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={testingAll || !testable.length}
                      onClick={async () => {
                        setTestingAll(true);
                        await testModels(testable);
                        setTestingAll(false);
                      }}
                    >
                      {testingAll ? <Spinner kind="busy" /> : <FlaskConical />}
                      {isLlama ? 'Test loaded' : 'Test all'} ({testable.length})
                    </Button>
                    {/* acts on what the filter shows: filter "gemini", hide those, then show the few you want */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="icon-sm" aria-label={`More for the ${shown.length} models shown`} title={`More for the ${shown.length} models shown`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={!toHide.length} onSelect={() => void setHidden(toHide, true)} title="Hidden models are not offered when you chat, and Auto skips them. They are not deleted.">
                          <EyeOff /> Hide {narrowed ? 'shown' : 'all'} ({toHide.length})
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!toShow.length} onSelect={() => void setHidden(toShow, false)}>
                          <Eye /> Show {narrowed ? 'shown' : 'all'} hidden ({toShow.length})
                        </DropdownMenuItem>
                        {narrowed && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              disabled={!shown.length}
                              onSelect={async () => {
                                const ok = await ask({ title: `Remove ${shown.length} model${shown.length === 1 ? '' : 's'}?`, description: 'They leave every list in this app, Auto included. The provider keeps them, and you can bring them back under Removed models at the bottom of this page.', confirm: 'Remove', destructive: true });
                                if (ok !== null) void setRemoved(shown.map((m) => m.id), true);
                              }}
                            >
                              <Trash2 /> Remove shown ({shown.length})
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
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
                          className={cn('filter-pill cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors', only === k ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground/80 hover:text-foreground')}
                        >
                          {FILTERS[k][0]} <span className="tabular-nums opacity-80">{n}</span>
                        </button>
                      );
                    })}
                  </div>
                  {(okCount > 0 || errCount > 0) && (
                    <span className="text-xs text-muted-foreground">
                      <span className="text-emerald-600">{okCount} working</span> · <span className="text-destructive">{errCount} failed</span>
                    </span>
                  )}
                </div>

                {modelsError && <p className="text-sm text-destructive">{modelsError}</p>}
                {modelsLoading && !models.length && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Spinner className="size-3.5" /> Loading models…
                  </div>
                )}
              </div>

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
                    <TableHead className="text-right">Context</TableHead>
                    {!isLlama && (
                      <TableHead className="text-right" title="USD per 1M tokens, input / output">
                        Price in / out
                      </TableHead>
                    )}
                    {isLlama && <TableHead>Status</TableHead>}
                    <TableHead>Test</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((m, i) => {
                    const r = s.tests[testKey(s.providerId, m.id)];
                    const label = modelLabel(m.id, m.name);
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
                        <TableRow className={cn('group', m.hidden && 'text-muted-foreground [&_img]:opacity-50')}>
                          <TableCell className="pl-4">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => void toggleStar(m.id, !m.starred)}
                                aria-pressed={!!m.starred}
                                aria-label={m.starred ? `Unstar ${m.id}` : `Star ${m.id}`}
                                title={m.starred ? 'Unstar' : 'Star: moves to the top of the list, Auto prefers it'}
                                className={cn(
                                  '-ml-1 cursor-pointer rounded p-0.5 text-muted-foreground/60 hover:text-amber-500 focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                                  !m.starred && 'opacity-0 group-hover:opacity-100',
                                )}
                              >
                                <Star className={cn('size-4', m.starred && 'fill-amber-400 text-amber-400')} />
                              </button>
                              <IconPicker name={m.id} icon={m.icon} guess={iconFor(m.id)} onPick={(icon) => void setModelIcon(m.id, icon)} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 font-medium">
                                  {label}
                                  {m.vision && <Eye className="size-3.5 text-emerald-600" aria-label="Vision" />}
                                  {facts.customized.has(m.id) && <span className="size-1.5 rounded-full bg-primary" title="Has its own settings" aria-label="Customized" />}
                                  <ModelErrorBadge error={m.error} />
                                </div>
                                {label !== m.id && <div className="truncate text-xs text-muted-foreground">{m.id}</div>}
                              </div>
                            </div>
                          </TableCell>
                          {isLlama && (
                            <>
                              <TableCell>{m.quant ?? ''}</TableCell>
                              <TableCell className="text-right tabular-nums">{formatBytes(m.sizeBytes)}</TableCell>
                            </>
                          )}
                          <TableCell className="text-right tabular-nums">{m.maxContext ? m.maxContext.toLocaleString() : ''}</TableCell>
                          {!isLlama && (
                            <TableCell className="text-right">
                              <PriceEditor providerId={s.providerId} model={m.id} listed={m.price} className="-mr-1.5" />
                            </TableCell>
                          )}
                          {isLlama && (
                            <TableCell>
                              <LlamaState m={m} pct={progress[m.id]} />
                            </TableCell>
                          )}
                          <TableCell className="whitespace-normal">
                            <TestStatus r={r} model={m.id} />
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-end gap-1">
                              {isLlama &&
                                (m.loaded.length ? (
                                  <Button variant="outline" size="sm" onClick={() => void unloadModel(m.id)}>
                                    Unload
                                  </Button>
                                ) : (
                                  <Button variant="outline" size="sm" disabled={m.state === 'loading' || m.state === 'downloading'} onClick={() => void loadModel({ model: m.id })}>
                                    Load
                                  </Button>
                                ))}
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" aria-label={`More for ${m.id}`}>
                                    <MoreHorizontal />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onSelect={() => {
                                      setModel(m.id);
                                      navigate('/');
                                    }}
                                  >
                                    <MessageSquare /> Chat with it
                                  </DropdownMenuItem>
                                  <DropdownMenuItem disabled={r?.status === 'busy'} onSelect={() => void testModel(m.id)}>
                                    <FlaskConical /> Test
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => setConfig({ providerId: s.providerId, model: m.id, title: `Settings: ${label}`, llama: isLlama })}>
                                    <SlidersHorizontal /> Settings
                                  </DropdownMenuItem>
                                  {isLlama && (
                                    <DropdownMenuItem onSelect={() => setLoadCfg({ model: m.id, title: `Load settings: ${m.id}`, maxContext: m.maxContext })}>
                                      <Cpu /> Load settings
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onSelect={() => void setHidden([m.id], !m.hidden)}>
                                    {m.hidden ? <Eye /> : <EyeOff />} {m.hidden ? 'Show in the model list' : 'Hide from the model list'}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem variant="destructive" onSelect={() => void setRemoved([m.id], true)}>
                                    <Trash2 /> Remove from this app
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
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
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {page * PAGE + 1}–{Math.min((page + 1) * PAGE, shown.length)} of {shown.length}
                  </span>
                  <Pager page={page} pages={pages} onPage={goTo} label="Model pages" prevLabel="Previous models" nextLabel="Next models" />
                </div>
              )}
            </div>
            {removed.length > 0 && (
              <details className="rounded-xl border bg-card px-4 py-2.5 text-sm shadow-xs">
                <summary className="cursor-pointer text-muted-foreground">Removed models ({removed.length}): not listed anywhere in this app</summary>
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
