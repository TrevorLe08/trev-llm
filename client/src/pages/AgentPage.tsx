import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, Bot, CalendarCheck, CalendarDays, FolderOpen, Gauge, GraduationCap, ListChecks, ShieldCheck, Undo2, type LucideIcon } from 'lucide-react';
import { api } from '@/api/client.ts';
import { conversationsQuery, projectsQuery } from '@/api/queries.ts';
import TopBar from '@/components/layout/TopBar.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { ChatList } from '@/components/chat/ChatList.tsx';
import { compose } from '@/components/ui-intelligent/compose.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Panel } from '@/pages/ProjectPage.tsx';
import BrowseButton from '@/components/layout/BrowseButton.tsx';
import { chatPath } from '@/lib/paths.ts';
import { pickable, useModels } from '@/state/models.ts';
import type { AgentOptions } from '@/types.ts';

// What the next task starts with: the last folder and choices, so a run is set up once.
interface Setup extends AgentOptions {
  dir: string;
  read: string; // '' | 'trev:<id>': a Trev it may read besides the folder (the notebooks have their own switch)
}
const KEY = 'agent-setup';
const DEFAULTS: Setup = { dir: '', read: '', approval: 'ask', maxSteps: 0, maxTokens: 0, planFirst: false, notebooks: false };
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

const Warning =({ children }: { children: string }) => (
  <p className="mt-2 flex gap-1.5 text-xs text-destructive">
    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {children}
  </p>
);

