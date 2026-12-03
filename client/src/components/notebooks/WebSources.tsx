import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import { api } from '@/api/client.ts';
import { notebookQuery, queryClient } from '@/api/queries.ts';
import { guard } from '@/state/store.ts';
import type { NotebookView } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// Find on the web (plan N5): the engines of Tools → Web search find pages, without a model; the ticked ones are read
// by the server (a PDF as a file, a page as its text) and added as sources.
type Kind = 'web' | 'news' | 'academic';
// paper: one of an academic search (server tools/academic.ts), sent back as it is to be read as a paper
type Paper = { pdfUrl: string | null; doi: string | null; citations: number | null };
type Found = { title: string; url: string; snippet: string; paper?: Paper };
type Result = { engine: string | null; notes: string[]; items: Found[] };
const LABEL: Record<Kind, string> = { web: 'Web', news: 'News', academic: 'Academic' };
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export default function WebSourcesDialog({ notebookId, open, onClose }: { notebookId: string; open: boolean; onClose: () => void }) {
  const kinds = useQuery({ queryKey: ['search-kinds'], queryFn: () => api<Kind[]>('/search/kinds'), enabled: open }).data ?? [];
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('web');
  const [result, setResult] = useState<Result | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'search' | 'add' | null>(null);
  const [failed, setFailed] = useState<{ url: string; error: string }[]>([]);
  const current = kinds.includes(kind) ? kind : (kinds[0] ?? 'web');

  const search = async () => {
    if (!query.trim() || busy) return;
    setBusy('search');
    const r = await guard(() => api<Result>(`/notebooks/${notebookId}/web/search`, 'POST', { query, kind: current }));
    setBusy(null);
    if (!r) return;
    setResult(r);
    setPicked(new Set());
    setFailed([]);
  };
  const add = async () => {
    const items = result!.items.filter((i) => picked.has(i.url)).map((i) => ({ url: i.url, title: i.title, engine: result!.engine ?? '', paper: i.paper }));
    setBusy('add');
    const r = await guard(() => api<{ view: NotebookView; failed: { url: string; error: string }[] }>(`/notebooks/${notebookId}/web/import`, 'POST', { items }));
    setBusy(null);
    if (!r) return;
    queryClient.setQueryData(notebookQuery(notebookId).queryKey, r.view);
    void queryClient.invalidateQueries({ queryKey: ['notebooks'] });
    const added = items.length - r.failed.length;
    if (added) toast.success(`${added} source${added === 1 ? '' : 's'} added from the web`);
    setFailed(r.failed);
    setPicked(new Set(r.failed.map((f) => f.url))); // what could not be read stays ticked, with why
    if (!r.failed.length) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Find sources on the web</DialogTitle>
          <DialogDescription>Searched with the engines of Tools → Web search, without a model. The pages you tick are read and added as sources: a PDF as a file, a page as its text, a paper with no open PDF as its abstract.</DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="What to look for" aria-label="What to look for on the web" autoFocus />
          <Button type="submit" disabled={!query.trim() || !!busy}>
            {busy === 'search' ? <Spinner kind="busy" /> : <Search />} Search
          </Button>
        </form>
        {kinds.length > 1 && (
          <div role="tablist" aria-label="Kind of search" className="flex gap-1">
            {kinds.map((k) => (
              <Button key={k} role="tab" aria-selected={k === current} size="sm" variant={k === current ? 'secondary' : 'ghost'} onClick={() => setKind(k)}>
                {LABEL[k]}
              </Button>
            ))}
          </div>
        )}
        {result && (
          <div className="min-w-0 space-y-2">
            <p className="text-xs text-muted-foreground">
              {result.engine ? `Found by ${result.engine}` : 'Nothing found'}
              {result.notes.length > 0 && ` · ${result.notes.join('; ')}`}
            </p>
            <ul className="max-h-[50vh] space-y-1 overflow-y-auto">
              {result.items.map((i) => {
                const why = failed.find((f) => f.url === i.url)?.error;
                return (
                  <li key={i.url}>
                    <label className={cn('flex cursor-pointer gap-3 rounded-md p-2 hover:bg-accent/50', picked.has(i.url) && 'bg-accent/40')}>
                      <Checkbox
                        className="mt-0.5"
                        checked={picked.has(i.url)}
                        disabled={!!busy}
                        onCheckedChange={(v) => setPicked((p) => (v === true ? new Set(p).add(i.url) : new Set([...p].filter((x) => x !== i.url))))}
                        aria-label={`Add ${i.title}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{i.title}</span>
                        <a href={i.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-muted-foreground hover:underline" onClick={(e) => e.stopPropagation()}>
                          {host(i.url)}
                        </a>
                        {i.paper && (
                          <span className="flex flex-wrap gap-1.5 py-0.5 text-[11px]">
                            <span className={cn('rounded px-1.5', i.paper.pdfUrl ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground')}>{i.paper.pdfUrl ? 'Open PDF' : 'No open PDF known'}</span>
                            {i.paper.citations != null && <span className="rounded bg-muted px-1.5 text-muted-foreground">{i.paper.citations} citations</span>}
                          </span>
                        )}
                        {i.snippet && <span className="line-clamp-2 text-xs text-muted-foreground">{i.snippet}</span>}
                        {why && <span className="block text-xs text-destructive">{why}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={!!busy}>
            Close
          </Button>
          <Button onClick={() => void add()} disabled={!picked.size || !!busy}>
            {busy === 'add' && <Spinner kind="busy" />} Add {picked.size || ''} source{picked.size === 1 ? '' : 's'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
