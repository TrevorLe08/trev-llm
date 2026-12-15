import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { toast } from 'sonner';
import { AlertTriangle, ArrowRight, ChevronDown, ChevronRight, ExternalLink, FileText, Globe, GraduationCap, Newspaper, Square, Telescope, Zap, type LucideIcon } from 'lucide-react';
import { api } from '@/api/client.ts';
import { notebookQuery, queryClient } from '@/api/queries.ts';
import { AUTO } from '@/state/models.ts';
import { guard, showError, useStore } from '@/state/store.ts';
import { useDestination } from '@/state/privacy.ts';
import type { NotebookView, Round } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import Markdown from '@/components/chat/Markdown.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { Suggest } from '@/components/notebooks/StudioDialogs.tsx';

// Search the web for sources (server chat/web-research.ts, plan N7), as Gemini Notebook does it: a box at the top of
// the sources, a fast or deep research run in the background, a card with what it found (Delete / Import), and Discover
// sources, which takes the panel's place to tick what to import.
type Kind = 'web' | 'news' | 'academic';
type Mode = 'fast' | 'deep';
export type Item = { url: string; title: string; snippet: string; content?: string; engine: string; about?: string; cited?: boolean; abstractOnly?: boolean; paper?: { pdfUrl: string | null; citations: number | null } };
export type Job = {
  id: string;
  query: string;
  kind: Kind;
  mode: Mode;
  status: 'running' | 'done' | 'error' | 'asking';
  asks?: string[];
  step: number;
  steps: number;
  label: string;
  summary: string;
  items: Item[];
  report?: { title: string; text: string };
  searched: string[];
  notes: string[];
  error?: string;
};
// The searches the AI wrote and sent, folded: what to look at when little or nothing came back.
function Searched({ job }: { job: Job }) {
  if (!job.searched?.length) return null;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer hover:text-foreground">Searched for ({job.searched.length})</summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {job.searched.map((q, i) => (
          <li key={i}>{q}</li>
        ))}
      </ul>
    </details>
  );
}
const KINDS: Record<Kind, [string, LucideIcon]> = { web: ['Web', Globe], academic: ['Academic', GraduationCap], news: ['News', Newspaper] };
const MODES: Record<Mode, [string, LucideIcon, string]> = {
  fast: ['Search', Zap, 'About ten sources in under a minute. Works with Auto: then the words you type are searched as they are.'],
  deep: ['Deep research', Telescope, 'Plans, searches, reads the pages and writes a report on them, in a few minutes. Needs a model picked in the top bar.'],
};
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const researchKey = (notebookId: string) => ['web-research', notebookId];
// The notebook's research, asked again every second while it runs.
export function useWebResearch(notebookId: string, enabled = true) {
  return useQuery({
    queryKey: researchKey(notebookId),
    enabled,
    queryFn: () => api<Job | null>(`/notebooks/${notebookId}/web/research`),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 1000 : false),
  }).data;
}
const setJob = (notebookId: string, job: Job | null) => queryClient.setQueryData(researchKey(notebookId), job);
export async function dropResearch(notebookId: string) {
  await guard(() => api(`/notebooks/${notebookId}/web/research`, 'DELETE'));
  setJob(notebookId, null);
}
// Pages (and a report, as a note) read and added as sources; answers what could not be read, or null if it all failed.
export async function importPages(notebookId: string, items: Pick<Item, 'url' | 'title' | 'engine' | 'content' | 'paper'>[], report?: Job['report']) {
  const r = await guard(() =>
    api<{ view: NotebookView; failed: { url: string; error: string }[] }>(`/notebooks/${notebookId}/web/import`, 'POST', {
      items: items.map((i) => ({ url: i.url, title: i.title, engine: i.engine, ...(i.content && { content: i.content }), paper: i.paper })),
      report,
    }),
  );
  if (!r) return null;
  queryClient.setQueryData(notebookQuery(notebookId).queryKey, r.view);
  void queryClient.invalidateQueries({ queryKey: ['notebooks'] });
  const added = items.length - r.failed.length + (report ? 1 : 0);
  if (added) toast.success(`${added} source${added === 1 ? '' : 's'} added`);
  return r.failed;
}
// What is ticked of the research; the research put away once all of it was added.
export async function importResearch(notebookId: string, items: Item[], report?: Job['report']) {
  const failed = await importPages(notebookId, items, report);
  if (failed && !failed.length) await dropResearch(notebookId);
  return failed;
}

