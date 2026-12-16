import { useMemo, useState } from 'react';
import { Check, Copy, Download, Quote } from 'lucide-react';
import { toast } from 'sonner';
import type { NotebookView } from '@/types.ts';
import { formatApaList, formatBibtexList, isAcademicSource } from '@/lib/citations.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Format = 'bibtex' | 'apa';
type Scope = 'academic' | 'selected' | 'all';

export default function CiteDialog({
  open,
  onOpenChange,
  notebookName,
  sources,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  notebookName: string;
  sources: NotebookView['sources'];
}) {
  const academic = useMemo(() => sources.filter(isAcademicSource), [sources]);
  const selected = useMemo(() => sources.filter((s) => s.selected), [sources]);
  const [format, setFormat] = useState<Format>('bibtex');
  const [scope, setScope] = useState<Scope>(() => (academic.length ? 'academic' : 'selected'));
  const [copied, setCopied] = useState(false);

  const list = scope === 'academic' ? academic : scope === 'selected' ? selected : sources;
  const text = useMemo(() => (list.length ? (format === 'bibtex' ? formatBibtexList(list) : formatApaList(list)) : ''), [format, list]);

  const copy = async () => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success(`Copied ${list.length} ${format === 'bibtex' ? 'BibTeX' : 'APA'} citation${list.length === 1 ? '' : 's'}`);
    setTimeout(() => setCopied(false), 1800);
  };

  const download = () => {
    if (!text) return;
    const ext = format === 'bibtex' ? 'bib' : 'txt';
    const base = notebookName.trim() || 'references';
    downloadBlob(`${base}-citations.${ext}`, new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' }));
  };

  const tabClass = (active: boolean) =>
    cn('cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors', active ? 'bg-background font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Quote className="size-4" /> Export Citations
          </DialogTitle>
          <DialogDescription>
            BibTeX and APA 7th references built from academic and web source metadata in {notebookName}.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Citation format" className="inline-flex rounded-lg border bg-muted/50 p-0.5">
            <button type="button" role="tab" aria-selected={format === 'bibtex'} className={tabClass(format === 'bibtex')} onClick={() => setFormat('bibtex')}>
              BibTeX (.bib)
            </button>
            <button type="button" role="tab" aria-selected={format === 'apa'} className={tabClass(format === 'apa')} onClick={() => setFormat('apa')}>
              APA 7th
            </button>
          </div>
          <div role="tablist" aria-label="Source scope" className="inline-flex rounded-lg border bg-muted/50 p-0.5">
            {academic.length > 0 && (
              <button type="button" role="tab" aria-selected={scope === 'academic'} className={tabClass(scope === 'academic')} onClick={() => setScope('academic')}>
                Academic ({academic.length})
              </button>
            )}
            <button type="button" role="tab" aria-selected={scope === 'selected'} className={tabClass(scope === 'selected')} onClick={() => setScope('selected')}>
              Selected ({selected.length})
            </button>
            <button type="button" role="tab" aria-selected={scope === 'all'} className={tabClass(scope === 'all')} onClick={() => setScope('all')}>
              All ({sources.length})
            </button>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={() => void copy()} disabled={!text}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button variant="outline" size="sm" onClick={download} disabled={!text}>
              <Download /> {format === 'bibtex' ? '.bib' : '.txt'}
            </Button>
          </div>
        </div>
        {text ? (
          <pre className="min-h-48 flex-1 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap select-all">
            {text}
          </pre>
        ) : (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No sources match this filter. Tick sources in the list or import papers from Search to populate author, venue, DOI, or arXiv metadata.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
