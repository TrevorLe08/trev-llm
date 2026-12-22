import { Fragment, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Cpu, Download, Eye, EyeOff, FlaskConical, MessageSquare, MoreHorizontal, Plus, RefreshCw, Search, SlidersHorizontal, Star, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { useLlamaProgress } from '@/api/llama.ts';
import { modelSettingsQuery, reloadModels } from '@/api/queries.ts';
import { loadModel, setHidden, setModel, setModelIcon, setProvider, setRemoved, starredFirst, testKey, testModel, testModels, toggleStar, unloadModel } from '@/state/models.ts';
import { guard, useStore, type TestResult } from '@/state/store.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import LlamaLoadDialog, { type LoadTarget } from '@/components/models/LlamaLoadDialog.tsx';
import LlamaPanel from '@/components/models/LlamaPanel.tsx';
import LlamaState from '@/components/models/LlamaState.tsx';
import ModelConfigDialog, { type ConfigTarget } from '@/components/models/ModelConfig.tsx';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import PriceEditor from '@/components/models/PriceEditor.tsx';
import TestStatus from '@/components/models/TestStatus.tsx';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FilterTag } from '@/components/ui/filter-tag.tsx';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Pager from '@/components/ui/pager.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { iconFor } from '@/lib/model-icons.ts';
import { modelLabel } from '@/lib/model-name.ts';
import { cycleTag, fitsTags, type TagStates } from '@/lib/tag-filter.ts';
import { cn, formatBytes } from '@/lib/utils';
import type { ModelInfo, Provider } from '@/types.ts';

const PAGE = 20; // models per page of the table
type Facts = { tests: Record<string, TestResult>; providerId: string; customized: Set<string> };
// The filter tags above the table, each with what it holds for; they combine (Vision and Free, not Hidden).
const FILTERS = {
  starred: ['Starred', (m) => !!m.starred],
  hidden: ['Hidden', (m) => !!m.hidden],
  vision: ['Vision', (m) => !!m.vision],
  free: ['Free', (m) => /(^|[:/_-])free\b/i.test(m.id) || (m.price?.input === 0 && m.price.output === 0)],
  customized: ['Customized', (m, f) => f.customized.has(m.id)],
  added: ['Added by hand', (m) => !!m.custom],
  failed: ['Failed', (m, f) => !!m.error || f.tests[testKey(f.providerId, m.id)]?.status === 'error'],
} satisfies Record<string, [string, (m: ModelInfo, f: Facts) => boolean]>;
type FilterKey = keyof typeof FILTERS;
const FILTER_KEYS = Object.keys(FILTERS) as FilterKey[];