// Searches the model in the top bar suggests from the sources' names, once "Suggest searches" is clicked: only their
// names are sent (the server keeps the answer until they change), and a cloud model is asked about first.
function Suggestions({ notebookId, onPick }: { notebookId: string; onPick: (q: string) => void }) {
  const { provider, blocked } = useDestination();
  const sources = useQuery(notebookQuery(notebookId)).data?.sources.length ?? 0;
  if (!sources) return null;
  const get = async () => {
    const { providerId, model } = useStore.getState();
    if (!model || model === AUTO) return void showError('Pick a model in the top bar first: Auto cannot suggest searches.'), null;
    if (blocked) return void showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`), null;
    if (provider?.location === 'cloud') {
      const ok = await ask({
        title: `Send to ${provider.name}?`,
        description: `${provider.name} is a cloud provider: the names of this notebook's ${sources} source${sources === 1 ? '' : 's'} will leave this computer so that it can suggest searches. Their text is not sent.`,
        confirm: 'Send',
      });
      if (ok === null) return null;
    }
    return guard(() => api<string[]>(`/notebooks/${notebookId}/web/suggestions`, 'POST', { providerId, model }));
  };
  return (
    <div className="flex justify-center">
      <Suggest label="Suggest searches" title="The model in the top bar reads the names of the sources and suggests searches for what they leave out" get={get} onPick={onPick} />
    </div>
  );
}

