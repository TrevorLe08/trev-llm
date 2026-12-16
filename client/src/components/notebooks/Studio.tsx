import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useMatch, useNavigate } from 'react-router';
import { AlertTriangle, Check, ListFilter, RotateCcw, ChartNoAxesCombined, ChevronDown, CircleHelp, FileText, GraduationCap, Info, Layers, ListChecks, MessageSquare, Mic, MoreVertical, Network, Pencil, Podcast, Presentation, Table2, Trash2, Clapperboard, Columns3, FileSearch } from 'lucide-react';
import { api } from '@/api/client.ts';
import { conversationsQuery, notebookQuery, queryClient, studioQuery } from '@/api/queries.ts';
import type { Cited, CompareContent, ResearchContent, InfographicContent, NotebookView, Podcast as PodcastContent, StudioCard, StudioOptions, StudioOutput } from '@/types.ts';
import PodcastPlayer from '@/components/notebooks/PodcastPlayer.tsx';
import VideoPlayer from '@/components/notebooks/VideoPlayer.tsx';
import { send } from '@/state/chat.ts';
import { chatPath } from '@/lib/paths.ts';
import { fmtUsd, studioItemCost } from '@/lib/cost.ts';
import { studioByChat } from '@/lib/studio-tokens.ts';
import { AUTO, usePrices } from '@/state/models.ts';
import { confirmCloudSend, useDestination } from '@/state/privacy.ts';
import { guard, showError, useStore } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { fmtDate } from '@/components/layout/OverviewCard.tsx';
import { Infographic } from '@/components/notebooks/Infographic.tsx';
import { MindMap } from '@/components/notebooks/MindMap.tsx';
import { SlideDeck } from '@/components/notebooks/SlideDeck.tsx';
import type { DeckView } from '@/components/notebooks/HtmlSlide.tsx';
import { DataTable, Faq, Flashcards, KeyPoints, Quiz, StudyGuide, SummaryView, unverified } from '@/components/notebooks/StudyViews.tsx';
import { CreateDialog, PromptDialog, type StudioKind } from '@/components/notebooks/StudioDialogs.tsx';
import { CompareDialog, CompareTable, type Who } from '@/components/notebooks/Compare.tsx';
import { ResearchDialog, ResearchView } from '@/components/notebooks/Research.tsx';
import OutlineReview from '@/components/notebooks/OutlineReview.tsx';
import { onReply } from '@/components/ui-intelligent/compose.ts';

