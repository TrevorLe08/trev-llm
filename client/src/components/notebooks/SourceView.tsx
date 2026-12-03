import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { api } from '@/api/client.ts';
import type { NotebookView } from '@/types.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { MarkdownFile } from '@/components/chat/Markdown.tsx';

const ROOM = 100_000; // characters drawn at first: a scan of hundreds of pages would make the panel slow

// A source opened in the sources panel (plan N7), as Gemini Notebook does it: where it came from and the text the AI
// reads from it, which is what was kept of a web page.
export default function SourceView({ notebookId, source, onBack }: { notebookId: string; source: NotebookView['sources'][number]; onBack: () => void }) {
  const [all, setAll] = useState(false);
  const text = useQuery({ queryKey: ['source-text', source.id], queryFn: () => api<{ text: string | null }>(`/notebooks/${notebookId}/sources/${source.id}/text`), gcTime: 0 });
  const body = text.data?.text ?? '';

  return (
    <div className="flex min-h-full flex-col gap-3 p-4">
      <nav className="flex min-w-0 items-center gap-1 text-sm" aria-label="Breadcrumb">
        <button type="button" onClick={onBack} className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground hover:underline">
          Sources
        </button>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium" title={source.name}>
          {source.name}
        </span>
        {source.url && (
          <a href={source.url} target="_blank" rel="noreferrer" className="shrink-0 text-muted-foreground hover:text-foreground" aria-label="Open the page it was read from" title={source.url}>
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </nav>
      {source.abstractOnly && <p className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-400">Only the abstract of this paper: its full text was not found openly.</p>}
      {text.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" /> Reading…
        </p>
      ) : body ? (
        <div className="min-w-0 text-sm">
          <MarkdownFile text={all ? body : body.slice(0, ROOM)} />
          {body.length > ROOM && !all && (
            <button type="button" onClick={() => setAll(true)} className="mt-2 cursor-pointer text-xs text-muted-foreground hover:underline">
              Only the first {ROOM.toLocaleString()} characters are shown: show all {body.length.toLocaleString()}
            </button>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No text was read from this source.</p>
      )}
    </div>
  );
}