function Pill<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string, LucideIcon, string?][]; onChange: (v: T) => void; label: string }) {
  const [name, Icon] = options.find((o) => o[0] === value)!.slice(1) as [string, LucideIcon];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 min-w-0 shrink gap-1 rounded-full px-2 text-xs" aria-label={label}>
          <Icon className="size-3.5" /> <span className="truncate">{name}</span> <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-72">
        {options.map(([v, text, I, about]) => (
          <DropdownMenuItem key={v} onSelect={() => onChange(v)} className={cn('items-start', v === value && 'bg-accent')}>
            <I className="mt-0.5" />
            <span>
              <span className="block">{text}</span>
              {about && <span className="block text-xs text-muted-foreground">{about}</span>}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The box at the top of the sources, and under it the card of the research that runs or is done. In the add-sources
// dialog (inDialog): no card, a line while another search runs, and searches the model suggests from the sources.
export function SearchBox({ notebookId, onDiscover, inDialog, onStarted }: { notebookId: string; onDiscover?: () => void; inDialog?: boolean; onStarted?: () => void }) {
  const job = useWebResearch(notebookId);
  const kinds = useQuery({ queryKey: ['search-kinds'], queryFn: () => api<Kind[]>('/search/kinds') }).data ?? ['web'];
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('web');
  const [mode, setMode] = useState<Mode>('fast');
  const { provider, blocked } = useDestination();
  const [busy, setBusy] = useState(false);
  const running = job?.status === 'running';
  const current = kinds.includes(kind) ? kind : kinds[0];

  const start = async () => {
    const { providerId, model } = useStore.getState();
    const auto = !model || model === AUTO;
    if (!query.trim() || running) return;
    if (mode === 'deep' && auto) return showError('Pick a model in the top bar first: Deep research needs one to plan, read and write.');
    if (!auto && blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
    setBusy(true);
    const j = await guard(() => api<Job>(`/notebooks/${notebookId}/web/research`, 'POST', { query, kind: current, mode, ...(auto ? {} : { providerId, model }) }));
    setBusy(false);
    if (j) {
      setJob(notebookId, j);
      setQuery('');
      onStarted?.();
    }
  };

  return (
    <div className="space-y-2">
      <form
        className="rounded-xl border bg-muted/30 p-2 focus-within:border-ring"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void start();
            }
          }}
          rows={1}
          placeholder="Search the web for new sources"
          aria-label="Search the web for new sources"
          className="field-sizing-content max-h-32 min-h-8 w-full resize-none bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-1.5">
          {kinds.length > 1 && <Pill label="Kind of source" value={current} onChange={setKind} options={kinds.map((k) => [k, ...KINDS[k]])} />}
          <Pill label="How to search" value={mode} onChange={setMode} options={(['fast', 'deep'] as const).map((m) => [m, ...MODES[m]])} />
          <Button type="submit" variant="ghost" size="icon-sm" className="ml-auto shrink-0 rounded-full" disabled={!query.trim() || running || busy} aria-label="Search">
            {busy ? <Spinner kind="busy" /> : <ArrowRight />}
          </Button>
        </div>
      </form>
      {inDialog ? (
        <>
          {running && <p className="text-center text-xs text-muted-foreground">Searching is off while another search runs: wait for it or stop it.</p>}
          <Suggestions notebookId={notebookId} onPick={setQuery} />
        </>
      ) : (
        job && onDiscover && <ResultCard notebookId={notebookId} job={job} onDiscover={onDiscover} />
      )}
    </div>
  );
}

function ItemIcon({ item, className }: { item: Item; className?: string }) {
  const Icon = item.paper ? GraduationCap : Globe;
  return <Icon className={cn('size-4 shrink-0 text-muted-foreground', className)} />;
}

// A deep research too vague to plan asks first, once: the answers (or none, to search the words as typed) start it again.
function Asking({ notebookId, job }: { notebookId: string; job: Job }) {
  const [answers, setAnswers] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (text: string) => {
    const { providerId, model } = useStore.getState();
    if (!model || model === AUTO) return showError('Pick a model in the top bar first: Deep research needs one to plan, read and write.');
    setBusy(true);
    const j = await guard(() => api<Job>(`/notebooks/${notebookId}/web/research`, 'POST', { query: job.query, kind: job.kind, mode: 'deep', answers: text, providerId, model }));
    setBusy(false);
    if (j) setJob(notebookId, j);
  };
  return (
    <div className="space-y-2 rounded-xl border px-3 py-2.5 text-sm">
      <p className="font-medium">Before the deep research on “{job.query}”:</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {job.asks?.map((q, i) => (
          <li key={i}>{q}</li>
        ))}
      </ul>
      <textarea
        value={answers}
        onChange={(e) => setAnswers(e.target.value)}
        rows={2}
        placeholder="Your answer"
        aria-label="Your answer to the questions"
        className="w-full resize-none rounded-md border bg-transparent px-2 py-1 text-sm outline-none focus:border-ring"
      />
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void dropResearch(notebookId)}>
          Cancel
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void go('')} title="Plan the research from the words typed, without answering">
          Research anyway
        </Button>
        <Button size="sm" disabled={busy || !answers.trim()} onClick={() => void go(answers)}>
          {busy && <Spinner kind="busy" />} Continue
        </Button>
      </div>
    </div>
  );
}