// What Studio can make; the server has the request and JSON shape of each (server/src/chat/studio.ts).
// text: the colour of its icon; bg: of the tile behind it. The rest is what its dialog asks (StudioDialogs.tsx).
const FOCUS = 'What should it focus on?';
const KINDS: StudioKind[] = [
  { kind: 'keypoints', label: 'Key points', icon: ListChecks, bg: 'bg-amber-500/15', text: 'text-amber-500', hidden: true, topic: { label: FOCUS, hints: ['Only the chapter on memory', 'What I need for the final exam', 'Explain it for a beginner'] } },
  {
    kind: 'flashcards',
    label: 'Flashcards',
    icon: Layers,
    bg: 'bg-violet-500/15',
    text: 'text-violet-500',
    count: 'cards',
    difficulty: true,
    topic: { label: FOCUS, hints: ['Keep the cards to one source, e.g. "the chapter on cache"', 'Focus on one topic, like "how RAM works"', 'Keep the front short (1-5 words) so it is easy to remember'] },
  },
  {
    kind: 'quiz',
    label: 'Quiz',
    icon: CircleHelp,
    bg: 'bg-sky-500/15',
    text: 'text-sky-500',
    count: 'questions',
    most: 50,
    difficulty: true,
    extend: true,
    types: true,
    topic: { label: FOCUS, hints: ['A quiz to get me ready for the exam on chapter 2', 'Only about one source, e.g. "the lecture notes"', 'Only the key concepts, not the details'] },
  },
  { kind: 'summary', label: 'Summary', icon: FileText, bg: 'bg-emerald-500/15', text: 'text-emerald-500', hidden: true, count: 'parts', reads: 30_000, topic: { label: FOCUS, hints: ['A one-page summary of chapter 3', 'Only the parts about memory', 'Short, in bullet points'] } },
  { kind: 'studyguide', label: 'Study guide', icon: GraduationCap, bg: 'bg-rose-500/15', text: 'text-rose-500', reads: 30_000, extras: true, topic: { label: FOCUS, hints: ['A guide for the midterm', 'The terms I keep mixing up', 'With examples for each concept'] } },
  { kind: 'faq', label: 'FAQ', icon: MessageSquare, bg: 'bg-teal-500/15', text: 'text-teal-500', hidden: true, topic: { label: FOCUS, hints: ['Questions a beginner would ask', 'Only about one source', 'The questions likely in the exam'] } },
  {
    kind: 'infographic',
    label: 'Infographic',
    icon: ChartNoAxesCombined,
    bg: 'bg-pink-500/15',
    text: 'text-pink-500',
    detail: true,
    topic: { label: FOCUS, hints: ['The main numbers and ideas of chapter 2', 'How a computer reads an instruction, step by step', 'Compare two kinds of memory'] },
  },
  {
    kind: 'mindmap',
    label: 'Mind map',
    icon: Network,
    bg: 'bg-cyan-500/15',
    text: 'text-cyan-500',
    count: 'branches',
    topic: { label: FOCUS, hints: ['Only the chapter on memory', 'The key terms and how they connect', 'A map to revise from before the exam'] },
  },
  {
    kind: 'slides',
    label: 'Slides',
    icon: Presentation,
    bg: 'bg-indigo-500/15',
    text: 'text-indigo-500',
    count: 'slides',
    topic: { label: FOCUS, hints: ['A 10-minute talk on how memory works', 'For an audience that is new to the subject', 'One slide for each chapter'] },
  },
  {
    kind: 'video',
    label: 'Video',
    icon: Clapperboard,
    bg: 'bg-red-500/15',
    text: 'text-red-500',
    length: true,
    narrator: true,
    reads: 30_000,
    topic: { label: FOCUS, hints: ['A 5-minute explainer of chapter 2', 'For someone new to the subject, with everyday examples', 'Only the steps of the main process'] },
  },
  {
    kind: 'podcast',
    label: 'Podcast',
    icon: Podcast,
    bg: 'bg-violet-500/15',
    text: 'text-violet-500',
    podcast: true,
    reads: 30_000,
    topic: { label: FOCUS, hints: ['Only chapter 3, for the exam next week', 'Explain it for a beginner, with everyday examples', 'Argue both sides of the main question'] },
  },
  {
    kind: 'compare',
    label: 'Compare table',
    icon: Columns3,
    bg: 'bg-lime-500/15',
    text: 'text-lime-600',
    topic: { label: 'Research question', hints: [] }, // its own dialog (Compare.tsx)
  },
  {
    kind: 'research',
    label: 'Research report',
    icon: FileSearch,
    bg: 'bg-teal-500/15',
    text: 'text-teal-600',
    topic: { label: 'Research question', hints: [] }, // its own dialog (Research.tsx)
  },
  {
    kind: 'table',
    label: 'Data table',
    hidden: true,
    icon: Table2,
    bg: 'bg-orange-500/15',
    text: 'text-orange-500',
    topic: { label: 'Describe the table you want', hints: ['The key terms, with columns: term, meaning, example', 'Every algorithm in the sources with its complexity and use', 'The main findings of each source: source, claim, evidence'] },
  },
];
export const kindOf = (kind: string) => KINDS.find((k) => k.kind === kind) ?? KINDS[0];
// The tiles in groups, so what to make is found by what it is for (every kind not hidden is in one).
const GROUPS: [string, string[]][] = [
  ['Study', ['flashcards', 'quiz', 'studyguide']],
  ['Present', ['mindmap', 'infographic', 'slides', 'video', 'podcast']],
  ['Analyse', ['compare', 'research']],
];
const SPLIT = new Set(['summary', 'studyguide']);

// Studio on the notebook page: a tile opens the dialog of what to make (from which sources, how), made with the model
// in the top bar; below, what was made (newest first; one being made updates by itself), each with a ⋮ menu.
// The items that open while being made: they fill in part by part.
const LIVE = new Set(['compare', 'research']);

