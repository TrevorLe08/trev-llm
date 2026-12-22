import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, BookText, CircleCheck, CircleDashed, Globe, NotebookPen, PanelLeftClose, Plus, Quote, ScanSearch, StickyNote, X } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { addSources, createNote, prepareSummaries, removeSource, selectAllSources, selectSource } from '@/state/notebooks.ts';
import { AUTO } from '@/state/models.ts';
import { useStore } from '@/state/store.ts';
import { useCloudBlock, useDestination } from '@/state/privacy.ts';
import type { NotebookView } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ask } from '@/components/layout/AskDialog.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { sourceFilesOnly } from '@/components/notebooks/sources.ts';
import AddSources from '@/components/notebooks/AddSources.tsx';
import CiteDialog from '@/components/notebooks/CiteDialog.tsx';
import StudioByChat, { SummaryTokens } from '@/components/notebooks/StudioTokens.tsx';
import SummaryDialog from '@/components/notebooks/SummaryDialog.tsx';
import SourceView from '@/components/notebooks/SourceView.tsx';
import { Discover, SearchBox } from '@/components/notebooks/WebResearch.tsx';

const busy = (job?: { status: string }) => job?.status === 'queued' || job?.status === 'running';

// Left panel of a notebook: its sources and notes (tick what the chats read), and, in a chat, how full the context is
// and which skills and tools it used. Documents can be dropped anywhere on it.
export default function SourcesPanel({ v, conversationId, openNote, onOpenNote, onHide, onWide }: { v: NotebookView; conversationId?: string; openNote: string | null; onOpenNote: (id: string) => void; onHide?: () => void; onWide?: (wide: boolean) => void }) {
  const { notebook, sources } = v;
  const [adding, setAdding] = useState(false); // the add-sources dialog
  const [citing, setCiting] = useState(false); // BibTeX / APA export modal
  const [progress, setProgress] = useState(''); // "45%" while sending, "Reading 3/8" while the server reads them
  const picked = sources.filter((s) => s.selected);
  const all = sources.length > 0 && picked.length === sources.length;
  const [reading, setReading] = useState<{ id: string; name: string } | null>(null); // the source whose summaries are open
  const model = useStore((s) => s.model);
  const { provider, blocked } = useDestination();
  const offline = useCloudBlock(); // local-only mode: nothing is searched on the web
  const [discover, setDiscover] = useState(false); // the web research in full, in the panel's place
  const [viewing, setViewing] = useState<string | null>(null); // the source opened in the panel's place
  // sources above this are summarised (the server's MIN_SOURCE)
  const large = sources.filter((s) => !s.note && s.tokens > 8000);
  const ready = large.filter((s) => s.summary?.status === 'done' && !s.summary.stale);
  const making = large.some((s) => busy(s.summary));
  const missing = large.some((s) => s.selected && !busy(s.ocr) && !busy(s.summary) && !ready.includes(s));
  const embedding = useEmbedState(notebook.id, sources.length);
  const vectors = new Map(embedding.st?.model ? embedding.st.sources.map((x) => [x.id, x]) : []);

  const add = async (list: File[]) => {
    const ok = sourceFilesOnly(list);
    if (!ok.length) return;
    setProgress('0%');
    await addSources(notebook.id, ok, (done, sent) => setProgress(sent < 1 ? `${Math.floor(sent * 100)}%` : `Reading ${done}/${ok.length}`));
    setProgress('');
  };
  const { dragging, dropProps } = useFileDrop((list) => void add(list), true);
  const opened = sources.find((s) => s.id === viewing);
  const wide = (discover && !offline) || !!opened;
  useEffect(() => onWide?.(wide), [wide, onWide]); // the panel grows while a source or the web research is read in it
  if (discover && !offline) return <Discover notebookId={notebook.id} onBack={() => setDiscover(false)} />;
  if (opened) return <SourceView notebookId={notebook.id} source={opened} onBack={() => setViewing(null)} />;

  return (
    <div className={cn('relative flex min-h-full flex-col gap-4 rounded-xl border border-transparent p-4 transition-[box-shadow,border-color]', dragging && DROP_RING)} {...dropProps}>
      {dragging && <DropOverlay label="Drop files or folders to add as sources" className="rounded-xl" />}
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-medium">Sources</h2>
        <span className="text-xs text-muted-foreground">
          {picked.length}/{sources.length} used · {fmtTokens(picked.reduce((n, s) => n + s.tokens, 0))} tokens
        </span>
        {sources.length > 0 && (
          <Button variant="ghost" size="icon-xs" onClick={() => setCiting(true)} aria-label="Export citations (BibTeX / APA)" title="Export BibTeX / APA citations">
            <Quote />
          </Button>
        )}
        {onHide && (
          <Button variant="ghost" size="icon-xs" onClick={onHide} aria-label="Collapse the sources panel" title="Collapse the sources panel">
            <PanelLeftClose />
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => setAdding(true)} disabled={!!progress}>
          {progress ? <Spinner kind="busy" /> : <Plus />} {progress || 'Add sources'}
        </Button>
        <Button variant="outline" onClick={async () => { const id = await createNote(notebook.id); if (id) onOpenNote(id); }}>
          <NotebookPen /> Create note
        </Button>
      </div>
      <AddSources notebookId={notebook.id} open={adding} onOpenChange={setAdding} onFiles={(list) => void add(list)} />
      {citing && <CiteDialog open={citing} onOpenChange={setCiting} notebookName={notebook.name} sources={sources} />}
      {!offline && <SearchBox notebookId={notebook.id} onDiscover={() => setDiscover(true)} />}
      {sources.length ? (
        <div>
          <MeaningSearch {...embedding} notebookId={notebook.id} />
          <label className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
            <span className="flex-1">Select all sources</span>
            <Checkbox
              checked={all}
              onCheckedChange={(v) => void selectAllSources(notebook.id, v === true)}
              aria-label="Select all sources"
            />
          </label>
          <ul className="space-y-0.5">
            {sources.map((s) => {
              const o = s.ocr;
              const m = s.summary;
              const scanning = busy(o);
              const visionBusy = busy(o?.vision);
              const summing = busy(m);
              const poor = o?.status === 'done' ? o.low : 0;
              const tip =
                o?.status === 'error' ? o.error ?? 'Could not read this scan'
                : o?.vision?.status === 'error' ? o.vision.error ?? 'Vision OCR failed'
                : m?.status === 'error' ? m.error ?? 'Could not summarise this source'
                : poor ? `${poor} ${poor === 1 ? 'page was' : 'pages were'} read poorly (open to re-read with vision)`
                : m?.stale ? 'The summaries are out of date: the source changed since they were made'
                : undefined;
              return (
                <li key={s.id} className={cn('group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50', s.id === openNote && 'bg-accent')}>
                  {s.note ? <StickyNote className="size-4 shrink-0 text-amber-500" /> : s.url ? <Globe className="size-4 shrink-0 text-sky-500" aria-label="From the web" /> : <FileIcon name={s.name} className="size-4" />}
                  {s.note ? (
                    <button type="button" onClick={() => onOpenNote(s.id)} className={cn('min-w-0 flex-1 truncate text-left text-sm hover:underline', !s.selected && 'text-muted-foreground')} title={`Open note "${s.name}"`}>
                      {s.name}
                    </button>
                  ) : (
                    <button type="button" onClick={() => setViewing(s.id)} className={cn('min-w-0 flex-1 truncate text-left text-sm hover:underline', !s.selected && 'text-muted-foreground')} title={s.url ? `Open "${s.name}"
${s.url}` : `Open "${s.name}"`}>
                      {s.name}
                    </button>
                  )}
                  {s.abstractOnly && (
                    <span className="shrink-0 rounded bg-amber-500/10 px-1.5 text-[11px] text-amber-700 dark:text-amber-400" title="Only its abstract: the full text was not found openly">
                      Abstract only
                    </span>
                  )}
                  {vectors.has(s.id) && <EmbedMark v={vectors.get(s.id)!} model={embedding.st!.model!} />}
                  {m?.status === 'done' && !m.stale && (
                    <Button variant="ghost" size="icon-xs" aria-label={`Summaries of ${s.name}`} title="Read the summaries of this source" onClick={() => setReading({ id: s.id, name: s.name })}>
                      <BookText />
                    </Button>
                  )}
                  {/* the token count, which the delete button replaces while the row is hovered or the button focused */}
                  <div className="group/end grid shrink-0 justify-items-end [&>*]:col-start-1 [&>*]:row-start-1" title={tip}>
                    <span className={cn('pointer-events-none flex items-center gap-1 text-xs text-muted-foreground transition-opacity group-hover:opacity-0 group-has-focus-visible/end:opacity-0', (o?.status === 'error' || o?.vision?.status === 'error' || m?.status === 'error') && 'text-destructive')}>
                      {o && scanning ? (
                        <>
                          <Spinner kind="make" className="size-3" /> Reading scan {o.done}/{o.total}
                        </>
                      ) : visionBusy && o?.vision ? (
                        <>
                          <Spinner kind="make" className="size-3" /> Vision OCR {o.vision.done}/{o.vision.total}
                        </>
                      ) : o?.status === 'error' ? (
                        'Could not read'
                      ) : o?.vision?.status === 'error' ? (
                        'Vision OCR failed'
                      ) : m && summing ? (
                        <>
                          <Spinner kind="make" className="size-3" /> Summarizing {m.done}/{m.total}
                        </>
                      ) : m?.status === 'error' ? (
                        'Summaries failed'
                      ) : (
                        <>
                          {poor > 0 && <AlertTriangle className="size-3 text-amber-500" />}
                          {fmtTokens(s.tokens)}
                        </>
                      )}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                      aria-label={`Remove ${s.name}`}
                      title={s.note ? 'Delete note' : 'Remove source'}
                      onClick={async () => {
                        const ok = await ask({ title: s.note ? 'Delete note?' : 'Remove source?', description: s.note ? `"${s.name}" will be deleted permanently.` : `"${s.name}" leaves this notebook.`, confirm: s.note ? 'Delete' : 'Remove', destructive: true });
                        if (ok !== null) void removeSource(notebook.id, s.id);
                      }}
                    >
                      <X />
                    </Button>
                  </div>
                  <Checkbox checked={s.selected} onCheckedChange={(v) => void selectSource(notebook.id, s.id, v === true)} aria-label={`Use ${s.name} in chats`} />
                </li>
              );
            })}
          </ul>
          {large.length > 0 && (
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="flex-1">
                Summaries: {ready.length} of {large.length} large source{large.length === 1 ? '' : 's'} ready
              </span>
              {missing && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={making || model === AUTO}
                  title={model === AUTO ? 'Pick a model in the top bar: Auto cannot choose one for summaries' : making ? 'Summaries are being made' : 'Summarise the ticked large sources once, with the model in the top bar'}
                  onClick={() => void prepareSummaries(notebook.id, provider, blocked)}
                >
                  Prepare summaries
                </Button>
              )}
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Ticked sources and notes are what this notebook's chats read. Each question gets only the passages that match it; the AI can still search the rest.</p>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Add PDF, Word, PowerPoint, Excel or text files, or drop them here. Or write a note.</p>
      )}
      <div className="mt-2 border-t pt-4">
        {conversationId ? (
          <InfoPanel conversationId={conversationId} notebook />
        ) : (
          // outside a chat there is no window to show, but Studio's tokens are still the notebook's, by chat
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Context</h3>
            <StudioByChat notebookId={notebook.id} />
            <SummaryTokens sources={sources} />
          </section>
        )}
      </div>
      <SummaryDialog notebookId={notebook.id} source={reading} onClose={() => setReading(null)} />
    </div>
  );
}

interface SourceVectors {
  id: string;
  passages: number;
  embedded: number;
  indexed: boolean; // read and cut into passages yet
}
interface EmbedState {
  model: string | null; // the embedding model in use; null: none, notebooks search by words only
  passages: number;
  embedded: number;
  unindexed: number; // sources no question has read yet: their passages are not counted until then
  running: boolean;
  error: string;
  sources: SourceVectors[];
}

// How far this notebook's sources are embedded (server rag/embed.ts), asked again every 1.5 s while that runs.
function useEmbedState(notebookId: string, count: number) {
  const key = ['notebook-embedding', notebookId, count]; // a source added or removed: counted again
  const { data: st } = useQuery({
    queryKey: key,
    queryFn: () => api<EmbedState>(`/notebooks/${notebookId}/embedding`),
    refetchInterval: (q) => (q.state.data?.running ? 1500 : false),
  });
  return { st, qkey: key };
}

// One source's state beside its name: embedded (searchable by meaning), partly, or not yet (found by its words only).
function EmbedMark({ v, model }: { v: SourceVectors; model: string }) {
  const done = v.indexed && v.passages > 0 && v.embedded >= v.passages;
  const some = v.embedded > 0 && !done;
  const title = done
    ? `Embedded with ${model}: found by meaning and by words`
    : some
      ? `Partly embedded: ${v.embedded} of ${v.passages} passages. The rest are found by their words only`
      : 'Not embedded yet: found by its words only';
  const Icon = done ? CircleCheck : some ? ScanSearch : CircleDashed;
  return (
    <span className={cn('flex shrink-0 items-center gap-0.5 text-[0.6875rem] tabular-nums', done ? 'text-emerald-600 dark:text-emerald-400' : some ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground/60')} title={title} aria-label={title}>
      <Icon className="size-3.5" />
      {some && `${Math.round((100 * v.embedded) / v.passages)}%`}
    </span>
  );
}

// Search by meaning for this notebook alone: whether its sources are embedded, and a button to do it now rather than as
// questions reach them, without embedding every other notebook (the provider's Models tab does that).
function MeaningSearch({ st, qkey, notebookId }: { st?: EmbedState; qkey: unknown[]; notebookId: string }) {
  if (!st?.model) return null;
  const done = st.passages > 0 && st.embedded >= st.passages && !st.unindexed;
  const pct = st.passages ? Math.round((100 * st.embedded) / st.passages) : 0;
  const start = async () => {
    try {
      queryClient.setQueryData(qkey, await api<EmbedState>(`/notebooks/${notebookId}/embedding`, 'POST'));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  const ready = st.sources.filter((x) => x.indexed && x.passages > 0 && x.embedded >= x.passages).length;
  const state = done
    ? 'Embedded: searchable by meaning'
    : st.running
      ? `Embedding… ${pct}%`
      : ready
        ? `Embedded: ${ready} of ${st.sources.length} sources`
        : 'Not embedded yet';
  return (
    <div className={cn('mb-2 space-y-1.5 rounded-lg border px-3 py-2 text-xs', done ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-amber-500/30 bg-amber-500/5')}>
      {/* the button under the text, as wide as it: beside it, in the narrow Sources column, the text broke every two words */}
      <div className="flex items-start gap-2">
        {done ? (
          <CircleCheck className="mt-px size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : st.running ? (
          <Spinner kind="make" className="mt-px size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        ) : (
          <CircleDashed className="mt-px size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        )}
        <div className="min-w-0 flex-1" title={`Embedding model: ${st.model}`}>
          <p className={cn('font-medium', done ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>{state}</p>
          {!done && <p className="mt-0.5 leading-relaxed text-muted-foreground">Sources not embedded yet are searched by their words only.</p>}
          {!done && !st.running && (
            <Button variant="outline" size="sm" className="mt-2 h-7 w-full text-xs" onClick={() => void start()} title="Embed this notebook's sources now, not the other notebooks'">
              Embed this notebook
            </Button>
          )}
        </div>
      </div>
      {st.running && (
        <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Passages embedded">
          <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
      {st.error && !st.running && <p className="text-destructive">Last error: {st.error}</p>}
    </div>
  );
}