function ResultCard({ notebookId, job, onDiscover }: { notebookId: string; job: Job; onDiscover: () => void }) {
  const [importing, setImporting] = useState(false);
  if (job.status === 'asking') return <Asking notebookId={notebookId} job={job} />;
  if (job.status === 'running')
    return (
      <div className="flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm" role="status">
        <Spinner kind="make" className="size-4" />
        <span className="min-w-0 flex-1 truncate">
          {job.label}…{job.step > 0 && <span className="text-muted-foreground"> · step {job.step}/{job.steps}</span>}
        </span>
        <Button variant="ghost" size="icon-xs" onClick={() => void dropResearch(notebookId)} aria-label="Stop the search" title="Stop">
          <Square className="fill-current" />
        </Button>
      </div>
    );
  if (job.status === 'error')
    return (
      <div className="space-y-2 rounded-xl border border-destructive/40 px-3 py-2.5 text-sm">
        <p className="flex gap-2 text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {job.error}
        </p>
        <Searched job={job} />
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => void dropResearch(notebookId)}>
            Dismiss
          </Button>
        </div>
      </div>
    );
  const more = job.items.length - (job.report ? 0 : 3);
  const take = async () => {
    setImporting(true);
    const failed = await importResearch(notebookId, job.items, job.report);
    setImporting(false);
    if (failed?.length) onDiscover(); // shown there, in red, with why
  };
  return (
    <div className="rounded-xl border bg-card text-sm shadow-xs">
      <button type="button" onClick={onDiscover} className="w-full cursor-pointer space-y-1.5 rounded-t-xl px-3 pt-2.5 pb-1 text-left hover:bg-accent/40">
        <p className="font-medium">{job.mode === 'deep' ? 'Deep research complete!' : 'Search complete!'}</p>
        {job.report ? (
          <span className="flex items-start gap-2">
            <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="line-clamp-2">{job.report.title}</span>
              <span className="block text-xs text-muted-foreground">based on {job.items.filter((i) => i.cited).length} cited sources</span>
            </span>
          </span>
        ) : (
          job.items.slice(0, 3).map((i) => (
            <span key={i.url} className="flex items-center gap-2">
              <ItemIcon item={i} />
              <span className="min-w-0 flex-1 truncate">
                {i.title} <span className="text-muted-foreground">{i.about ?? host(i.url)}</span>
              </span>
            </span>
          ))
        )}
        {more > 0 && <span className="block text-xs text-muted-foreground hover:underline">+ {more} more source{more === 1 ? '' : 's'}</span>}
      </button>
      <div className="flex items-center justify-end gap-1 px-2 pb-2">
        <Button variant="ghost" size="sm" disabled={importing} onClick={() => void dropResearch(notebookId)}>
          Delete
        </Button>
        <Button size="sm" disabled={importing} onClick={() => void take()}>
          {importing && <Spinner kind="busy" />} Import
        </Button>
      </div>
    </div>
  );
}