// The Agent tab: the folder and the task on the left, how runs behave on the right (as on a Trev's page);
// a run then opens at /agent/:id (the chat view, with its steps and the run panel).
export default function AgentPage() {
  const [setup, setSetup] = useState(load);
  const runs = (useQuery(conversationsQuery('')).data ?? []).filter((c) => c.agent_dir != null);
  // runs by workspace folder; the list comes newest first, so the folder with the latest run comes first
  const workspaces = new Map<string, typeof runs>();
  for (const c of runs) workspaces.set(c.agent_dir ?? '', [...(workspaces.get(c.agent_dir ?? '') ?? []), c]);
  const trevs = useQuery(projectsQuery).data ?? [];
  const { models } = useModels(); // the planning model is one of the provider chosen in the top bar
  const planModel = models.some((m) => m.id === setup.planModel) ? setup.planModel : undefined;
  const subModel = models.some((m) => m.id === setup.subModel) ? setup.subModel : undefined;
  const git = useQuery({ queryKey: ['agent-setup'], queryFn: () => api<{ git: boolean }>('/conversations/agent-setup'), staleTime: Infinity }).data?.git;
  const pick = (v: Partial<Setup>) => {
    const next = { ...setup, ...v };
    setSetup(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // private window: the choices are just not remembered
    }
  };
  // a Trev deleted since it was picked (or a notebook picked before the switch): back to the folder only
  const read = trevs.some((p) => `trev:${p.id}` === setup.read) ? setup.read : '';
  const dir = setup.dir.trim();
  // 0 or empty: no limit
  const num = (v: string, min: number, max: number) => (Math.round(Number(v)) > 0 ? Math.min(max, Math.max(min, Math.round(Number(v)))) : 0);
  const limit = 'h-8 px-2 text-sm tabular-nums';

  return (
    <>
      <TopBar />
      <div className="flex-1 overflow-y-auto p-6 sm:p-10">
        <div className="mx-auto max-w-6xl space-y-8">
          <header>
            <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
              <Bot className="size-6 text-muted-foreground" /> Agent
            </h1>
            <p className="mt-1.5 max-w-prose text-sm text-muted-foreground">
              Give it a task in a folder on this computer, in your notebooks, or in the app itself (icons, Help, MCP servers, skills): it reads, searches and changes them step by step, then says what it did.
            </p>
          </header>

          {/* below xl the settings sit between the task box and the runs; at xl they are a column beside both */}
          <div className="grid grid-cols-1 gap-x-8 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]">
            <div className="min-w-0 space-y-4">
              {/* where it works: one card, so the folder and the notebooks read as the two places to pick from */}
              <section aria-label="Where it works" className="divide-y rounded-xl border bg-card/40">
                <div className="space-y-2 p-4">
                  <Label htmlFor="agent-dir">
                    <FolderOpen className="size-4 text-muted-foreground" /> Workspace folder
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <div className="flex gap-2">
                    <Input id="agent-dir" value={setup.dir} onChange={(e) => pick({ dir: e.target.value })} placeholder="Full path of a folder" spellCheck={false} autoComplete="off" />
                    <BrowseButton kind="folder" start={setup.dir} title="The folder the agent works in" onPick={(dir) => pick({ dir })} />
                  </div>
                </div>
                <div className="flex items-start gap-3 p-4">
                  <Label htmlFor="agent-notebooks" className="block flex-1 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <BookOpen className="size-4 text-muted-foreground" /> My notebooks
                    </span>
                    <span className="mt-1 block max-w-prose text-xs leading-relaxed font-normal text-muted-foreground">
                      {setup.notebooks
                        ? 'It reads all your notebooks (sources, notes, Studio, past chats) and can also write notes, add and tick sources, make Studio items and new notebooks. Undo does not cover notebooks.'
                        : 'Off: it still reads your notebooks (sources, notes, past chats) to answer you, but changes nothing in them.'}
                    </span>
                  </Label>
                  <Switch id="agent-notebooks" className="mt-0.5" checked={!!setup.notebooks} onCheckedChange={(v) => pick({ notebooks: v })} />
                </div>
              </section>

              {/* the composer brings its own side padding for the chat page; here it lines up with the card */}
              <div className="-mx-4">
                <Composer
                  agentDir={dir}
                  agent={{ approval: setup.approval, maxSteps: setup.maxSteps, maxTokens: setup.maxTokens, maxUsd: setup.maxUsd, planFirst: setup.planFirst, planModel, subModel, notebooks: !!setup.notebooks }}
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
              {/* study tasks the notebook tools are made for (agent/notebooks.ts): they turn the notebooks on and fill the box */}
              <div className="-mt-2 flex flex-wrap items-center gap-2 text-sm">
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

            <aside aria-label="How runs behave" className="rounded-xl border bg-card/40 p-5 xl:row-span-2 xl:self-start [&>section:last-child]:border-b-0 [&>section:last-child]:pb-0">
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

              <Panel icon={<ListChecks />} title="Plan first" action={<Switch checked={setup.planFirst} onCheckedChange={(v) => pick({ planFirst: v })} aria-label="Show me the plan before it changes anything" />}>
                <p className="text-xs text-muted-foreground">{setup.planFirst ? 'It shows you its plan and waits for your go before it changes anything.' : 'Off: it starts changing files as soon as it knows how.'}</p>
                <Label htmlFor="agent-plan-model" className="mt-3 mb-1.5 text-xs text-muted-foreground">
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
                <Label htmlFor="agent-sub-model" className="mt-3 mb-1.5 text-xs text-muted-foreground">
                  Helpers read with
                </Label>
                <Select value={subModel ?? 'same'} onValueChange={(v) => pick({ subModel: v === 'same' ? undefined : v })}>
                  <SelectTrigger id="agent-sub-model" className="w-full" title="The model of the helpers the agent gives searches to (they only read the folder)">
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
              </Panel>

              <Panel icon={<Gauge />} title="Limits" action={null}>
                <div className="grid grid-cols-3 gap-2">
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Steps
                    <Input className={limit} type="number" min={0} max={100} defaultValue={setup.maxSteps || ''} placeholder="none" onBlur={(e) => pick({ maxSteps: num(e.target.value, 1, 100) })} />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Tokens
                    <Input className={limit} type="number" min={0} step={10_000} defaultValue={setup.maxTokens || ''} placeholder="none" onBlur={(e) => pick({ maxTokens: num(e.target.value, 10_000, 10_000_000) })} />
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
                        pick({ maxUsd: v > 0 ? Math.min(v, 1000) : undefined });
                      }}
                    />
                  </label>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Empty or 0: no limit. Steps up to 100; tokens not counting cache. At a limit it stops and sums up what it did.</p>
              </Panel>

              <Panel icon={<Undo2 />} title="Undo" action={null}>
                {git === false ? (
                  <Warning>Git is not installed, so runs cannot be undone. Install Git for Windows (git-scm.com) and restart the app.</Warning>
                ) : (
                  <p className="text-xs text-muted-foreground">The folder is saved before each run, so a run, or one file of it, can be put back from the run's page.</p>
                )}
              </Panel>
            </aside>

            <section className="min-w-0 space-y-3">
              <h2 className="font-medium">Runs {runs.length > 0 && <span className="text-sm font-normal text-muted-foreground tabular-nums">{runs.length}</span>}</h2>
              {runs.length ? (
                [...workspaces].map(([dir, list]) => (
                  <div key={dir} className="space-y-1.5">
                    <h3 className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground" title={dir || undefined}>
                      <FolderOpen className="size-3.5 shrink-0" />
                      <span className="shrink-0 font-medium text-foreground">{dir ? dir.split(/[\\/]/).filter(Boolean).at(-1) : 'No folder'}</span>
                      <span className="truncate text-xs">{dir || 'in the app or your notebooks'}</span>
                      <span className="shrink-0 text-xs whitespace-nowrap tabular-nums">· {list.length}</span>
                    </h3>
                    <div className="overflow-hidden rounded-xl border">
                      <ChatList chats={list} href={(c) => chatPath(c.id, null, null, c.agent_dir)} />
                    </div>
                  </div>
                ))
              ) : (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
                  <Bot className="size-6" />
                  Each task you give becomes a run here: open one to follow its steps, answer it, or undo it.
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
