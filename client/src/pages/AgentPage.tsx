import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { AlertTriangle, BookOpen, CalendarCheck, CalendarDays, FolderOpen, Gauge, GraduationCap, ListChecks, MessageSquareText, ShieldCheck, type LucideIcon } from 'lucide-react';
import { conversationsQuery, projectsQuery } from '@/api/queries.ts';
import Composer from '@/components/chat/Composer.tsx';
import { compose } from '@/components/ui-intelligent/compose.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Panel } from '@/pages/ProjectPage.tsx';
import BrowseButton from '@/components/layout/BrowseButton.tsx';
import RisingText from '@/components/layout/RisingText.tsx';
import { pickable, useModels } from '@/state/models.ts';
import type { AgentOptions } from '@/types.ts';

// What the next task starts with: the last folder and choices, so a run is set up once.
interface Setup extends AgentOptions {
  dir: string;
  read: string; // '' | 'trev:<id>': a Trev it may read besides the folder (the notebooks have their own switch)
}
const KEY = 'agent-setup';
const DEFAULTS: Setup = { dir: '', read: '', approval: 'ask', maxSteps: 0, maxTokens: 0, planFirst: false, notebooks: false, notes: true };
const load = (): Setup => {
  try {
    return { ...DEFAULTS, dir: localStorage.getItem('agent-dir') ?? '', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
};

// the choice's short name for the menu, and what it means under it
const APPROVAL: Record<AgentOptions['approval'], [string, string]> = {
  ask: ['Ask before each change', 'You approve every change (files, notes, sources) and every command.'],
  edits: ['Ask only for commands', 'It changes files and notes without asking; you approve each command and Studio item.'],
  all: ['Never ask', ''],
};

// The Study buttons: a task each, put in the box to read and send (the agent asks what it needs with its card).
const STUDY: [LucideIcon, string, string][] = [
  [CalendarDays, 'Plan my study', 'Make me a study plan in my notebook for the coming days, as a checklist by date. Ask me what you need first.'],
  [CalendarCheck, 'Follow up my plan', 'Follow up my study plan: tick what I have done since, move what I missed to the next days, and tell me where I stand.'],
  [GraduationCap, 'Quiz me', 'Quiz me on what I studied last, then note what I got wrong.'],
];

// The page's heading, one picked each time it opens: the long, many-step jobs the agent is for.
const GREETINGS = [
  'What should we build today?',
  'Hand me the whole job, step by step.',
  'Big task? Let us break it down.',
  'Plan it, do it, check it.',
  'Which folder needs a hand today?',
  'A feature, a bug hunt or a cleanup?',
  'Give me the long work. I will report back.',
  'Build it, run it, fix it.',
  "What's been on your to-do list too long?",
  'Start a task and let it run.',
];

const Warning =({ children }: { children: string }) => (
  <p className="mt-2 flex gap-1.5 text-xs text-destructive">
    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {children}
  </p>
);

// The Agent tab: the task box in the middle with where it works under it (a folder typed, browsed or picked from the
// recent ones, and the notebooks switch), how runs behave in a grid below. The runs themselves are in the sidebar, by
// folder; one opens at /agent/:id (the chat view, with its steps and the run panel). ?dir=<path>: start in that folder.
export default function AgentPage() {
  const [setup, setSetup] = useState(load);
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
  const [params] = useSearchParams();
  // the folders of earlier runs, newest first: offered while typing the path
  const recent = [...new Set((useQuery(conversationsQuery('')).data ?? []).map((c) => c.agent_dir).filter((d): d is string => !!d))];
  const trevs = useQuery(projectsQuery).data ?? [];
  const { models } = useModels(); // the planning model is one of the provider chosen in the top bar
  const planModel = models.some((m) => m.id === setup.planModel) ? setup.planModel : undefined;
  const subModel = models.some((m) => m.id === setup.subModel) ? setup.subModel : undefined;
  const pick = (v: Partial<Setup>) => {
    setSetup((s) => {
      const next = { ...s, ...v };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // private window: the choices are just not remembered
      }
      return next;
    });
  };
  // the sidebar's + on a folder: a new run there
  const asked = params.get('dir');
  useEffect(() => {
    if (asked !== null) pick({ dir: asked });
  }, [asked]);
  // a Trev deleted since it was picked (or a notebook picked before the switch): back to the folder only
  const read = trevs.some((p) => `trev:${p.id}` === setup.read) ? setup.read : '';
  const dir = setup.dir.trim();
  // 0 or empty: no limit
  const num = (v: string, min: number, max: number) => (Math.round(Number(v)) > 0 ? Math.min(max, Math.max(min, Math.round(Number(v)))) : 0);
  // a limit as it was kept (clamped, or none): the box shows that, not what was typed
  const kept = <T extends number | undefined>(e: React.FocusEvent<HTMLInputElement>, v: T) => ((e.currentTarget.value = v ? String(v) : ''), v);
  const limit = 'h-8 px-2 text-sm tabular-nums';
  const card = 'rounded-xl border bg-card p-4';

  return (
    <>
      <div className="flex-1 overflow-y-auto px-6 sm:px-10">
        <div className="mx-auto flex min-h-full max-w-4xl flex-col">
          {/* the task box sits in the middle of the first screen, under a heading that rises in word by word; the settings are below it */}
          <div className="flex min-h-[calc(100dvh-8rem)] flex-col justify-center gap-4 py-10">
            <header className="text-center">
              <h1 className="text-3xl font-semibold tracking-[-0.025em] text-balance sm:text-[2.5rem]">
                <RisingText text={greeting} />
              </h1>
            </header>

            {/* the composer brings its own side padding for the chat page; here it lines up with the row under it */}
            <div className="-mx-4">
              <Composer
                agentDir={dir}
                agent={{ approval: setup.approval, maxSteps: setup.maxSteps, maxTokens: setup.maxTokens, maxUsd: setup.maxUsd, planFirst: setup.planFirst, planModel, subModel, notebooks: !!setup.notebooks, notes: setup.notes !== false }}
                projectId={read ? read.slice('trev:'.length) : undefined}
                placeholder={
                  dir
                    ? setup.notebooks
                      ? 'What should the agent do in this folder and your notebooks?'
                      : 'What should the agent do in this folder?'
                    : setup.notebooks
                      ? 'What should the agent do in your notebooks?'
                      : 'What should the agent do in the app? E.g. give my C++ Trev a 🧠 icon'
                }
              />
            </div>

            {/* where it works, under the box: the folder (typed, browsed or a recent one) and the notebooks switch */}
            <section aria-label="Where it works" className="flex flex-wrap items-center gap-2">
              <div className="flex h-9 min-w-64 flex-1 items-center gap-2 rounded-lg border bg-card pl-2.5 focus-within:border-ring/60">
                <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                <Input
                  id="agent-dir"
                  aria-label="Workspace folder"
                  list="agent-dirs"
                  value={setup.dir}
                  onChange={(e) => pick({ dir: e.target.value })}
                  placeholder="Workspace folder (optional): its full path, or none to work in the app"
                  spellCheck={false}
                  autoComplete="off"
                  className="h-full border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
                />
                <datalist id="agent-dirs">
                  {recent.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
              <BrowseButton kind="folder" start={setup.dir} title="The folder the agent works in" onPick={(d) => pick({ dir: d })} />
              <Label
                htmlFor="agent-notebooks"
                className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 font-normal"
                title={
                  setup.notebooks
                    ? 'It reads all your notebooks (sources, notes, Studio, past chats) and can also write notes, add and tick sources, make Studio items and new notebooks. Undo does not cover notebooks.'
                    : 'Off: it still reads your notebooks (sources, notes, past chats) to answer you, but changes nothing in them.'
                }
              >
                <BookOpen className="size-4 text-muted-foreground" /> My notebooks
                <Switch id="agent-notebooks" checked={!!setup.notebooks} onCheckedChange={(v) => pick({ notebooks: v })} />
              </Label>
            </section>

            {/* study tasks the notebook tools are made for (agent/notebooks.ts): they turn the notebooks on and fill the box */}
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
              <span className="text-muted-foreground">Study:</span>
              {STUDY.map(([Icon, label, task]) => (
                <Button
                  key={label}
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    pick({ notebooks: true });
                    compose(task);
                  }}
                >
                  <Icon /> {label}
                </Button>
              ))}
            </div>
          </div>

          <section aria-label="How runs behave" className="grid grid-cols-1 gap-4 pb-10 md:grid-cols-2">
            <div className={card}>
              <Panel icon={<ShieldCheck />} title="Approval" action={null}>
                <Select value={setup.approval} onValueChange={(v) => pick({ approval: v as AgentOptions['approval'] })}>
                  <SelectTrigger aria-label="Approval" className={setup.approval === 'all' ? 'w-full border-destructive text-destructive' : 'w-full'}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(APPROVAL).map(([v, [label]]) => (
                      <SelectItem key={v} value={v}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {setup.approval !== 'all' && <p className="mt-2 text-xs text-muted-foreground">{APPROVAL[setup.approval][1]}</p>}
                {setup.approval === 'all' && <Warning>It changes files and runs commands without asking. Undo puts files back; what commands did outside the folder stays.</Warning>}
              </Panel>
            </div>

            <div className={card}>
              <Panel icon={<FolderOpen />} title="Also reads a Trev" action={null}>
                <Select value={read || 'none'} onValueChange={(v) => pick({ read: v === 'none' ? '' : v })}>
                  <SelectTrigger aria-label="It may also read a Trev" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No Trev</SelectItem>
                    {trevs.map((p) => (
                      <SelectItem key={p.id} value={`trev:${p.id}`}>
                        Trev: {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Panel>
            </div>

            <div className={card}>
              <Panel icon={<ListChecks />} title="Plan first" action={<Switch checked={setup.planFirst} onCheckedChange={(v) => pick({ planFirst: v })} aria-label="Show me the plan before it changes anything" />}>
                <p className="text-xs text-muted-foreground">{setup.planFirst ? 'It shows you its plan and waits for your go before it changes anything.' : 'Off: it starts changing files as soon as it knows how.'}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="agent-plan-model" className="mb-1.5 text-xs text-muted-foreground">
                      Plan with
                    </Label>
                    <Select value={planModel ?? 'same'} onValueChange={(v) => pick({ planModel: v === 'same' ? undefined : v })}>
                      <SelectTrigger id="agent-plan-model" className="w-full" title="The model for the first step and the step after a failed tool">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="same">The model in the top bar</SelectItem>
                        {pickable(models).map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.id}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="agent-sub-model" className="mb-1.5 text-xs text-muted-foreground">
                      Subagents read with
                    </Label>
                    <Select value={subModel ?? 'same'} onValueChange={(v) => pick({ subModel: v === 'same' ? undefined : v })}>
                      <SelectTrigger id="agent-sub-model" className="w-full" title="The model of the subagents, used only when you ask for subagents in the task (they only read the folder)">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="same">The model in the top bar</SelectItem>
                        {pickable(models).map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.id}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </Panel>
            </div>

            <div className={card}>
              <Panel icon={<Gauge />} title="Limits" action={null}>
                <div className="grid grid-cols-3 gap-2">
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Steps
                    <Input className={limit} type="number" min={0} max={100} defaultValue={setup.maxSteps || ''} placeholder="none" onBlur={(e) => pick({ maxSteps: kept(e, num(e.target.value, 1, 100)) })} />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Tokens
                    <Input className={limit} type="number" min={0} step={10_000} defaultValue={setup.maxTokens || ''} placeholder="none" onBlur={(e) => pick({ maxTokens: kept(e, num(e.target.value, 10_000, 10_000_000)) })} />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Money, $
                    <Input
                      className={limit}
                      type="number"
                      min={0.01}
                      step={0.1}
                      defaultValue={setup.maxUsd ?? ''}
                      placeholder="none"
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        pick({ maxUsd: kept(e, v > 0 ? Math.min(v, 1000) : undefined) });
                      }}
                    />
                  </label>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Empty or 0: no limit. Steps up to 100; tokens not counting cache. At a limit it stops and sums up what it did.</p>
              </Panel>
            </div>
            <div className={cn(card, 'md:col-span-2')}>
              <Panel icon={<MessageSquareText />} title="Progress notes" action={<Switch checked={setup.notes !== false} onCheckedChange={(v) => pick({ notes: v })} aria-label="Say in one line what it does before each group of steps" />}>
                <p className="text-xs text-muted-foreground">
                  {setup.notes !== false ? 'Before each group of steps it says in one line what it is about to do, so you can follow the run.' : 'Off: it works without saying what it is doing; open the steps to follow it.'} Never with a model on this computer (Ollama,
                  llama.cpp): a small model told it may write then forgets to call its tools.
                </p>
              </Panel>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
