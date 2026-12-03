import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Clock, FileSearch, NotebookPen, Plus, Sparkles, X } from 'lucide-react';
import { api } from '@/api/client.ts';
import { notebookQuery, queryClient, studioQuery } from '@/api/queries.ts';
import type { NotebookView, ResearchContent, ResearchPoint, StudioOutput } from '@/types.ts';
import { guard } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Rich } from '@/components/ui-intelligent/Tex.tsx';
import { Source } from '@/components/notebooks/StudyViews.tsx';
import { LANGUAGES, SourcePicker } from '@/components/notebooks/StudioDialogs.tsx';
import type { Who } from '@/components/notebooks/Compare.tsx';

// Research report (server chat/research.ts): the dialog that suggests an outline to edit and starts the report, and the
// report as it is written, section by section; once whole it is a note that can be opened.
const TEMPLATES = {
  briefing: ['Briefing', 'The key facts and what they mean, to decide or act on'],
  review: ['Literature review', 'What each source studies, how, what it finds, and what is still open'],
  compare: ['Compare the sources', 'How each source answers, side by side'],
  custom: ['Custom', 'Say what the report should be'],
} as const;
type Template = keyof typeof TEMPLATES;
const [MIN_SECTIONS, MAX_SECTIONS] = [2, 10];
type Item = { heading: string; query: string };
const QUESTION_HINTS = ['Does studying in groups raise exam scores, and for whom?', 'What do these sources say about how memory is organised, and where do they disagree?', 'What must a beginner know first about this topic?'];
const AREA = 'w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

function OutlineEditor({ items, onChange }: { items: Item[]; onChange: (items: Item[]) => void }) {
  const set = (i: number, x: Partial<Item>) => onChange(items.map((y, k) => (k === i ? { ...y, ...x } : y)));
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-4 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
          <Input value={it.heading} maxLength={200} placeholder="Section title" aria-label={`Section ${i + 1} title`} onChange={(e) => set(i, { heading: e.target.value })} />
          <Input value={it.query} maxLength={300} placeholder="Search words (optional)" aria-label={`Section ${i + 1} search words`} className="w-2/5" onChange={(e) => set(i, { query: e.target.value })} />
          <Button variant="ghost" size="icon-sm" disabled={items.length <= MIN_SECTIONS} aria-label={`Remove section ${i + 1}`} onClick={() => onChange(items.filter((_, k) => k !== i))}>
            <X />
          </Button>
        </div>
      ))}
      {items.length < MAX_SECTIONS && (
        <Button variant="outline" size="sm" onClick={() => onChange([...items, { heading: '', query: '' }])}>
          <Plus /> Add section
        </Button>
      )}
    </div>
  );
}