// Discover sources: the research in full, in the panel's place, to tick what to import.
export function Discover({ notebookId, onBack }: { notebookId: string; onBack: () => void }) {
  const job = useWebResearch(notebookId);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [withReport, setWithReport] = useState(true);
  const [tab, setTab] = useState<'cited' | 'other'>('cited');
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<{ url: string; error: string }[]>([]);
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    if (job === null) onBack(); // imported or put away
  }, [job, onBack]);
  if (!job || job.status !== 'done') return null;
  const ticked = picked ?? new Set(job.items.map((i) => i.url));
  const shown = job.report ? job.items.filter((i) => !!i.cited === (tab === 'cited')) : job.items;
  const cited = job.items.filter((i) => i.cited).length;
  const allShown = shown.length > 0 && shown.every((i) => ticked.has(i.url));
  const toggle = (urls: string[], on: boolean) => setPicked(new Set(on ? [...ticked, ...urls] : [...ticked].filter((u) => !urls.includes(u))));
  const report = job.report && withReport ? job.report : undefined;
  const take = async () => {
    setImporting(true);
    const f = await importResearch(notebookId, job.items.filter((i) => ticked.has(i.url)), report);
    setImporting(false);
    if (f?.length) {
      setFailed(f);
      setPicked(new Set(f.map((x) => x.url)));
      if (report) setWithReport(false); // added already
    }
  };

  return (
    <div className="flex min-h-full flex-col gap-3 p-4">
      <nav className="flex items-center gap-1 text-sm" aria-label="Breadcrumb">
        <button type="button" onClick={onBack} className="cursor-pointer text-muted-foreground hover:text-foreground hover:underline">
          Sources
        </button>
        <ChevronRight className="size-3.5 text-muted-foreground" />
        <span className="font-medium">Discover sources</span>
      </nav>
      <p className="rounded-xl border bg-muted/30 px-3 py-2 text-sm">{job.query}</p>
      {job.report ? (
        <div className="rounded-xl border">
          <div className="flex items-start gap-2 px-3 py-2.5">
            <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
            <button type="button" onClick={() => setOpen(!open)} className="min-w-0 flex-1 cursor-pointer text-left" aria-expanded={open}>
              <span className="block text-sm font-medium">{job.report.title}</span>
              <span className="block text-xs text-muted-foreground">
                based on {cited} cited sources · {open ? 'hide' : 'read'} the report
              </span>
            </button>
            <Checkbox checked={withReport} onCheckedChange={(v) => setWithReport(v === true)} aria-label="Import the report as a note" />
          </div>
          {open && (
            <div className="max-h-[45vh] overflow-y-auto border-t px-3 py-2 text-sm">
              <Markdown text={job.report.text} />
            </div>
          )}
        </div>
      ) : (
        job.summary && <p className="text-sm text-muted-foreground">{job.summary}</p>
      )}
      {job.report && (
        <div role="tablist" aria-label="Sources of the report" className="flex gap-1">
          {(['cited', 'other'] as const).map((t) => (
            <Button key={t} role="tab" aria-selected={tab === t} size="sm" variant={tab === t ? 'secondary' : 'ghost'} onClick={() => setTab(t)}>
              {t === 'cited' ? 'Cited in the report' : 'Not cited'} <span className="text-xs text-muted-foreground">{t === 'cited' ? cited : job.items.length - cited}</span>
            </Button>
          ))}
        </div>
      )}
      <label className="flex cursor-pointer items-center gap-2 px-2 text-sm text-muted-foreground">
        <span className="flex-1">Select all</span>
        <Checkbox checked={allShown} onCheckedChange={(v) => toggle(shown.map((i) => i.url), v === true)} aria-label="Select all" />
      </label>
      <ul className="min-h-0 flex-1 space-y-0.5">
        {shown.map((i) => (
          <PageRow key={i.url} item={i} ticked={ticked.has(i.url)} why={failed.find((f) => f.url === i.url)?.error} onTick={(on) => toggle([i.url], on)} />
        ))}
      </ul>
      {job.notes.length > 0 && <p className="text-xs text-muted-foreground">{job.notes.join('; ')}</p>}
      <Searched job={job} />
      <div className="sticky bottom-0 -mx-4 flex items-center gap-2 border-t bg-background px-4 py-2.5">
        <span className="flex-1 text-xs text-muted-foreground">
          {report ? 'The report and ' : ''}
          {ticked.size} source{ticked.size === 1 ? '' : 's'} selected
        </span>
        <Button size="sm" disabled={importing || (!ticked.size && !report)} onClick={() => void take()}>
          {importing && <Spinner kind="busy" />} Import
        </Button>
      </div>
    </div>
  );
}

// One page found, to tick for import; why: it could not be read.
function PageRow({ item: i, ticked, why, onTick }: { item: Item; ticked: boolean; why?: string; onTick: (on: boolean) => void }) {
  return (
    <li>
      <label className={cn('flex cursor-pointer gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50', why && 'bg-destructive/10')}>
        <ItemIcon item={i} className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-sm">
            <span className="truncate">{i.title}</span>
            {i.abstractOnly && (
              <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                Abstract only
              </span>
            )}
            <a href={i.url} target="_blank" rel="noreferrer" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={(e) => e.stopPropagation()} aria-label={`Open ${i.title} in the browser`}>
              <ExternalLink className="size-3" />
            </a>
          </span>
          <span className="line-clamp-2 text-xs text-muted-foreground">
            {host(i.url)}
            {i.about || i.snippet ? ` · ${i.about ?? i.snippet}` : ''}
          </span>
          {i.paper && <span className="text-[11px] text-muted-foreground">{i.paper.pdfUrl ? 'Open PDF' : 'No open PDF known'}</span>}
          {why && <span className="block text-xs text-destructive">{why}</span>}
        </span>
        <Checkbox className="mt-0.5" checked={ticked} onCheckedChange={(v) => onTick(v === true)} aria-label={`Import ${i.title}`} />
      </label>
    </li>
  );
}