export default function Studio({ notebookId, sources, onOpenNote }: { notebookId: string; sources: NotebookView['sources']; onOpenNote?: (id: string) => void }) {
  const { data: outputs = [] } = useQuery(studioQuery(notebookId));
  // a research report saved its note in the background: the sources list gets it (once per note, so a deleted one is not fetched for again)
  const fetched = useRef(new Set<string>());
  useEffect(() => {
    const fresh = outputs.flatMap((o) => (o.kind === 'research' && (o.content as unknown as ResearchContent | null)?.noteId) || []).filter((id) => !fetched.current.has(id) && !sources.some((s) => s.id === id));
    if (!fresh.length) return;
    fresh.forEach((id) => fetched.current.add(id));
    void queryClient.invalidateQueries({ queryKey: notebookQuery(notebookId).queryKey });
  }, [outputs, sources, notebookId]);
  const prices = usePrices();
  const studioTotal = studioByChat(outputs, prices).total;
  const { provider, blocked } = useDestination();
  const [open, setOpen] = useState<StudioOutput | null>(null);
  const [show, setShow] = useState<string[]>([]); // the kinds the list is narrowed to; none: all
  const made = [...new Set(outputs.map((o) => o.kind))];
  const only = show.filter((k) => made.includes(k)); // the last of a kind deleted: not asked for any more
  const [creating, setCreating] = useState<StudioKind | null>(null);
  const [prompt, setPrompt] = useState<StudioOutput | null>(null);
  const [reviewing, setReviewing] = useState<StudioOutput | null>(null); // slides waiting for review (status outline)
  const save = (list: StudioOutput[] | undefined) => list && queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
  const navigate = useNavigate();
  const chatId = useMatch('/notebooks/:notebookId/chat/:conversationId')?.params.conversationId;
  const { data: chats = [] } = useQuery(conversationsQuery(''));

  // A question about a quiz goes to the chat open beside it, else this notebook's latest chat (newest first), else a new one.
  const explain = async (text: string) => {
    const target = chatId ?? chats.find((c) => c.notebook_id === notebookId && c.agent_dir == null)?.id;
    if (useStore.getState().streaming) return showError('Wait for the reply being written to finish.');
    if (!useStore.getState().model) return showError('No model selected');
    if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
    if (!(await confirmCloudSend(provider, 0, undefined, target ? undefined : notebookId))) return;
    setOpen(null);
    if (target) navigate(chatPath(target, null, notebookId));
    void send(target, text, [], (id) => navigate(chatPath(id, null, notebookId)), undefined, notebookId);
  };
  const saveCards = async (o: StudioOutput, cards: StudioCard[]) => {
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'PATCH', { cards }));
    save(list);
    return !!list;
  };

  // the model in the top bar, once it may be used: made in the chat that is open (its tokens are counted there)
  const ready = async (): Promise<Who | null> => {
    const { providerId, model } = useStore.getState();
    if (!model || model === AUTO) return void showError('Pick a model in the top bar first: Auto cannot choose one for Studio.'), null;
    if (blocked) return void showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`), null;
    if (!(await confirmCloudSend(provider, 0, undefined, notebookId))) return null;
    return { providerId, model, conversationId: chatId };
  };
  // true when it started (the dialog closes)
  const make = async (kind: string, options: StudioOptions) => {
    const who = await ready();
    if (!who) return false;
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio`, 'POST', { kind, ...who, options: { ...options, ui: useStore.getState().intelligentUi || undefined } }));
    save(list);
    return !!list;
  };
  const remove = async (o: StudioOutput) => {
    if (o.status === 'done' && (await ask({ title: 'Delete this?', description: `"${o.title}" will be deleted.`, confirm: 'Delete', destructive: true })) === null) return;
    save(await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'DELETE')));
  };
  // a podcast's script or a video's narration read aloud anew (after a failure, or with another voice model)
  const record = async (o: StudioOutput) => save(await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}/record`, 'POST', {})));
  // a failed one made again in its place, with its model and choices (a podcast or video with its script: read aloud again)
  const retry = async (o: StudioOutput) => save(await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}/retry`, 'POST', {})));
  const rename = async (o: StudioOutput) => {
    const title = (await ask({ title: 'Rename', input: o.title, confirm: 'Rename' }))?.trim();
    if (title && title !== o.title) save(await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'PATCH', { title })));
  };

  return (
    <section>
      <h2 className="font-medium">Studio</h2>
      <p className="mt-1 text-xs text-muted-foreground">Made from your sources with the model in the top bar.</p>
      <div className="mt-3 space-y-3">
        {GROUPS.map(([group, kinds]) => (
          <div key={group}>
            <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{group}</h3>
            <div className="grid grid-cols-2 gap-2">
              {kinds.map(kindOf).map((k) => (
          <button
            key={k.kind}
            type="button"
            disabled={!sources.length}
            onClick={() => setCreating(k)}
            title={sources.length ? undefined : 'Add a source first'}
            className="flex items-center gap-2.5 rounded-xl border bg-muted/40 px-2.5 py-2.5 text-left text-sm transition-colors enabled:hover:bg-accent disabled:opacity-50"
          >
            <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', k.bg, k.text)}>
              <k.icon className="size-4" />
            </span>
            <span className="leading-tight">{k.label}</span>
          </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {outputs.length > 0 && (
        <>
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
            {made.length > 1 && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-7 rounded-full px-2.5 text-xs" aria-label="Show only some types">
                    <ListFilter /> {only.length === 0 ? 'All types' : only.length === 1 ? kindOf(only[0]).label : `${only.length} types`} <ChevronDown className="opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
                  <DropdownMenuItem onSelect={() => setShow([])}>
                    <Check className={cn(only.length && 'invisible')} /> All types <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">{outputs.length}</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {made.map((x) => {
                    const { icon: Icon, text } = kindOf(x);
                    return (
                      // stays open: several types can be ticked one after the other
                      <DropdownMenuItem key={x} onSelect={(e) => (e.preventDefault(), setShow(only.includes(x) ? only.filter((y) => y !== x) : [...only, x]))}>
                        <Check className={cn(!only.includes(x) && 'invisible')} />
                        <Icon className={text} /> {kindOf(x).label}
                        <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">{outputs.filter((o) => o.kind === x).length}</span>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {studioTotal.tokens > 0 && (
              <>
                <span className="flex-1 truncate">
                  {studioTotal.items} item{studioTotal.items === 1 ? '' : 's'} · {fmtTokens(studioTotal.tokens)} tokens
                </span>
                {studioTotal.cost !== undefined && (
                  <span className="font-medium text-foreground">
                    {studioTotal.estimated ? '~' : ''}
                    {fmtUsd(studioTotal.cost)}
                  </span>
                )}
              </>
            )}
          </div>
          <ul className="mt-2 space-y-0.5">
            {outputs.filter((o) => !only.length || only.includes(o.kind)).map((o) => {
              const cost = studioItemCost(o, prices);
              // what it was made with and cost: on hover, so the line under the title stays short
              const used = [o.model, o.tokens && `${fmtTokens(o.tokens)} tokens`, cost && `${cost.estimated ? '~' : ''}${fmtUsd(cost.usd)}`].filter(Boolean).join(' · ');
              return (
                <li key={o.id} className="group rounded-md px-2 py-1.5 hover:bg-accent/50" title={`${o.title}\n${used}`}>
                  <div className="flex items-center gap-2">
                    {o.status === 'running' ? (
                      <Spinner kind="make" className="size-4 shrink-0 text-muted-foreground" />
                    ) : o.status === 'error' ? (
                      <AlertTriangle className="size-4 shrink-0 text-destructive" />
                    ) : o.status === 'outline' ? (
                      <ListChecks className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : (
                      (() => {
                        const { icon: Icon, text } = kindOf(o.kind);
                        return <Icon className={cn('size-4 shrink-0', text)} />;
                      })()
                    )}
                    {/* a podcast whose voices failed still opens: its script is there; a compare table opens while its rows are read */}
                    <button type="button" className="line-clamp-2 min-w-0 flex-1 text-left text-sm leading-snug disabled:cursor-default" disabled={(o.status === 'running' && !LIVE.has(o.kind)) || !o.content} onClick={() => (o.status === 'outline' ? setReviewing(o) : setOpen(o))}>
                      {o.title}
                    </button>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label={`Options for ${o.title}`}>
                          <MoreVertical />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
                        <DropdownMenuItem disabled={o.status === 'running'} onSelect={() => void rename(o)}>
                          <Pencil /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setPrompt(o)}>
                          <Info /> Prompt and sources
                        </DropdownMenuItem>
                        {(o.kind === 'podcast' || o.kind === 'video') && o.content && o.status !== 'outline' && (
                          <DropdownMenuItem disabled={o.status === 'running'} onSelect={() => void record(o)}>
                            <Mic /> Record again
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => void remove(o)}>
                          <Trash2 /> {o.status === 'running' ? 'Stop and delete' : 'Delete'}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <p className="ml-6 text-xs text-muted-foreground tabular-nums">
                    {[
                      kindOf(o.kind).label,
                      fmtDate(o.created_at),
                      o.kind === 'compare' && o.content && `${(o.content as unknown as CompareContent).rows.filter((r) => r.status === 'done').length}/${(o.content as unknown as CompareContent).rows.length} rows`,
                      o.kind === 'research' && o.content && o.status !== 'done' && `${(o.content as unknown as ResearchContent).sections.filter((r) => r.status === 'done').length}/${(o.content as unknown as ResearchContent).sections.length} sections`,
                      o.status === 'outline' && 'written, waiting for your review',
                      o.status === 'running' ? o.progress || (o.tries > 1 ? `trying again (${o.tries})…` : o.kind === 'podcast' ? 'writing the script…' : o.kind === 'video' ? 'making the slides…' : 'making…') : o.tries > 1 && `${o.tries} tries`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {o.error && <p className="ml-6 text-xs text-destructive">{o.error}</p>}
                  {o.status === 'outline' && (
                    <Button variant="outline" size="sm" className="mt-1.5 ml-6 h-7 text-xs" onClick={() => setReviewing(o)} title="Read and change the slides, then make the pictures and voice">
                      <ListChecks /> Review
                    </Button>
                  )}
                  {o.status === 'error' && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-1.5 ml-6 h-7 text-xs"
                      onClick={() => void retry(o)}
                      title={(o.kind === 'podcast' || o.kind === 'video') && o.content ? 'Reads the script aloud again: it is not written again' : `Makes it again with ${o.model} and the same choices`}
                    >
                      <RotateCcw /> Try again
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {open && <OutputDialog notebookId={notebookId} o={outputs.find((x) => x.id === open.id) ?? open} onClose={() => setOpen(null)} onSaveCards={(cards) => saveCards(open, cards)} onExplain={explain} onOpenNote={onOpenNote} />}
      {creating?.kind === 'compare' ? (
        <CompareDialog notebookId={notebookId} sources={sources} ready={ready} onClose={() => setCreating(null)} />
      ) : creating?.kind === 'research' ? (
        <ResearchDialog notebookId={notebookId} sources={sources} ready={ready} onClose={() => setCreating(null)} />
      ) : (
        creating && <CreateDialog k={creating} sources={sources} onCreate={(o) => make(creating.kind, o)} onClose={() => setCreating(null)} />
      )}
      {reviewing && <OutlineReview notebookId={notebookId} o={outputs.find((x) => x.id === reviewing.id) ?? reviewing} onMade={save} onClose={() => setReviewing(null)} />}
      {prompt && <PromptDialog o={outputs.find((x) => x.id === prompt.id) ?? prompt} k={kindOf(prompt.kind)} onClose={() => setPrompt(null)} />}
    </section>
  );
}

const NOTICE_KEY = 'studio-sources-notice'; // '1': the details are shown, in every output

// What may be off in an output (sources only partly read, quotes not found in them): a small button on the header's
// line, the details under it once opened (the choice is remembered).
function Warnings({ o }: { o: StudioOutput }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(NOTICE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(NOTICE_KEY, open ? '0' : '1');
    } catch {
      // private mode: not remembered
    }
  };
  const left = o.sources.filter((s) => s.part !== 'all');
  const c = o.content;
  // a study guide's parts too
  // a compare table: its answers (an empty one says the source does not say, so it has no passage to check)
  const items: Cited[] =
    o.kind === 'compare'
      ? (c as unknown as CompareContent | null)?.rows.flatMap((r) => Object.values(r.cells).filter((x) => x.value)) ?? []
      : o.kind === 'research'
      ? (c as unknown as ResearchContent | null)?.sections.flatMap((s) => s.points ?? []) ?? []
      : [c?.cards, c?.questions, c?.sections, c?.rows, c?.points?.filter((p) => typeof p !== 'string'), c?.summary?.sections, c?.faq, c?.table?.rows].flatMap((x): Cited[] => x ?? []);
  const off = unverified(items);
  const short = [left.length > 0 && `${left.length}/${o.sources.length} sources partly read`, off > 0 && `${off} unchecked`].filter(Boolean);
  if (!short.length) return null;
  return (
    <>
      <button type="button" onClick={toggle} aria-expanded={open} className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-700 hover:bg-amber-500/20 dark:text-amber-400">
        <AlertTriangle className="size-3 shrink-0" />
        {short.join(' · ')}
        <ChevronDown className={cn('size-3 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="basis-full space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          {left.length > 0 && (
            <p>
              {o.kind === 'compare'
                ? `Too long to read whole, so each was read at the passages nearest each column: ${left.map((s) => s.name).join(', ')}.`
                : o.kind === 'research'
                ? 'Each section was written from the passages nearest it, not from the whole sources.'
                : o.options.topic
                ? `Only the passages most about the focus were read: ${left.map((s) => `${s.name} (${s.part === 'part' ? 'some passages' : 'none on this focus'})`).join(', ')}.`
                : `Too long to read whole, so passages spread over each were read: ${left.map((s) => `${s.name} (${s.part === 'part' ? 'excerpts' : 'not read'})`).join(', ')}.`}
            </p>
          )}
          {off > 0 && (
            <p>
              {off} of {items.length} could not be matched to the sources and are marked: the AI may have got them wrong.
            </p>
          )}
        </div>
      )}
    </>
  );
}

// Also opened from a chat that started the item (components/chat/StudioInChat.tsx).
export function OutputDialog({ notebookId, o, onClose, onSaveCards, onExplain, onOpenNote }: { notebookId: string; o: StudioOutput; onClose: () => void; onSaveCards: (cards: StudioCard[]) => Promise<boolean>; onExplain: (text: string) => void; onOpenNote?: (id: string) => void }) {
  useEffect(() => onReply(onClose), [onClose]); // Reply on its text (right-click menu): close, so the chat it went to shows
  // a deck or an infographic in another style / aspect: saved, then drawn anew from the list the server sends back
  const restyle = async (style: string) => {
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'PATCH', { style }));
    if (list) queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
  };
  const reaspect = async (aspect: string) => {
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'PATCH', { aspect }));
    if (list) queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
  };
  // one slide of a deck/video or an infographic written again by its model (or the last one put back): answered once saved
  const revise = async (body: { slide: number; instruction: string } | { instruction: string } | { undo: true }) => {
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}/revise`, 'POST', body));
    if (list) queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
  };
  const slides = o.kind === 'slides';
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      {/* one height for every output, so moving between parts, cards or questions does not resize the dialog */}
      <DialogContent className={cn('flex h-[85vh] flex-col gap-3', o.content?.cards || o.content?.questions ? 'sm:max-w-2xl' : o.kind === 'podcast' || o.kind === 'video' ? 'sm:max-w-6xl' : 'sm:max-w-7xl')} onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="pr-8">
          <DialogTitle className="text-base">{o.title}</DialogTitle>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <DialogDescription>
              {KINDS.find((k) => k.kind === o.kind)?.label} from {o.sources.length} source{o.sources.length === 1 ? '' : 's'} · {o.model}
              {o.tokens ? ` · ${fmtTokens(o.tokens)} tokens` : ''}
            </DialogDescription>
            <Warnings o={o} />
          </div>
        </DialogHeader>
        {/* SPLIT: a summary or study guide fills this box, its two panes scrolling apart (StudyViews.tsx: Split) */}
        {/* its text can be selected, to copy or (data-studio, not in a quiz) to Reply on: layout/RightClickMenu.tsx */}
        <div data-selectable data-studio={o.kind} className={cn('relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto', SPLIT.has(o.kind) && '@container flex flex-col')}>
          {o.kind === 'compare' && o.content ? (
            <CompareTable notebookId={notebookId} o={o} />
          ) : o.kind === 'research' && o.content ? (
            <ResearchView notebookId={notebookId} o={o} onOpenNote={onOpenNote} />
          ) : o.kind === 'video' && o.content?.slides && o.content.narration ? (
            <VideoPlayer
              key={`${o.id}-${o.updated_at}`}
              base={`/api/notebooks/${notebookId}/studio/${o.id}`}
              deck={{ ...(o.content as DeckView), pictures: `/api/notebooks/${notebookId}/studio/${o.id}` }}
              narration={o.content.narration}
              marks={o.content.marks}
              onRevise={(slide, instruction) => revise({ slide, instruction })}
              onUndo={o.content?.undo ? () => void revise({ undo: true }) : undefined}
            />
          ) : o.kind === 'podcast' && o.content?.lines ? (
            <PodcastPlayer base={`/api/notebooks/${notebookId}/studio/${o.id}`} title={o.title} p={o.content as unknown as PodcastContent} version={o.updated_at} />
          ) : o.kind === 'infographic' && o.content ? (
            <Infographic
              title={o.title}
              data={o.content as unknown as InfographicContent}
              onStyle={restyle}
              onAspect={reaspect}
              onRevise={(instruction) => revise({ instruction })}
              onUndo={o.content?.undo ? () => void revise({ undo: true }) : undefined}
            />
          ) : o.content?.cards ? (
            <Flashcards title={o.title} cards={o.content.cards} onSave={onSaveCards} />
          ) : o.content?.questions ? (
            <Quiz id={o.id} questions={o.content.questions} onExplain={onExplain} autoFocus />
          ) : o.content?.sections && o.kind === 'faq' ? (
            <Faq title={o.title} sections={o.content.sections} onAsk={onExplain} />
          ) : o.content?.sections && o.kind === 'studyguide' ? (
            <GuideTabs o={o} onAsk={onExplain} />
          ) : o.content?.sections ? (
            <SummaryView title={o.title} sections={o.content.sections} onAsk={onExplain} />
          ) : o.content?.root ? (
            <MindMap title={o.title} root={o.content.root} onAsk={onExplain} />
          ) : o.content?.slides ? (
            <SlideDeck deck={{ ...(o.content as DeckView), pictures: `/api/notebooks/${notebookId}/studio/${o.id}` }} onStyle={slides ? restyle : undefined}
              onRevise={slides ? (slide, instruction) => revise({ slide, instruction }) : undefined}
              onUndo={slides && o.content?.undo ? () => void revise({ undo: true }) : undefined}
            />
          ) : o.content?.rows ? (
            <DataTable title={o.title} columns={o.content.columns ?? []} rows={o.content.rows} />
          ) : (
            <KeyPoints id={o.id} title={o.title} points={o.content?.points ?? []} onAsk={onExplain} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// A study guide and the parts made with it (StudioOptions.extras), one tab each, in the views they had as items of their own.
function GuideTabs({ o, onAsk }: { o: StudioOutput; onAsk: (text: string) => void }) {
  const c = o.content!;
  const [tab, setTab] = useState('guide');
  const tabs = [['guide', 'Guide'], c.summary && ['summary', 'Summary'], c.points?.length && ['points', 'Key points'], c.faq?.length && ['faq', 'FAQ'], c.table && ['table', 'Data table']].filter((t): t is [string, string] => Array.isArray(t));
  return (
    <>
      {tabs.length > 1 && (
        <div role="tablist" className="mb-3 flex shrink-0 flex-wrap gap-1">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn('cursor-pointer rounded-md px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground', tab === id && 'bg-muted font-medium text-foreground')}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {tab === 'summary' && c.summary ? (
        <SummaryView title={o.title} sections={c.summary.sections} onAsk={onAsk} />
      ) : tab === 'points' && c.points ? (
        <KeyPoints id={`${o.id}:points`} title={o.title} points={c.points} onAsk={onAsk} />
      ) : tab === 'faq' && c.faq ? (
        <Faq title={o.title} sections={c.faq} onAsk={onAsk} />
      ) : tab === 'table' && c.table ? (
        <DataTable title={o.title} columns={c.table.columns} rows={c.table.rows} />
      ) : (
        <StudyGuide id={o.id} title={o.title} sections={c.sections ?? []} onAsk={onAsk} />
      )}
    </>
  );
}