// The Models tab of a provider's page: everything about its models (star, icon, price, test, settings, hide, remove, add;
// llama.cpp: folders, GPU, load). It never changes the provider the chat box is on.
export default function ProviderModels({ provider, models, removed, error, loading, refreshCatalog }: { provider: Provider; models: ModelInfo[]; removed: string[]; error: Error | null; loading: boolean; refreshCatalog: () => void }) {
  const navigate = useNavigate();
  const tests = useStore((s) => s.tests);
  const isLlama = provider.kind === 'llamacpp';
  const progress = useLlamaProgress(isLlama);
  const { data: settings = [] } = useQuery(modelSettingsQuery);
  const [q, setQ] = useState('');
  const [tags, setTags] = useState<TagStates>({});
  const tagged = Object.keys(tags).length > 0;
  const [wantRemoved, setShowRemoved] = useState(false);
  const showRemoved = wantRemoved && removed.length > 0;
  const [testingAll, setTestingAll] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const [loadCfg, setLoadCfg] = useState<LoadTarget | null>(null);
  const [importing, setImporting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [customId, setCustomId] = useState('');
  const [customName, setCustomName] = useState('');
  const [addingCustom, setAddingCustom] = useState(false);

  const importAll = async () => {
    setImporting(true);
    const res = await guard(() => api<{ ok: boolean; restoredRemoved: number; unhidden: number }>(`/providers/${provider.id}/import-all`, 'POST'));
    setImporting(false);
    if (!res) return;
    refreshCatalog();
    toast.success(`Imported all models (${res.restoredRemoved} restored, ${res.unhidden} unhidden)`);
  };

  const addCustomModel = async (e: FormEvent) => {
    e.preventDefault();
    const id = customId.trim();
    if (!id) return;
    setAddingCustom(true);
    const ok = await guard(() =>
      api(`/providers/${provider.id}/custom-models`, 'POST', {
        model: id,
        ...(customName.trim() && { name: customName.trim() }),
      }),
    );
    setAddingCustom(false);
    if (!ok) return;
    setCustomId('');
    setCustomName('');
    setAddOpen(false);
    refreshCatalog();
    toast.success(`Added ${id}`);
  };

  const deleteCustomModel = async (model: string) => {
    const ok = await guard(() => api(`/providers/${provider.id}/custom-models`, 'DELETE', { model }));
    if (ok) refreshCatalog();
  };

  // Starred first, hidden models sunk to the bottom (the ones you chat with stay together at the top). Sorted when the list arrives or changes, not each time a model is
  // starred, hidden or removed: the rows stay where they are while you go down the list clicking. Another provider, or a
  // model the order has not seen (a new one listed, one brought back), sorts again.
  const [order, setOrder] = useState({ providerId: '', rank: new Map<string, number>(), sunk: new Set<string>() });
  if (models.length && (order.providerId !== provider.id || models.some((m) => !order.rank.has(m.id)))) {
    const sorted = starredFirst(models).sort((a, b) => +!!a.hidden - +!!b.hidden);
    setOrder({ providerId: provider.id, rank: new Map(sorted.map((m, i) => [m.id, i])), sunk: new Set(models.filter((m) => m.hidden).map((m) => m.id)) });
  }
  // The filter: every word somewhere in the id or name, in any order ("gemini flash"); "-word" leaves those out
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((w) => (w.startsWith('-') && w.length > 1 ? !text.toLowerCase().includes(w.slice(1)) : text.toLowerCase().includes(w)));
  const matched = [...models].sort((a, b) => (order.rank.get(a.id) ?? 0) - (order.rank.get(b.id) ?? 0)).filter((m) => matches(`${m.id} ${m.name ?? ''}`));
  const facts = { tests: tests, providerId: provider.id, customized: new Set(settings.filter((x) => x.providerId === provider.id).map((x) => x.model)) };
  const shown = showRemoved ? [] : matched.filter((m) => fitsTags(tags, (k) => FILTERS[k as FilterKey][1](m, facts)));
  const narrowed = words.length > 0 || tagged; // the bulk buttons act on what is shown (every page)
  // PAGE rows at a time, so a router listing hundreds stays quick; another filter starts again at the first page, hiding or
  // removing a model keeps the page (the last one if it ran out)
  const filterKey = `${provider.id}\n${q}\n${JSON.stringify(tags)}`;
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
  const results = shown.map((m) => tests[testKey(provider.id, m.id)]);
  const okCount = results.filter((r) => r?.status === 'ok').length;
  const errCount = results.filter((r) => r?.status === 'error').length;


  return (
    <>
      {isLlama && <LlamaPanel onDefaults={() => setLoadCfg({ model: '*', title: 'Default load settings for all llama.cpp models' })} />}

      <div ref={table} className="scroll-mt-4 overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="space-y-2.5 border-b bg-muted/20 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64 sm:w-72">
              <Search className="pointer-events-none z-10 absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Filter: words to match, -word to leave out…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter models" title="Every word must appear in the model's name, in any order; -word leaves those out" />
            </div>
            <Button variant="outline" size="icon" onClick={() => void guard(() => reloadModels(provider.id))} disabled={loading} aria-label="Reload the model list" title="Reload the model list">
              <RefreshCw className={cn(loading && 'animate-spin')} />
            </Button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={testingAll || !testable.length}
                onClick={async () => {
                  setTestingAll(true);
                  await testModels(testable, provider.id);
                  setTestingAll(false);
                }}
              >
                {testingAll ? <Spinner kind="busy" /> : <FlaskConical />}
                {isLlama ? 'Test loaded' : 'Test all'} ({testable.length})
              </Button>
              {!isLlama && (
                <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
                  <Plus /> Add model
                </Button>
              )}
              {/* acts on what the filter shows: filter "gemini", hide those, then show the few you want */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-sm" aria-label="More for this list" title="More for this list">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setConfig({ providerId: '*', model: '*', title: 'Defaults for all models', llama: true })} title="The system prompt and parameters every model of every provider starts from">
                    <SlidersHorizontal /> Defaults for all models
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={importing || (!removed.length && !models.some((m) => m.hidden))} onSelect={() => void importAll()} title="Brings back every removed model and shows the hidden ones">
                    <Download /> Import all
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={!toHide.length} onSelect={() => void setHidden(toHide, true, provider.id)} title="Hidden models are not offered when you chat, and Auto skips them. They are not deleted.">
                    <EyeOff /> Hide {narrowed ? 'shown' : 'all'} ({toHide.length})
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!toShow.length} onSelect={() => void setHidden(toShow, false, provider.id)}>
                    <Eye /> Show {narrowed ? 'shown' : 'all'} hidden ({toShow.length})
                  </DropdownMenuItem>
                  {narrowed && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={!shown.length}
                        onSelect={async () => {
                          const ok = await ask({ title: `Remove ${shown.length} model${shown.length === 1 ? '' : 's'}?`, description: 'They leave every list in this app, Auto included. The provider keeps them, and you can bring them back with the Removed button or Import all.', confirm: 'Remove', destructive: true });
                          if (ok !== null) void setRemoved(shown.map((m) => m.id), true, provider.id);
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
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters: click to include, again to exclude, once more to clear">
              <button type="button" aria-pressed={!showRemoved && !tagged} onClick={() => (setTags({}), setShowRemoved(false))} className={cn('filter-pill cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors', !showRemoved && !tagged ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground/80 hover:text-foreground')}>
                All <span className="tabular-nums opacity-80">{matched.length}</span>
              </button>
              {FILTER_KEYS.map((k) => {
                const n = matched.filter((m) => FILTERS[k][1](m, facts)).length;
                if (!n && !tags[k]) return null;
                return (
                  <FilterTag key={k} s={showRemoved ? undefined : tags[k]} onClick={() => (setTags(showRemoved ? { [k]: 'in' } : cycleTag(tags, k)), setShowRemoved(false))}>
                    {FILTERS[k][0]} <span className="tabular-nums opacity-80">{n}</span>
                  </FilterTag>
                );
              })}
              {removed.length > 0 && (
                <button type="button" aria-pressed={showRemoved} onClick={() => setShowRemoved(true)} className={cn('filter-pill cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors', showRemoved ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground/80 hover:text-foreground')}>
                  Removed <span className="tabular-nums opacity-80">{removed.length}</span>
                </button>
              )}
              {tagged && !showRemoved && (
                <span className="ml-1 text-xs text-muted-foreground tabular-nums" role="status">
                  {shown.length} of {matched.length} shown
                </span>
              )}
            </div>
              {(okCount > 0 || errCount > 0) && (
              <span className="text-xs text-muted-foreground">
                <span className="text-emerald-600">{okCount} working</span> · <span className="text-destructive">{errCount} failed</span>
              </span>
            )}
          </div>

          {error && <p className="text-sm text-destructive">{error.message}</p>}
          {loading && !models.length && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Spinner className="size-3.5" /> Loading models…
            </div>
          )}
        </div>

        {showRemoved ? (
          <div className="divide-y">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-muted-foreground">
              Not listed anywhere in this app; the provider keeps them.
              <Button variant="outline" size="sm" onClick={() => void setRemoved(removed, false, provider.id)}>
                <Undo2 /> Bring all back
              </Button>
            </div>
            {removed.filter(matches).map((id) => (
              <div key={id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="min-w-0 truncate font-mono text-xs">{id}</span>
                <Button variant="outline" size="sm" onClick={() => void setRemoved([id], false, provider.id)}>
                  <Undo2 /> Restore
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <>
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
              const r = tests[testKey(provider.id, m.id)];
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
                          onClick={() => void toggleStar(m.id, !m.starred, provider.id)}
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
                        <IconPicker name={m.id} icon={m.icon} guess={iconFor(m.id)} onPick={(icon) => void setModelIcon(m.id, icon, provider.id)} />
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
                        <PriceEditor providerId={provider.id} model={m.id} listed={m.price} className="-mr-1.5" />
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
                            <Button variant="outline" size="sm" onClick={() => void unloadModel(m.id, provider.id)}>
                              Unload
                            </Button>
                          ) : (
                            <Button variant="outline" size="sm" disabled={m.state === 'loading' || m.state === 'downloading'} onClick={() => void loadModel({ model: m.id }, provider.id)}>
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
                              disabled={m.type === 'embedding'}
                              onSelect={() => {
                                setProvider(provider.id);
                                setModel(m.id);
                                navigate('/');
                              }}
                            >
                              <MessageSquare /> Chat with it
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={r?.status === 'busy' || m.type === 'embedding'} onSelect={() => void testModel(m.id, provider.id)}>
                              <FlaskConical /> Test
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setConfig({ providerId: provider.id, model: m.id, title: `Settings: ${label}`, llama: isLlama })}>
                              <SlidersHorizontal /> Settings
                            </DropdownMenuItem>
                            {isLlama && (
                              <DropdownMenuItem onSelect={() => setLoadCfg({ model: m.id, title: `Load settings: ${m.id}`, maxContext: m.maxContext })}>
                                <Cpu /> Load settings
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => void setHidden([m.id], !m.hidden, provider.id)}>
                              {m.hidden ? <Eye /> : <EyeOff />} {m.hidden ? 'Show in the model list' : 'Hide from the model list'}
                            </DropdownMenuItem>
                            <DropdownMenuItem variant="destructive" onSelect={() => void (m.custom ? deleteCustomModel(m.id) : setRemoved([m.id], true, provider.id))}>
                              <Trash2 /> {m.custom ? 'Delete (added by hand)' : 'Remove from this app'}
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
          </>
        )}
      </div>

      <Dialog open={addOpen} onOpenChange={(o) => !addingCustom && setAddOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add custom model</DialogTitle>
            <DialogDescription>Add a model ID directly to {provider.name} even if it is missing from the upstream catalog.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void addCustomModel(e)} className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor="custom-model-id">Model ID</Label>
              <Input
                id="custom-model-id"
                autoFocus
                value={customId}
                onChange={(e) => setCustomId(e.target.value)}
                placeholder="e.g. gpt-5-mini or vendor/model"
                className="font-mono text-xs"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="custom-model-name">Display name (optional)</Label>
              <Input
                id="custom-model-name"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Friendly label shown in pickers"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAddOpen(false)} disabled={addingCustom}>
                Cancel
              </Button>
              <Button type="submit" disabled={!customId.trim() || addingCustom}>
                {addingCustom && <Spinner kind="busy" />} Add model
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
      <LlamaLoadDialog target={loadCfg} onClose={() => setLoadCfg(null)} />
    </>
  );
}