// One page however it was linked, as the server's normalUrl (web-research.ts) without its tracking parameters.
const samePage = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
const queryOf = (args: string) => {
  try {
    return String(JSON.parse(args).query ?? '').trim();
  } catch {
    return '';
  }
};
// The pages a notebook chat's search found (server web-research.ts findSourcesTool), or an agent's nb_find_sources in
// any chat, under its reply, to tick and import as in Discover sources. Only while that search is still the notebook's
// (one at a time: a newer one, Delete or Import puts it away), and only once it is done.
export function FoundInChat({ rounds }: { rounds: Round[] }) {
  const call = rounds.flatMap((r) => r.calls).findLast((c) => (c.name === 'notebook_find_sources' || c.name === 'nb_find_sources') && c.status === 'done');
  // an agent's search names its notebook in its result (server agent/notebooks.ts)
  const notebookId = useParams().notebookId ?? call?.result?.match(/\(notebook id (\S+)\)/)?.[1] ?? '';
  const job = useWebResearch(notebookId, !!notebookId && !!call);
  const view = useQuery({ ...notebookQuery(notebookId), enabled: !!notebookId && !!call }).data;
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [failed, setFailed] = useState<{ url: string; error: string }[]>([]);
  const [importing, setImporting] = useState(false);
  if (!call || job?.status !== 'done' || job.query !== queryOf(call.args) || !job.items.length) return null;
  // what the agent already added is not offered again (kept under the address it was read from: "…/cpu-cache/")
  const have = new Set(view?.sources.flatMap((s) => (s.url ? [samePage(s.url)] : [])));
  const items = job.items.filter((i) => !have.has(samePage(i.url)));
  if (!items.length) return null;
  const ticked = picked ?? new Set(items.map((i) => i.url));
  const toggle = (url: string, on: boolean) => setPicked(new Set(on ? [...ticked, url] : [...ticked].filter((u) => u !== url)));
  const take = async () => {
    setImporting(true);
    const f = await importResearch(notebookId, items.filter((i) => ticked.has(i.url)));
    setImporting(false);
    if (f?.length) {
      setFailed(f);
      setPicked(new Set(f.map((x) => x.url)));
    }
  };
  return (
    <div className="rounded-xl border bg-card/40 text-sm">
      <p className="flex items-center gap-2 px-4 py-2.5">
        <Globe className="size-4 shrink-0 text-primary" />
        <span className="flex-1 font-medium">
          Sources found on the web{call.name === 'nb_find_sources' && view ? ` for ${view.notebook.name}` : ''}
        </span>
        <span className="text-xs text-muted-foreground">Not added yet</span>
      </p>
      <ul className="space-y-0.5 border-t px-2 py-2">
        {items.map((i) => (
          <PageRow key={i.url} item={i} ticked={ticked.has(i.url)} why={failed.find((f) => f.url === i.url)?.error} onTick={(on) => toggle(i.url, on)} />
        ))}
      </ul>
      <div className="flex items-center gap-2 border-t px-4 py-2">
        <span className="flex-1 text-xs text-muted-foreground">
          {ticked.size} of {items.length} selected
        </span>
        <Button variant="ghost" size="sm" disabled={importing} onClick={() => void dropResearch(notebookId)}>
          Delete
        </Button>
        <Button size="sm" disabled={importing || !ticked.size} onClick={() => void take()}>
          {importing && <Spinner kind="busy" />} Import
        </Button>
      </div>
    </div>
  );
}