export function ResearchDialog({ notebookId, sources, ready, onClose }: { notebookId: string; sources: NotebookView['sources']; ready: () => Promise<Who | null>; onClose: () => void }) {
  const { data: outputs = [] } = useQuery(studioQuery(notebookId));
  const tables = outputs.filter((x) => x.kind === 'compare' && x.content);
  const [question, setQuestion] = useState('');
  const [template, setTemplate] = useState<Template>('briefing');
  const [instructions, setInstructions] = useState('');
  const [picked, setPicked] = useState(() => sources.filter((s) => s.selected).map((s) => s.id));
  const [table, setTable] = useState('none');
  const [language, setLanguage] = useState('auto');
  const [outline, setOutline] = useState<Item[]>([]);
  const [busy, setBusy] = useState<'suggest' | 'create' | null>(null);
  const filled = outline.filter((x) => x.heading.trim()).map((x) => ({ heading: x.heading.trim(), query: x.query.trim() }));
  const shared = () => ({ question: question.trim(), template, instructions: instructions.trim(), sources: picked, language: language === 'auto' ? undefined : language });
  const missing = !question.trim() ? 'Write the research question.' : !picked.length ? 'Pick at least one source.' : template === 'custom' && !instructions.trim() ? 'Say what the report should be.' : '';

  const suggest = async () => {
    const who = await ready();
    if (!who) return;
    setBusy('suggest');
    const r = await guard(() => api<{ sections: Item[] }>(`/notebooks/${notebookId}/studio/outline`, 'POST', { ...who, ...shared(), compareId: table === 'none' ? undefined : table }));
    setBusy(null);
    if (r) setOutline(r.sections);
  };
  const create = async () => {
    const who = await ready();
    if (!who) return;
    setBusy('create');
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/research`, 'POST', { ...who, ...shared(), outline: filled }));
    if (!list) return setBusy(null);
    queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] gap-5 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600">
              <FileSearch className="size-4" />
            </span>
            Research report
          </DialogTitle>
        </DialogHeader>
        <p className="-mt-2 text-sm text-muted-foreground">Suggest an outline, change it, then each section is written from the passages nearest it, every point with the passage it rests on. It is saved as a note you can edit.</p>
        <div className="space-y-2">
          <label htmlFor="research-question" className="text-sm font-medium">
            Research question
          </label>
          <textarea
            id="research-question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={2000}
            rows={3}
            placeholder={['What the report should answer. Things to try', ...QUESTION_HINTS.map((h) => `   • ${h}`)].join('\n')}
            className={AREA}
          />
        </div>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-medium">Kind of report</p>
            <Select value={template} onValueChange={(v) => setTemplate(v as Template)}>
              <SelectTrigger className="w-full" aria-label="Kind of report">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TEMPLATES).map(([v, [label, about]]) => (
                  <SelectItem key={v} value={v}>
                    {label} <span className="text-xs text-muted-foreground">· {about}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Language</p>
            <Select value={language} onValueChange={setLanguage}>
              <SelectTrigger className="w-56" aria-label="Language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGES.map(([v, label]) => (
                  <SelectItem key={v} value={v}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {template === 'custom' && <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={2000} rows={2} placeholder="What the report should be, e.g. a one-page memo for my supervisor" aria-label="What the report should be" className={AREA} />}
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-medium">Sources</p>
            <SourcePicker sources={sources} picked={picked} onChange={setPicked} />
          </div>
          {tables.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                Compare table <span className="font-normal text-muted-foreground">(optional, for the outline)</span>
              </p>
              <Select value={table} onValueChange={setTable}>
                <SelectTrigger className="w-56" aria-label="Compare table">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {tables.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Outline</p>
            <Button variant="outline" size="sm" disabled={!!busy || !!missing} onClick={() => void suggest()} title="The model reads the question and a summary of each source, and suggests sections you can change">
              {busy === 'suggest' ? <Spinner kind="make" className="size-4" /> : <Sparkles />} Suggest outline
            </Button>
          </div>
          {outline.length ? <OutlineEditor items={outline} onChange={setOutline} /> : <p className="text-sm text-muted-foreground">Suggest an outline, or <button type="button" className="cursor-pointer underline underline-offset-2" onClick={() => setOutline([{ heading: '', query: '' }, { heading: '', query: '' }])}>write your own</button>. The opening and the conclusion are added at the end.</p>}
        </div>
        <DialogFooter className="items-center border-t pt-4 sm:justify-between">
          <p className="text-xs text-muted-foreground">{missing || (filled.length < MIN_SECTIONS ? `The outline needs at least ${MIN_SECTIONS} sections.` : `${filled.length} sections, one call each, then one for the opening and the conclusion.`)}</p>
          <Button onClick={() => void create()} disabled={!!busy || !!missing || filled.length < MIN_SECTIONS}>
            Write the report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Point({ p }: { p: ResearchPoint }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      {/* not a <button>: Rich may draw Markdown blocks, which a button cannot hold */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen(!open))}
        className="flex cursor-pointer gap-1.5 rounded-md px-1 py-0.5 transition-colors outline-none hover:bg-accent/40 focus-visible:bg-accent/40"
        title={p.verified ? `${p.source}${p.page ? `, page ${p.page}` : ''}` : 'The passage was not found in the source: check it'}
      >
        {!p.verified && <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Not verified" />}
        <div className="min-w-0">
          <Rich text={p.text} />
        </div>
      </div>
      {open && (
        <div className="mt-1 mb-2 ml-1">
          <Source c={p} />
        </div>
      )}
    </div>
  );
}

export function ResearchView({ notebookId, o, onOpenNote }: { notebookId: string; o: StudioOutput; onOpenNote?: (id: string) => void }) {
  const r = o.content as unknown as ResearchContent;
  const { data: nb } = useQuery(notebookQuery(notebookId));
  const note = r.noteId && nb?.sources.find((s) => s.id === r.noteId);
  return (
    <article className="mx-auto max-w-3xl space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">{r.question}</p>
        {note && onOpenNote && (
          <Button size="sm" onClick={() => onOpenNote(note.id)}>
            <NotebookPen /> Open note
          </Button>
        )}
        {r.noteId && nb && !note && <span className="text-xs text-muted-foreground">Its note was deleted.</span>}
      </div>
      {o.status === 'running' && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner kind="make" className="size-3.5" /> {o.progress || 'Writing…'}
        </p>
      )}
      {r.intro && <Rich text={r.intro} />}
      {r.sections.map((s) => (
        <section key={s.id} className="space-y-1.5">
          <h3 className="flex items-center gap-2 font-medium">
            {s.status === 'running' ? <Spinner kind="make" className="size-4 shrink-0" /> : s.status === 'pending' ? <Clock className="size-4 shrink-0 text-muted-foreground" aria-label="Not written yet" /> : s.status === 'error' ? <AlertTriangle className="size-4 shrink-0 text-destructive" aria-label="Failed" /> : null}
            {s.heading}
          </h3>
          {s.status === 'error' && <p className="text-xs text-destructive">{s.error}</p>}
          <div className={cn('space-y-1', s.status !== 'done' && 'opacity-60')}>{s.points?.map((p, i) => <Point key={i} p={p} />)}</div>
        </section>
      ))}
      {r.conclusion && (
        <section className="space-y-1.5">
          <h3 className="font-medium">{r.conclusionHeading ?? 'Conclusion'}</h3>
          <Rich text={r.conclusion} />
        </section>
      )}
      <p className="text-xs text-muted-foreground">Click a point to see the passage it came from. ⚠ marks one whose passage was not found in the source: check it before trusting it. The opening and the conclusion are written from the sections only.</p>
    </article>
  );
}
