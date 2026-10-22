import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CircleHelp, FileText, GraduationCap, Layers, ListChecks, Loader2, MessageSquare, Table2, X, type LucideIcon } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient, studioQuery } from '@/api/queries.ts';
import type { StudioOutput } from '@/types.ts';
import { AUTO } from '@/state/models.ts';
import { confirmCloudSend, useDestination } from '@/state/privacy.ts';
import { guard, showError, useStore } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { DataTable, Flashcards, Quiz, Report } from '@/components/notebooks/StudyViews.tsx';

// What Studio can make; the server has the request and JSON shape of each (server/src/chat/studio.ts).
// text: the colour of its icon; bg: of the tile behind it.
const KINDS: { kind: string; label: string; icon: LucideIcon; bg: string; text: string }[] = [
  { kind: 'keypoints', label: 'Key points', icon: ListChecks, bg: 'bg-amber-500/15', text: 'text-amber-500' },
  { kind: 'flashcards', label: 'Flashcards', icon: Layers, bg: 'bg-violet-500/15', text: 'text-violet-500' },
  { kind: 'quiz', label: 'Quiz', icon: CircleHelp, bg: 'bg-sky-500/15', text: 'text-sky-500' },
  { kind: 'summary', label: 'Summary', icon: FileText, bg: 'bg-emerald-500/15', text: 'text-emerald-500' },
  { kind: 'studyguide', label: 'Study guide', icon: GraduationCap, bg: 'bg-rose-500/15', text: 'text-rose-500' },
  { kind: 'faq', label: 'FAQ', icon: MessageSquare, bg: 'bg-teal-500/15', text: 'text-teal-500' },
  { kind: 'table', label: 'Data table', icon: Table2, bg: 'bg-orange-500/15', text: 'text-orange-500' },
];
const kindOf = (kind: string) => KINDS.find((k) => k.kind === kind) ?? KINDS[0];

// Studio on the notebook page: make something from the ticked sources with the model in the top bar, and the list of
// what was made (newest first; one being made updates by itself).
export default function Studio({ notebookId, ticked }: { notebookId: string; ticked: number }) {
  const { data: outputs = [] } = useQuery(studioQuery(notebookId));
  const { provider, blocked } = useDestination();
  const [open, setOpen] = useState<StudioOutput | null>(null);
  const save = (list: StudioOutput[] | undefined) => list && queryClient.setQueryData(studioQuery(notebookId).queryKey, list);

  const make = async (kind: string) => {
    const { providerId, model } = useStore.getState();
    if (!model || model === AUTO) return showError('Pick a model in the top bar first: Auto cannot choose one for Studio.');
    if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
    if (!(await confirmCloudSend(provider, 0, undefined, notebookId))) return;
    save(await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio`, 'POST', { kind, providerId, model })));
  };

  return (
    <section>
      <h2 className="font-medium">Studio</h2>
      <p className="mt-1 text-xs text-muted-foreground">Made from the ticked sources with the model in the top bar.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {KINDS.map(({ kind, label, icon: Icon, bg, text }) => (
          <button
            key={kind}
            type="button"
            disabled={!ticked}
            onClick={() => void make(kind)}
            title={ticked ? undefined : 'Tick a source first'}
            className="flex items-center gap-2.5 rounded-xl border bg-muted/40 px-2.5 py-2.5 text-left text-sm transition-colors enabled:hover:bg-accent disabled:opacity-50"
          >
            <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', bg, text)}>
              <Icon className="size-4" />
            </span>
            {label}
          </button>
        ))}
      </div>
      {outputs.length > 0 && (
        <ul className="mt-3 space-y-0.5">
          {outputs.map((o) => (
            <li key={o.id} className="group rounded-md px-2 py-1.5 hover:bg-accent/50">
              <div className="flex items-center gap-2">
                {o.status === 'running' ? (
                  <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
                ) : o.status === 'error' ? (
                  <AlertTriangle className="size-4 shrink-0 text-destructive" />
                ) : (
                  (() => {
                    const { icon: Icon, text } = kindOf(o.kind);
                    return <Icon className={cn('size-4 shrink-0', text)} />;
                  })()
                )}
                <button type="button" className="min-w-0 flex-1 truncate text-left text-sm disabled:cursor-default" disabled={o.status !== 'done'} onClick={() => setOpen(o)} title={o.title}>
                  {o.title}
                </button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Delete ${o.title}`}
                  title={o.status === 'running' ? 'Stop and delete' : 'Delete'}
                  onClick={async () => {
                    if (o.status === 'done' && (await ask({ title: 'Delete this?', description: `"${o.title}" will be deleted.`, confirm: 'Delete', destructive: true })) === null) return;
                    save(await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'DELETE')));
                  }}
                >
                  <X />
                </Button>
              </div>
              <p className="ml-6 text-xs text-muted-foreground">
                {[o.model, o.tokens && `${fmtTokens(o.tokens)} tokens`, o.status === 'running' ? `try ${Math.max(1, o.tries)} of 3…` : o.tries > 1 && `${o.tries} tries`].filter(Boolean).join(' · ')}
              </p>
              {o.error && <p className="ml-6 text-xs text-destructive">{o.error}</p>}
            </li>
          ))}
        </ul>
      )}
      {open && <OutputDialog o={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function OutputDialog({ o, onClose }: { o: StudioOutput; onClose: () => void }) {
  const left = o.sources.filter((s) => s.part !== 'all');
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn('flex max-h-[85vh] flex-col gap-3', o.content?.rows ? 'sm:max-w-5xl' : 'sm:max-w-2xl')}>
        <DialogHeader className="pr-8">
          <DialogTitle className="text-base">{o.title}</DialogTitle>
          <DialogDescription>
            {KINDS.find((k) => k.kind === o.kind)?.label} from {o.sources.length} source{o.sources.length === 1 ? '' : 's'} · {o.model}
            {o.tokens ? ` · ${fmtTokens(o.tokens)} tokens` : ''}
          </DialogDescription>
        </DialogHeader>
        {left.length > 0 && (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            Too long for this model, so not all of it was read: {left.map((s) => `${s.name} (${s.part === 'part' ? 'only the start' : 'not read'})`).join(', ')}.
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {o.content?.cards ? (
            <Flashcards title={o.title} cards={o.content.cards} />
          ) : o.content?.questions ? (
            <Quiz questions={o.content.questions} />
          ) : o.content?.sections ? (
            <Report title={o.title} sections={o.content.sections} />
          ) : o.content?.rows ? (
            <DataTable title={o.title} columns={o.content.columns ?? []} rows={o.content.rows} />
          ) : (
            <ol className="list-decimal space-y-2 pl-6 text-sm">
              {o.content?.points?.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ol>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
