import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Part {
  idx: number;
  page_from: number | null;
  page_to: number | null;
  text: string;
}
const pages = (p: Part) => (p.page_from === null ? '' : p.page_from === p.page_to ? `page ${p.page_from}` : `pages ${p.page_from}–${p.page_to}`);

// The summaries made of a source: one of the whole source, then one for each of its sections.
export default function SummaryDialog({ notebookId, source, onClose }: { notebookId: string; source: { id: string; name: string } | null; onClose: () => void }) {
  const { data, error } = useQuery({
    queryKey: ['summaries', notebookId, source?.id],
    queryFn: () => api<{ document: Part; sections: Part[] }>(`/notebooks/${notebookId}/sources/${source!.id}/summaries`),
    enabled: !!source,
    gcTime: 0, // read again each time it is opened: the summaries may have been made again
  });
  return (
    <Dialog open={!!source} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="truncate">Summaries · {source?.name}</DialogTitle>
          <DialogDescription>Written by the AI from the source, once. Check details in the source itself before quoting them.</DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error.message}</p>
        ) : !data ? (
          <Spinner className="mx-auto text-muted-foreground" />
        ) : (
          <div className="space-y-4 text-sm">
            <section>
              <h3 className="mb-1 font-medium">Whole source{pages(data.document) && ` · ${pages(data.document)}`}</h3>
              <p className="whitespace-pre-wrap">{data.document.text}</p>
            </section>
            {data.sections.length > 1 &&
              data.sections.map((p) => (
                <section key={p.idx}>
                  <h3 className="mb-1 text-xs font-medium text-muted-foreground">
                    Part {p.idx + 1}
                    {pages(p) && ` · ${pages(p)}`}
                  </h3>
                  <p className="whitespace-pre-wrap">{p.text}</p>
                </section>
              ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
