import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, FolderOpen } from 'lucide-react';
import { api } from '@/api/client.ts';
import { conversationsQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import TopBar from '@/components/layout/TopBar.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { ChatList } from '@/components/chat/ChatList.tsx';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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

const APPROVAL: Record<AgentOptions['approval'], string> = {
  ask: 'Ask before every change and command',
  edits: 'Change files without asking, ask before commands',
  all: 'Do everything in the folder without asking',
};

// The Agent tab: give a task and the folder it works in; a run then opens at /agent/:id (the chat view, with its steps).
export default function AgentPage() {
  const [setup, setSetup] = useState(load);
  const runs = (useQuery(conversationsQuery('')).data ?? []).filter((c) => c.agent_dir);
  const notebooks = useQuery(notebooksQuery).data ?? [];
  const trevs = useQuery(projectsQuery).data ?? [];
  const { models } = useModels(); // the planning model is one of the provider chosen in the top bar
  const planModel = models.some((m) => m.id === setup.planModel) ? setup.planModel : undefined;
  const gitMissing = useQuery({ queryKey: ['agent-setup'], queryFn: () => api<{ git: boolean }>('/conversations/agent-setup'), staleTime: Infinity }).data?.git === false;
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
  return (
    <>
      <TopBar />
      <div className="flex-1 overflow-y-auto p-6 sm:p-10">
        <div className="mx-auto max-w-3xl space-y-6">
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
              <Bot className="size-7 text-muted-foreground" /> Agent
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">Give a task: the AI reads, searches and changes the files of a folder on this computer step by step, then says what it did. It asks before each change unless you pick otherwise below.</p>
          </div>
          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <FolderOpen className="size-4 text-muted-foreground" /> Working folder
            </span>
            <Input value={setup.dir} onChange={(e) => pick({ dir: e.target.value })} placeholder="Full path, e.g. D:\Study\cpp-lab" spellCheck={false} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="agent-read">It may also read</Label>
              <Select value={read || 'none'} onValueChange={(v) => pick({ read: v === 'none' ? '' : v })}>
                <SelectTrigger id="agent-read" className="w-full">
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
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="agent-approval">Approval</Label>
              <Select value={setup.approval} onValueChange={(v) => pick({ approval: v as AgentOptions['approval'] })}>
                <SelectTrigger id="agent-approval" className={setup.approval === 'all' ? 'w-full border-destructive text-destructive' : 'w-full'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(APPROVAL).map(([v, label]) => (
                    <SelectItem key={v} value={v}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">Steps at most (1–100)</span>
              <Input type="number" min={1} max={100} defaultValue={setup.maxSteps} onBlur={(e) => pick({ maxSteps: num(e.target.value, 1, 100, 50) })} />
            </label>
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">Tokens at most (not counting cache)</span>
              <Input type="number" min={10_000} step={10_000} defaultValue={setup.maxTokens} onBlur={(e) => pick({ maxTokens: num(e.target.value, 10_000, 10_000_000, 300_000) })} />
            </label>
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">Money at most, $ (empty: no limit)</span>
              <Input
                type="number"
                min={0.01}
                step={0.1}
                defaultValue={setup.maxUsd ?? ''}
                placeholder="e.g. 0.50"
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  pick({ maxUsd: v > 0 ? Math.min(v, 1000) : undefined });
                }}
              />
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Checkbox checked={setup.planFirst} onCheckedChange={(v) => pick({ planFirst: v === true })} />
              Show me the plan before it changes anything
            </label>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="agent-plan-model">Plan with (the first step and after a failed tool)</Label>
              <Select value={planModel ?? 'same'} onValueChange={(v) => pick({ planModel: v === 'same' ? undefined : v })}>
                <SelectTrigger id="agent-plan-model" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="same">The model chosen above, for every step</SelectItem>
                  {pickable(models).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {gitMissing && <p className="text-sm text-destructive">Git is not installed, so runs cannot be undone. Install Git for Windows (git-scm.com) and restart the app to get Undo.</p>}
          {setup.approval === 'all' && <p className="text-sm text-destructive">The agent will change files and run commands in this folder without asking. Undo puts files back; what commands did outside the folder cannot be undone.</p>}
          {dir ? (
            <Composer
              agentDir={dir}
              agent={{ approval: setup.approval, maxSteps: setup.maxSteps, maxTokens: setup.maxTokens, maxUsd: setup.maxUsd, planFirst: setup.planFirst, planModel }}
              notebookId={kind === 'notebook' ? id : undefined}
              projectId={kind === 'trev' ? id : undefined}
              placeholder="What should the agent do?"
            />
          ) : (
            <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Type the working folder above first: the task box opens then.</p>
          )}
          {runs.length > 0 && <ChatList chats={runs} href={(c) => chatPath(c.id, null, null, c.agent_dir)} />}
        </div>
      </div>
    </>
  );
}
