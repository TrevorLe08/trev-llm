import { Spinner } from '@/components/loaders/Spinner.tsx';
import { createContext, useContext, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { api } from '@/api/client.ts';
import type { Cite, Stats } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import ZoomImage from '@/components/chat/ZoomImage.tsx';

// What a notebook answer was given from its sources, for its [n] buttons (lib/remark-cite.ts makes them).
export const CiteContext = createContext<NonNullable<Stats['sources']> | undefined>(undefined);

// The notebook whose sources are shown, where the URL has none (Studio results opened in an agent chat).
export const NotebookIdContext = createContext('');
function useNotebookId() {
  const given = useContext(NotebookIdContext);
  return useParams().notebookId ?? given;
}

const EXCERPT = 2000; // characters of the passage shown

// [n] in an answer: a passage the AI was given opens on click; any other number shows as an error.
export function CiteRef({ n }: { n: number }) {
  const cite = useContext(CiteContext)?.cites?.[n];
  const [open, setOpen] = useState(false);
  if (!cite)
    return (
      <span className="mx-px rounded bg-destructive/10 px-1 text-[0.75em] font-medium text-destructive line-through" title="Not one of the passages the AI was given: check this part">
        {n}
      </span>
    );
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-px rounded bg-primary/10 px-1 align-baseline text-[0.75em] font-medium text-primary hover:bg-primary/20"
        title={`${cite.name}${cite.page ? `, page ${cite.page}` : ''}`}
      >
        {n}
      </button>
      {open && <CiteDialog n={n} cite={cite} onClose={() => setOpen(false)} />}
    </>
  );
}

// The pictures of a source at a place in its text: on its page, slide or nearby.
export function SourcePictures({ id, start, length, name, notebook }: { id: string; start: number; length: number; name: string; notebook?: string }) {
  const here = useNotebookId();
  const notebookId = notebook ?? here;
  const { data: pictures = [] } = useQuery({
    queryKey: ['notebook-source-pictures', notebookId, id, start, length],
    queryFn: () => api<{ id: string }[]>(`/notebooks/${notebookId}/sources/${id}/pictures?start=${start}&length=${length}`),
  });
  if (!pictures.length) return null;
  // tiles of one height, each picture whole in its own (clicked: shown large); white behind them: a diagram with a
  // transparent background is drawn for paper
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2">
      {pictures.map((p) => (
        <ZoomImage key={p.id} src={`/api/uploads/${p.id}`} alt={`Picture from ${name}`} className="h-48 w-full rounded-md border bg-white object-contain p-1.5" />
      ))}
    </div>
  );
}

function CiteDialog({ n, cite, onClose }: { n: number; cite: Cite; onClose: () => void }) {
  const here = useNotebookId();
  const notebookId = cite.notebook ?? here; // an agent's answer may cite several notebooks
  const { data, error } = useQuery({
    queryKey: ['notebook-source-text', notebookId, cite.attachment_id],
    queryFn: () => api<{ text: string | null }>(`/notebooks/${notebookId}/sources/${cite.attachment_id}/text`),
  });
  const excerpt = data?.text?.slice(cite.start, cite.start + Math.min(cite.length, EXCERPT));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-base" title={cite.name}>
            [{n}] {cite.name}
          </DialogTitle>
          <DialogDescription>{[cite.page && `Page ${cite.page}`, cite.heading].filter(Boolean).join(' · ') || 'The passage the AI was given'}</DialogDescription>
        </DialogHeader>
        {cite.page && (
          <Button variant="outline" size="sm" className="w-fit" asChild>
            <a href={`/api/notebooks/${notebookId}/sources/${cite.attachment_id}/file#page=${cite.page}`} target="_blank" rel="noreferrer">
              <ExternalLink /> Open the PDF at page {cite.page}
            </a>
          </Button>
        )}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm">
          <div className={cn('whitespace-pre-wrap', !excerpt && 'text-muted-foreground')}>{error ? 'This source is no longer in the notebook.' : data ? (excerpt ?? 'No text.') + (cite.length > EXCERPT ? '…' : '') : <Spinner className="size-4" />}</div>
          <SourcePictures id={cite.attachment_id} start={cite.start} length={cite.length} name={cite.name} notebook={notebookId} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
