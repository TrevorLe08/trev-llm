import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Copy, ExternalLink, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { notebookQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { formatApaEntry, formatBibtexEntry } from '@/lib/citations.ts';
import type { NotebookView, Provider } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { choiceTarget } from '@/components/models/ModelPicker.tsx';
import { ocrModelQuery } from '@/components/models/OcrModelPanel.tsx';
import { AUTO } from '@/state/models.ts';
import { confirmCloudSend, useCloudBlock, useDestination } from '@/state/privacy.ts';
import { guard, showError, useStore } from '@/state/store.ts';

const ROOM = 100_000; // characters drawn at first: a scan of hundreds of pages would make the panel slow

// A source opened in the sources panel (plan N7), as Gemini Notebook does it: where it came from and the text the AI
// reads from it, which is what was kept of a web page.
export default function SourceView({ notebookId, source, onBack }: { notebookId: string; source: NotebookView['sources'][number]; onBack: () => void }) {
  const [all, setAll] = useState(false);
  const [starting, setStarting] = useState(false);
  const model = useStore((s) => s.model);
  const providerId = useStore((s) => s.providerId);
  const { provider, blocked } = useDestination();
  const cloudRule = useCloudBlock();
  const { data: ocrRole } = useQuery(ocrModelQuery);
  const { data: providers = [] } = useQuery(providersQuery);
  const text = useQuery({ queryKey: ['source-text', source.id], queryFn: () => api<{ text: string | null }>(`/notebooks/${notebookId}/sources/${source.id}/text`), gcTime: 0 });
  const body = text.data?.text ?? '';

  const vision = source.ocr?.vision;
  const low = source.ocr?.status === 'done' ? source.ocr.low : 0;
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ['source-text', source.id] });
  }, [source.id, source.tokens, vision?.status]);

  const roleChoice = ocrRole?.choice ?? null;
  const roleTarget = roleChoice ? choiceTarget(roleChoice, providers) : null;
  const roleProvider: Provider | undefined = roleChoice
    ? (providers.find((p) => p.id === roleChoice.providerId) ??
      (roleTarget
        ? { id: roleChoice.providerId, name: roleTarget.name, kind: 'openai', base_url: '', hasKey: true, location: roleTarget.location, category: roleTarget.location === 'local' ? 'local' : 'cloud', icon: '' }
        : undefined))
    : undefined;

  const rereadVision = async () => {
    if (roleChoice) {
      if (roleTarget?.location === 'cloud' && cloudRule) return showError(`${cloudRule}: ${roleTarget.name} is a cloud provider.`);
      if (!(await confirmCloudSend(roleProvider, 1, undefined, notebookId))) return;
    } else {
      if (!model || model === AUTO) return showError('Pick a vision model in the top bar (or set one under Models → Roles → Vision OCR).');
      if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
      if (!(await confirmCloudSend(provider, 1, undefined, notebookId))) return;
    }
    setStarting(true);
    try {
      const view = await guard(() =>
        api<NotebookView>(
          `/notebooks/${notebookId}/sources/${source.id}/ocr-vision`,
          'POST',
          roleChoice ? {} : { providerId, model },
        ),
      );
      if (view) queryClient.setQueryData(notebookQuery(notebookId).queryKey, view);
    } finally {
      setStarting(false);
    }
  };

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
      {source.citation && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-2.5 py-2 text-xs">
          <div className="min-w-0 flex-1 space-y-0.5">
            {source.citation.title && <p className="font-medium text-foreground">{source.citation.title}</p>}
            <p className="text-muted-foreground">
              {[
                source.citation.authors?.length ? `${source.citation.authors.slice(0, 3).join(', ')}${source.citation.authors.length > 3 ? ' et al.' : ''}` : '',
                source.citation.year ?? '',
                source.citation.venue ?? '',
                source.citation.doi ? `DOI: ${source.citation.doi}` : source.citation.arxiv ? `arXiv:${source.citation.arxiv}` : '',
              ]
                .filter(Boolean)
                .join(' · ') || source.url}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[11px]"
              onClick={() => void navigator.clipboard.writeText(formatBibtexEntry(source)).then(() => toast.success('Copied BibTeX'))}
            >
              <Copy className="size-3" /> BibTeX
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[11px]"
              onClick={() => void navigator.clipboard.writeText(formatApaEntry(source)).then(() => toast.success('Copied APA'))}
            >
              <Copy className="size-3" /> APA
            </Button>
          </div>
        </div>
      )}
      {vision?.status === 'running' ? (
        <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-400">
          <Spinner kind="make" className="size-3.5 shrink-0" />
          <span>Re-reading poor pages with vision ({vision.done}/{vision.total})…</span>
        </div>
      ) : (low > 0 || vision?.status === 'error') && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {vision?.status === 'error'
              ? `Vision OCR failed: ${vision.error}`
              : `${low} ${low === 1 ? 'page had' : 'pages had'} low OCR confidence.`}
          </span>
          {low > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={starting}
              title={roleChoice ? `Re-read with ${roleChoice.model}` : 'Re-read using the active chat model'}
              onClick={() => void rereadVision()}
            >
              <Sparkles className="size-3.5" /> Re-read with vision
            </Button>
          )}
        </div>
      )}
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
