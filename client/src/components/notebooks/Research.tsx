import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, Check, Clock, FileSearch, FileText, NotebookPen, Plus, Sparkles, X } from 'lucide-react';
import { api } from '@/api/client.ts';
import { notebookQuery, queryClient, studioQuery } from '@/api/queries.ts';
import type { NotebookView, ResearchContent, ResearchPoint, ResearchSection, StudioOptions, StudioOutput } from '@/types.ts';
import { guard } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Rich } from '@/components/ui-intelligent/Tex.tsx';
import { Source } from '@/components/notebooks/StudyViews.tsx';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import { CreateDialog, LANGUAGES, MoreOptions, SourcePicker, Suggest } from '@/components/notebooks/StudioDialogs.tsx';
import { kindOf } from '@/components/notebooks/Studio.tsx';
import { StudioItem } from '@/components/chat/StudioInChat.tsx';
import UiBlock from '@/components/ui-intelligent/UiBlock.tsx';
import { useStore } from '@/state/store.ts';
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
// How much the report holds (server chat/research.ts DEPTHS)
const DEPTHS = {
  standard: [FileText, 'Standard', 'The key points of each section, each with the passage it rests on.'],
  detailed: [BookOpen, 'Detailed', 'More sections and points, each term explained with the examples the sources give. Uses more tokens.'],
  interactive: [Sparkles, 'Interactive', 'Charts, tables and other views in the text, and a mind map, quiz or flashcards suggested where they help.'],
} as const;
type Depth = keyof typeof DEPTHS;
const [MIN_SECTIONS, MAX_SECTIONS] = [2, 10];
type Item = { heading: string; query: string };
const AREA = 'w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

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
  const [depth, setDepth] = useState<Depth>('standard');
  const [instructions, setInstructions] = useState('');
  const [picked, setPicked] = useState(() => sources.filter((s) => s.selected).map((s) => s.id));
  const [table, setTable] = useState('none');
  const [language, setLanguage] = useState('auto');
  const [outline, setOutline] = useState<Item[]>([]);
  const [busy, setBusy] = useState<'suggest' | 'create' | null>(null);
  const filled = outline.filter((x) => x.heading.trim()).map((x) => ({ heading: x.heading.trim(), query: x.query.trim() }));
  const shared = () => ({ question: question.trim(), template, instructions: instructions.trim(), sources: picked, language: language === 'auto' ? undefined : language, depth });
  const missing = !question.trim() ? 'Write the research question.' : !picked.length ? 'Pick at least one source.' : template === 'custom' && !instructions.trim() ? 'Say what the report should be.' : '';

  const suggest = async () => {
    const who = await ready();
    if (!who) return;
    setBusy('suggest');
    const r = await guard(() => api<{ sections: Item[] }>(`/notebooks/${notebookId}/studio/outline`, 'POST', { ...who, ...shared(), compareId: table === 'none' ? undefined : table }));
    setBusy(null);
    if (r) setOutline(r.sections);
  };
  const suggestQuestions = async () => {
    const who = await ready();
    if (!who) return null;
    return (await guard(() => api<{ questions: string[] }>(`/notebooks/${notebookId}/studio/questions`, 'POST', { ...who, sources: picked })))?.questions;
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
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="research-question" className="text-sm font-medium">
            Research question
          </label>
            <SourcePicker sources={sources} picked={picked} onChange={setPicked} />
          </div>
          <textarea
            id="research-question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={2000}
            rows={4}
            placeholder="What should the report answer?"
            className={cn(AREA, 'min-h-24 px-4 py-3 text-[0.9375rem]')}
          />
          {picked.length > 0 && <Suggest label="Suggest questions" title="The model in the top bar takes a short look at the picked sources and suggests questions a report could answer" get={suggestQuestions} onPick={setQuestion} />}
        </div>
        <div className="space-y-2">
          <p id="research-depth" className="text-sm font-medium">
            Detail
          </p>
          <div role="radiogroup" aria-labelledby="research-depth" className="grid gap-2 sm:grid-cols-3">
            {Object.entries(DEPTHS).map(([v, [Icon, label, about]]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={depth === v}
                onClick={() => setDepth(v as Depth)}
                className={cn('relative flex cursor-pointer flex-col rounded-xl border p-3 text-left transition-colors hover:bg-accent/50', depth === v && 'border-primary bg-primary/5 ring-1 ring-primary')}
              >
                <span className="flex items-center gap-2 pr-5 text-sm font-medium">
                  <Icon className="size-4 text-primary" /> {label}
                </span>
                <span className="mt-1 block text-xs leading-snug text-muted-foreground">{about}</span>
                {depth === v && <Check className="absolute top-3 right-3 size-4 text-primary" />}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-medium">Kind of report</p>
            <Select value={template} onValueChange={(v) => setTemplate(v as Template)}>
              <SelectTrigger className="w-full" aria-label="Kind of report">
                <SelectValue>{TEMPLATES[template][0]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TEMPLATES).map(([v, [label, about]]) => (
                  <SelectItem key={v} value={v}>
                    {label} <span className="text-xs text-muted-foreground">· {about}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{TEMPLATES[template][1]}</p>
          </div>
        </div>
        {template === 'custom' && <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={2000} rows={2} placeholder="What the report should be, e.g. a one-page memo for my supervisor" aria-label="What the report should be" className={AREA} />}
        <MoreOptions summary={[LANGUAGES.find(([v]) => v === language)?.[1], table !== 'none' && `Table: ${tables.find((t) => t.id === table)?.title}`].filter(Boolean).join(' · ')}>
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
        </MoreOptions>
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
          <p className="text-xs text-muted-foreground">{missing || (filled.length < MIN_SECTIONS ? `The outline needs at least ${MIN_SECTIONS} sections.` : `${filled.length} ${DEPTHS[depth][1].toLowerCase()} sections, one call each, then one for the opening and the conclusion.`)}</p>
          <Button onClick={() => void create()} disabled={!!busy || !!missing || filled.length < MIN_SECTIONS}>
            Write the report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Points read as prose: this many to a paragraph, as in the note (server chat/research.ts PER_PARAGRAPH). Each ends in
// its citation: [n] (its source and page) or ⚠ (its passage was not found), which opens the passage under the paragraph.
const PER_PARAGRAPH = 3;
function Paragraph({ points, nums }: { points: ResearchPoint[]; nums: (number | undefined)[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = open === null ? undefined : points[open];
  return (
    <div>
      <div className="indent-8 text-justify">
        {points.map((p, i) => (
          <span key={i}>
            {i > 0 && ' '}
            {/* inline: Rich may draw Markdown paragraphs, and the citation belongs on the same line */}
            <Rich text={p.text} className="inline [&_p]:my-0 [&_p]:inline" />
            <Cite c={p} n={nums[i]} open={open === i} onClick={() => setOpen(open === i ? null : i)} />
          </span>
        ))}
      </div>
      {shown && (
        <div className="my-2">
          <Source c={shown} />
        </div>
      )}
    </div>
  );
}
const chunks = <T,>(a: T[]) => Array.from({ length: Math.ceil(a.length / PER_PARAGRAPH) }, (_, i) => a.slice(i * PER_PARAGRAPH, (i + 1) * PER_PARAGRAPH));

// The report laid out as a document: a title block, its contents, numbered sections with indented, justified paragraphs,
// [n] after each checked point and table (numbered as in its note: one per source and page), the tables and the figures
// of the sources numbered through it, and the sources at the end.
// The words of the captions, in the report's language (server chat/research.ts captionWords)
const VIETNAMESE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
const captionWords = (language: string | undefined, question: string) =>
  language === 'Vietnamese' || (!language && VIETNAMESE.test(question)) ? { figure: 'Hình', table: 'Bảng', from: 'Nguồn:', page: 'trang' } : { figure: 'Figure', table: 'Table', from: 'From', page: 'page' };

type Citable = { verified: boolean; source: string; page: number | null };
function Cite({ c, n, open, onClick }: { c: Citable; n?: number; open: boolean; onClick: () => void }) {
  return (
    <sup className="ml-0.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={onClick}
        className={cn('cursor-pointer rounded px-0.5 text-[0.7rem] font-medium transition-colors hover:bg-accent', c.verified ? 'text-primary' : 'text-amber-600 dark:text-amber-400', open && 'bg-accent')}
        title={c.verified ? `${c.source}${c.page ? `, page ${c.page}` : ''}` : 'The passage was not found in the source: check it'}
        aria-label={c.verified ? `Source ${n}: ${c.source}` : 'Not verified: show the passage'}
      >
        {c.verified ? `[${n}]` : <AlertTriangle className="inline size-3" />}
      </button>
    </sup>
  );
}

function TableBlock({ t, num, n, word }: { t: NonNullable<ResearchSection['table']>; num: number; n?: number; word: string }) {
  const [open, setOpen] = useState(false);
  return (
    <figure className="my-6">
      <figcaption className="mb-2 text-center text-sm">
        <span className="font-semibold">
          {word} {num}.
        </span> {t.caption}
        <Cite c={t} n={n} open={open} onClick={() => setOpen(!open)} />
      </figcaption>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm leading-normal">
          <thead className="bg-muted/60">
            <tr>
              {t.columns.map((c, i) => (
                <th key={i} className="px-3 py-2 font-semibold">
                  <Rich text={c} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i} className="border-t even:bg-muted/20">
                {r.map((v, k) => (
                  <td key={k} className="px-3 py-1.5 align-top">
                    <Rich text={v} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <div className="mt-2">
          <Source c={t} />
        </div>
      )}
    </figure>
  );
}

// Interactive: a Studio item a section suggests, made from the report's sources with its model in the Studio dialog
// (its topic already written); once made it shows here, in the section's place (server chat/research.ts setMade).
const SUGGESTED = { mindmap: 'Mind map', quiz: 'Quiz', flashcards: 'Flashcards', infographic: 'Infographic', studyguide: 'Study guide', slides: 'Slides', podcast: 'Podcast', video: 'Video' } as const;
function Suggestion({ notebookId, o, section }: { notebookId: string; o: StudioOutput; section: ResearchSection }) {
  const { data: nb } = useQuery(notebookQuery(notebookId));
  const [hidden, setHidden] = useState(false);
  const [making, setMaking] = useState(false);
  const s = section.suggest!;
  if (hidden) return null;
  const k = kindOf(s.kind);
  // the report's sources ticked in the dialog, not the notebook's
  const sources = (nb?.sources ?? []).map((x) => ({ ...x, selected: o.sources.some((u) => u.id === x.id) }));
  const make = async (options: StudioOptions) => {
    const before = new Set((queryClient.getQueryData(studioQuery(notebookId).queryKey) ?? []).map((x) => x.id));
    const who = { providerId: o.provider_id ?? useStore.getState().providerId, model: o.model, conversationId: o.conversation_id ?? undefined };
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio`, 'POST', { kind: s.kind, ...who, options: { ...options, ui: useStore.getState().intelligentUi || undefined } }));
    if (!list) return false;
    const item = list.find((x) => x.kind === s.kind && !before.has(x.id));
    const saved = item && (await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'PATCH', { made: { section: section.id, item: item.id } })));
    queryClient.setQueryData(studioQuery(notebookId).queryKey, saved || list);
    return true;
  };
  return (
    <div className="my-6 flex items-start gap-3 rounded-xl border bg-muted/30 p-4">
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', k.bg, k.text)}>
        <k.icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">Suggested · {SUGGESTED[s.kind]}</p>
        <p className="font-medium">{s.title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{s.topic}</p>
        <Button size="sm" variant="outline" className="mt-3" disabled={o.status === 'running'} title={o.status === 'running' ? 'Once the report is written' : `Make it with ${o.model}, from the report's sources`} onClick={() => setMaking(true)}>
          <Plus /> Add
        </Button>
      </div>
      <Button variant="ghost" size="icon-xs" aria-label="Hide this suggestion" title="Hide this suggestion" onClick={() => setHidden(true)}>
        <X />
      </Button>
      {making && <CreateDialog k={k} sources={sources} topic={s.topic} onCreate={make} onClose={() => setMaking(false)} />}
    </div>
  );
}

export function ResearchView({ notebookId, o, onOpenNote }: { notebookId: string; o: StudioOutput; onOpenNote?: (id: string) => void }) {
  const r = o.content as unknown as ResearchContent;
  const { data: nb } = useQuery(notebookQuery(notebookId));
  const note = r.noteId && nb?.sources.find((s) => s.id === r.noteId);
  const refs: string[] = [];
  const refOf = (c: Citable) => {
    if (!c.verified) return undefined;
    const line = `${c.source}${c.page ? `, page ${c.page}` : ''}`;
    return refs.indexOf(line) + 1 || refs.push(line);
  };
  // in the note's order: a section's points, then its table
  const numbered = r.sections.map((s) => ({ points: (s.points ?? []).map(refOf), table: s.table && refOf(s.table) }));
  let [tables, figures] = [0, 0];
  const w = captionWords(o.options.language, r.question);
  const anchor = (i: number) => `${o.id}-section-${i}`;
  const goTo = (i: number) => document.getElementById(anchor(i))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const contents = [...r.sections.map((s) => s.heading), ...(r.conclusion ? [r.conclusionHeading ?? 'Conclusion'] : [])];
  const heading = 'flex scroll-mt-4 items-baseline gap-3 border-b pb-1.5 text-lg font-semibold tracking-tight';
  return (
    <div className="space-y-3">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-end gap-2">
        {o.status === 'running' && (
          <p className="mr-auto flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner kind="make" className="size-3.5" /> {o.progress || 'Writing…'}
          </p>
        )}
        {r.noteId && nb && !note && <span className="text-xs text-muted-foreground">Its note was deleted.</span>}
        {note && onOpenNote && (
          <Button size="sm" onClick={() => onOpenNote(note.id)}>
            <NotebookPen /> Open note
          </Button>
        )}
      </div>
      <article className="mx-auto max-w-3xl rounded-xl border bg-card px-6 py-8 text-[0.9375rem] leading-relaxed shadow-sm sm:px-12 sm:py-10">
        <header className="mb-6 border-b pb-6 text-center">
          <p className="text-xs font-medium tracking-widest text-muted-foreground uppercase">
            {TEMPLATES[r.template]?.[0] ?? 'Research report'}
            {r.depth && r.depth !== 'standard' && ` · ${DEPTHS[r.depth][1]}`}
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-balance">{r.title}</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-balance text-muted-foreground italic">{r.question}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            {o.sources.length} source{o.sources.length === 1 ? '' : 's'} · {o.model} · {new Date(o.created_at).toLocaleDateString()}
          </p>
        </header>
        {contents.length > 1 && (
          <nav aria-label="Contents" className="mb-8 rounded-lg border bg-muted/30 px-5 py-4">
            <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Contents</p>
            <ol className="mt-2 space-y-0.5 text-sm">
              {contents.map((h, i) => (
                <li key={i}>
                  <button type="button" onClick={() => goTo(i)} className="flex w-full cursor-pointer gap-3 rounded px-1 py-0.5 text-left transition-colors hover:bg-accent">
                    <span className="w-5 shrink-0 text-right tabular-nums">{i + 1}.</span>
                    <span>{h}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}
        {r.intro && (
          <div className="indent-8 text-justify">
            <Rich text={r.intro} />
          </div>
        )}
        {r.sections.map((s, i) => (
          <section key={s.id} className="mt-8">
            <h2 id={anchor(i)} className={heading}>
              <span className="tabular-nums">{i + 1}.</span>
              <span className="flex-1">{s.heading}</span>
              {s.status === 'running' ? <Spinner kind="make" className="size-4 shrink-0" /> : s.status === 'pending' ? <Clock className="size-4 shrink-0 text-muted-foreground" aria-label="Not written yet" /> : s.status === 'error' ? <AlertTriangle className="size-4 shrink-0 text-destructive" aria-label="Failed" /> : null}
            </h2>
            {s.status === 'error' && <p className="mt-2 text-xs text-destructive">{s.error}</p>}
            <div className={cn('mt-3 space-y-2.5', s.status !== 'done' && 'opacity-60')}>
              {chunks(s.points ?? []).map((ps, k) => (
                <Paragraph key={k} points={ps} nums={numbered[i].points.slice(k * PER_PARAGRAPH, (k + 1) * PER_PARAGRAPH)} />
              ))}
            </div>
            {s.table && <TableBlock t={s.table} num={++tables} n={numbered[i].table} word={w.table} />}
            {s.figure && (
              <figure className="my-6 text-center">
                <ZoomImage src={`/api/uploads/${s.figure.id}`} alt={`Figure from ${s.figure.source}`} className="mx-auto max-h-80 max-w-full rounded-md border bg-white object-contain p-2" />
                <figcaption className="mt-2 text-xs text-muted-foreground">
                  <span className="font-semibold">
                    {w.figure} {++figures}.
                  </span>{' '}
                  {w.from} {s.figure.source}
                  {s.figure.page ? `, ${w.page} ${s.figure.page}` : ''}
                </figcaption>
              </figure>
            )}
            {/* a mind map view from before reports left them to Studio (server research.ts uiOf): hidden, it repeated the Studio map */}
            {s.ui && !/"type"\s*:\s*"mindmap"/.test(s.ui) && (
              <div className="my-6">
                <UiBlock text={s.ui} fallback={null} />
              </div>
            )}
            {s.made ? (
              <div className="my-6">
                <StudioItem id={s.made} notebookId={notebookId} map />
              </div>
            ) : (
              s.suggest && <Suggestion notebookId={notebookId} o={o} section={s} />
            )}
          </section>
        ))}
        {r.conclusion && (
          <section className="mt-8">
            <h2 id={anchor(r.sections.length)} className={heading}>
              <span className="tabular-nums">{r.sections.length + 1}.</span>
              <span className="flex-1">{r.conclusionHeading ?? 'Conclusion'}</span>
            </h2>
            <div className="mt-3 indent-8 text-justify">
              <Rich text={r.conclusion} />
            </div>
          </section>
        )}
        {refs.length > 0 && (
          <footer className="mt-10 border-t pt-5">
            <h2 className="text-sm font-semibold tracking-widest text-muted-foreground uppercase">Sources</h2>
            <ol className="mt-2 space-y-1 text-sm">
              {refs.map((line, i) => (
                <li key={line} className="flex gap-2">
                  <span className="w-7 shrink-0 text-right text-muted-foreground tabular-nums">[{i + 1}]</span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          </footer>
        )}
      </article>
      <p className="mx-auto max-w-3xl text-xs text-muted-foreground">Click a [n] to see the passage it came from. ⚠ marks a point whose passage was not found in the source: check it before trusting it. Figures are pictures of the sources, from where the section's passages are. The opening and the conclusion are written from the sections only.</p>
    </div>
  );
}
