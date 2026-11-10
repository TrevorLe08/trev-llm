import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, Bot, FolderOpen, Gauge, ListChecks, ShieldCheck, Undo2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { conversationsQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import TopBar from '@/components/layout/TopBar.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { ChatList } from '@/components/chat/ChatList.tsx';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Panel } from '@/pages/ProjectPage.tsx';
import { chatPath } from '@/lib/paths.ts';
import { pickable, useModels } from '@/state/models.ts';
import type { AgentOptions } from '@/types.ts';

// What the next task starts with: the last folder and choices, so a run is set up once.
interface Setup extends AgentOptions {
  dir: string;
  read: string; // '' | 'notebook:<id>' | 'trev:<id>': what it may read besides the folder
}
const KEY = 'agent-setup';
const DEFAULTS: Setup = { dir: '', read: '', approval: 'ask', maxSteps: 50, maxTokens: 300_000, planFirst: false };
const load = (): Setup => {
  try {
    return { ...DEFAULTS, dir: localStorage.getItem('agent-dir') ?? '', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
};

// the choice's short name for the menu, and what it means under it
const APPROVAL: Record<AgentOptions['approval'], [string, string]> = {
  ask: ['Ask before each change', 'You approve every file change and every command.'],
  edits: ['Ask only for commands', 'It changes files without asking; you approve each command.'],
  all: ['Never ask', ''],
};

const Warning = ({ children }: { children: string }) => (
  <p className="mt-2 flex gap-1.5 text-xs text-destructive">
    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {children}
  </p>
);

// The Agent tab: the folder and the task on the left, how runs behave on the right (as on a Trev's page);
// a run then opens at /agent/:id (the chat view, with its steps and the run panel).
export default function AgentPage() {
  const [setup, setSetup] = useState(load);
  const runs = (useQuery(conversationsQuery('')).data ?? []).filter((c) => c.agent_dir);
  const notebooks = useQuery(notebooksQuery).data ?? [];
  const trevs = useQuery(projectsQuery).data ?? [];
  const { models } = useModels(); // the planning model is one of the provider chosen in the top bar
  const planModel = models.some((m) => m.id === setup.planModel) ? setup.planModel : undefined;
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
  // a notebook or Trev deleted since it was picked: back to the folder only
  const read = [...notebooks.map((n) => `notebook:${n.id}`), ...trevs.map((p) => `trev:${p.id}`)].includes(setup.read) ? setup.read : '';
  const [kind, id] = read.split(':');
  const dir = setup.dir.trim();
  const num = (v: string, min: number, max: number, fallback: number) => Math.min(max, Math.max(min, Math.round(Number(v)) || fallback));
  const limit = 'h-8 px-2 text-sm tabular-nums';

  return (
    <>
      <TopBar />
      <div className="flex-1 overflow-y-auto p-6 sm:p-10">
        {/* below xl the settings sit between the task box and the runs; at xl they are a column beside both */}
        <div className="mx-auto grid max-w-6xl gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]">
          <div className="min-w-0 space-y-6">
            <div className="flex items-start gap-2">
              <span className="flex size-12 shrink-0 items-center justify-center">
                <Bot className="size-7 text-muted-foreground" />
              </span>
              <div className="min-w-0 flex-1">
                <h1 className="text-3xl font-semibold tracking-tight">Agent</h1>
                <p className="mt-1 max-w-prose text-sm text-muted-foreground">Give it a task and a folder on this computer: it reads, searches and changes the files step by step, then says what it did.</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="agent-dir">
                <FolderOpen className="size-4 text-muted-foreground" /> Working folder
              </Label>
              <Input id="agent-dir" value={setup.dir} onChange={(e) => pick({ dir: e.target.value })} placeholder="Full path, e.g. D:\Study\cpp-lab" spellCheck={false} autoComplete="off" />
            </div>

            {dir ? (
              <Composer
                agentDir={dir}
                agent={{ approval: setup.approval, maxSteps: setup.maxSteps, maxTokens: setup.maxTokens, maxUsd: setup.maxUsd, planFirst: setup.planFirst, planModel }}
                notebookId={kind === 'notebook' ? id : undefined}
                projectId={kind === 'trev' ? id : undefined}
                placeholder="What should the agent do in this folder?"
              />
            ) : (
              <label htmlFor="agent-dir" className="flex min-h-24 cursor-text items-center justify-center rounded-2xl border border-dashed px-4 text-center text-sm text-muted-foreground">
                Type the working folder above: the task box opens then.
              </label>
            )}
          </div>

          <aside className="xl:row-span-2 xl:pt-5">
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

            <Panel icon={<BookOpen />} title="Also reads" action={null}>
              <Select value={read || 'none'} onValueChange={(v) => pick({ read: v === 'none' ? '' : v })}>
                <SelectTrigger aria-label="It may also read" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Only the folder</SelectItem>
                  {notebooks.map((n) => (
                    <SelectItem key={n.id} value={`notebook:${n.id}`}>
                      Notebook: {n.name}
                    </SelectItem>
                  ))}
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
            </Panel>

            <Panel icon={<Gauge />} title="Limits" action={null}>
              <div className="grid grid-cols-3 gap-2">
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Steps
                  <Input className={limit} type="number" min={1} max={100} defaultValue={setup.maxSteps} onBlur={(e) => pick({ maxSteps: num(e.target.value, 1, 100, 50) })} />
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Tokens
                  <Input className={limit} type="number" min={10_000} step={10_000} defaultValue={setup.maxTokens} onBlur={(e) => pick({ maxTokens: num(e.target.value, 10_000, 10_000_000, 300_000) })} />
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
              <p className="mt-2 text-xs text-muted-foreground">Steps up to 100; tokens not counting cache. At a limit it stops and sums up what it did.</p>
            </Panel>

            <Panel icon={<Undo2 />} title="Undo" action={null}>
              {git === false ? (
                <Warning>Git is not installed, so runs cannot be undone. Install Git for Windows (git-scm.com) and restart the app.</Warning>
              ) : (
                <p className="text-xs text-muted-foreground">The folder is saved before each run, so a run, or one file of it, can be put back from the run's page.</p>
              )}
            </Panel>
          </aside>

          <section className="min-w-0 space-y-2">
            <h2 className="font-medium">Runs {runs.length > 0 && <span className="text-sm font-normal text-muted-foreground tabular-nums">{runs.length}</span>}</h2>
            {runs.length ? (
              <ChatList chats={runs} href={(c) => chatPath(c.id, null, null, c.agent_dir)} />
            ) : (
              <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
                <Bot className="size-6" />
                Each task you give becomes a run here: open one to follow its steps, answer it, or undo it.
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
