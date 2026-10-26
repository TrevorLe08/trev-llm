import { useRef, useState } from 'react';
import { AlertTriangle, BookText, Loader2, NotebookPen, PanelLeftClose, Plus, StickyNote, X } from 'lucide-react';
import { addSources, createNote, prepareSummaries, removeSource, selectAllSources, selectSource } from '@/state/notebooks.ts';
import { AUTO } from '@/state/models.ts';
import { useStore } from '@/state/store.ts';
import { useDestination } from '@/state/privacy.ts';
import type { NotebookView } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ask } from '@/components/layout/AskDialog.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { SOURCE_ACCEPT, sourceFilesOnly } from '@/components/notebooks/sources.ts';
import StudioByChat, { SummaryTokens } from '@/components/notebooks/StudioTokens.tsx';
import SummaryDialog from '@/components/notebooks/SummaryDialog.tsx';

const busy = (job?: { status: string }) => job?.status === 'queued' || job?.status === 'running';

// Left panel of a notebook: its sources and notes (tick what the chats read), and, in a chat, how full the context is
// and which skills and tools it used. Documents can be dropped anywhere on it.
export default function SourcesPanel({ v, conversationId, openNote, onOpenNote, onHide }: { v: NotebookView; conversationId?: string; openNote: string | null; onOpenNote: (id: string) => void; onHide: () => void }) {
  const { notebook, sources } = v;
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState(''); // "3/8" while uploading
  const picked = sources.filter((s) => s.selected);
  const all = sources.length > 0 && picked.length === sources.length;
  const [reading, setReading] = useState<{ id: string; name: string } | null>(null); // the source whose summaries are open
  const model = useStore((s) => s.model);
  const { provider, blocked } = useDestination();
  // sources above this are summarised (the server's MIN_SOURCE)
  const large = sources.filter((s) => !s.note && s.tokens > 8000);
  const ready = large.filter((s) => s.summary?.status === 'done' && !s.summary.stale);
  const making = large.some((s) => busy(s.summary));
  const missing = large.some((s) => s.selected && !busy(s.ocr) && !busy(s.summary) && !ready.includes(s));

  const add = async (list: File[]) => {
    const ok = sourceFilesOnly(list);
    if (!ok.length) return;
    setProgress(`0/${ok.length}`);
    await addSources(notebook.id, ok, (done) => setProgress(`${done}/${ok.length}`));
    setProgress('');
  };
  const { dragging, dropProps } = useFileDrop((list) => void add(list));

  return (
    <div className={cn('relative flex min-h-full flex-col gap-4 rounded-xl border border-transparent p-4 transition-[box-shadow,border-color]', dragging && DROP_RING)} {...dropProps}>
      {dragging && <DropOverlay label="Drop documents to add them as sources" className="rounded-xl" />}
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-medium">Sources</h2>
        <span className="text-xs text-muted-foreground">
          {picked.length}/{sources.length} used · {fmtTokens(picked.reduce((n, s) => n + s.tokens, 0))} tokens
        </span>
        <Button variant="ghost" size="icon-xs" onClick={onHide} aria-label="Collapse the sources panel" title="Collapse the sources panel">
          <PanelLeftClose />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => input.current?.click()} disabled={!!progress}>
          {progress ? <Loader2 className="animate-spin" /> : <Plus />} {progress || 'Add sources'}
        </Button>
        <Button variant="outline" onClick={async () => { const id = await createNote(notebook.id); if (id) onOpenNote(id); }}>
          <NotebookPen /> Create note
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={SOURCE_ACCEPT}
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      {sources.length ? (
        <div>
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
              const summing = busy(m);
              const poor = o?.status === 'done' ? o.low : 0;
              const tip =
                o?.status === 'error' ? o.error ?? 'Could not read this scan'
                : m?.status === 'error' ? m.error ?? 'Could not summarise this source'
                : poor ? `${poor} ${poor === 1 ? 'page was' : 'pages were'} read poorly`
                : m?.stale ? 'The summaries are out of date: the source changed since they were made'
                : undefined;
              return (
                <li key={s.id} className={cn('group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50', s.id === openNote && 'bg-accent')}>
                  {s.note ? <StickyNote className="size-4 shrink-0 text-amber-500" /> : <FileIcon name={s.name} className="size-4" />}
                  {s.note ? (
                    <button type="button" onClick={() => onOpenNote(s.id)} className={cn('min-w-0 flex-1 truncate text-left text-sm hover:underline', !s.selected && 'text-muted-foreground')} title={`Open note "${s.name}"`}>
                      {s.name}
                    </button>
                  ) : (
                    <span className={cn('min-w-0 flex-1 truncate text-sm', !s.selected && 'text-muted-foreground')} title={s.name}>
                      {s.name}
                    </span>
                  )}
                  {m?.status === 'done' && !m.stale && (
                    <Button variant="ghost" size="icon-xs" aria-label={`Summaries of ${s.name}`} title="Read the summaries of this source" onClick={() => setReading({ id: s.id, name: s.name })}>
                      <BookText />
                    </Button>
                  )}
                  {/* the token count, which the delete button replaces while the row is hovered or the button focused */}
                  <div className="group/end grid shrink-0 justify-items-end [&>*]:col-start-1 [&>*]:row-start-1" title={tip}>
                    <span className={cn('pointer-events-none flex items-center gap-1 text-xs text-muted-foreground transition-opacity group-hover:opacity-0 group-has-focus-visible/end:opacity-0', (o?.status === 'error' || m?.status === 'error') && 'text-destructive')}>
                      {o && scanning ? (
                        <>
                          <Loader2 className="size-3 animate-spin" /> Reading scan {o.done}/{o.total}
                        </>
                      ) : o?.status === 'error' ? (
                        'Could not read'
                      ) : m && summing ? (
                        <>
                          <Loader2 className="size-3 animate-spin" /> Summarizing {m.done}/{m.total}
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
