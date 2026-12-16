import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { AlertTriangle, AppWindow, BookOpen, CalendarCheck, CalendarDays, Check, FolderOpen, Gauge, GitBranch, GraduationCap, Layers, ListChecks, MessageSquareText, Pencil, Plus, Settings2, type LucideIcon } from 'lucide-react';
import { agentProjectsQuery, projectsQuery } from '@/api/queries.ts';
import { api } from '@/api/client.ts';
import { agentModelsQuery } from '@/components/models/AgentModelsPanel.tsx';
import { useCurrentProvider } from '@/state/models.ts';
import AgentProjectDialog from '@/components/agent/AgentProjectDialog.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { compose } from '@/components/ui-intelligent/compose.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Panel } from '@/pages/ProjectPage.tsx';
import RisingText from '@/components/layout/RisingText.tsx';
import { EmojiImg } from '@/components/layout/EmojiPicker.tsx';
import { EFFORT_LABEL, type AgentOptions, type AgentProject } from '@/types.ts';

// What the next task starts with: the last project and choices, so a run is set up once.
interface Setup extends AgentOptions {
  agentProjectId: string;
  read: string; // '' | 'trev:<id>': a Trev it may read besides the project (the notebooks have their own switch)
}
const KEY = 'agent-setup';
const DEFAULTS: Setup = { agentProjectId: '', read: '', approval: 'ask', maxSteps: 0, maxTokens: 0, notebooks: false, notes: true, unlimited: false };
const load = (): Setup => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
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

// The Agent tab: a heading, where it works (a project, a Trev it may read, the notebooks switch) and Run settings (plan
// first, limits, progress notes: set once, in a dialog), the task box at the bottom; its approval mode is on the box. The runs themselves are in the sidebar, by
// folder; one opens at /agent/:id (the chat view, with its steps and the run panel). ?dir=<path>: start in that folder;
// ?trev=<id>: also read that Trev.
export default function AgentPage() {
  const [setup, setSetup] = useState(load);
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
  const [params] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AgentProject | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const agentProjects = useQuery(agentProjectsQuery).data ?? [];
  const trevs = useQuery(projectsQuery).data ?? [];
  const { data: agentModels } = useQuery(agentModelsQuery);
  const provider = useCurrentProvider();
  const paidDefaultSteps = provider?.category === 'paid' && provider.guard && !provider.guard.unrestricted && !setup.unlimited ? provider.guard.agentDefaultMaxSteps : 0;
  const paidDefaultTokens = provider?.category === 'paid' && provider.guard && !provider.guard.unrestricted && !setup.unlimited ? provider.guard.agentDefaultMaxTokens : 0;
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
  // the sidebar's + on a project or legacy folder: a new run there
  const askedProject = params.get('project');
  const askedDir = params.get('dir');
  useEffect(() => {
    if (askedProject !== null) pick({ agentProjectId: askedProject });
    else if (askedDir) {
      const match = agentProjects.find((p) => p.dirs.includes(askedDir));
      if (match) pick({ agentProjectId: match.id });
    }
  }, [askedProject, askedDir, agentProjects]);
  // ?trev=<id>: a Trev page's "Run as agent", so the run reads that Trev
  const askedTrev = params.get('trev');
  useEffect(() => {
    if (askedTrev) pick({ read: `trev:${askedTrev}` });
  }, [askedTrev]);
  // a Trev deleted since it was picked (or a notebook picked before the switch): back to the project only
  const read = trevs.some((p) => `trev:${p.id}` === setup.read) ? setup.read : '';
  const selected = agentProjects.find((p) => p.id === setup.agentProjectId) ?? null;
  const folderCount = selected?.dirs.length ?? 0;
  // its folders in a git repository: a run can work in a worktree of each (Run settings → Worktree)
  const repos =
    useQuery({ queryKey: ['agent-project-git', selected?.id], queryFn: () => api<{ dir: string; branch: string; branches: string[]; remote: string | null }[]>(`/agent-projects/${selected!.id}/git`), enabled: !!selected }).data ?? [];
  const worktree = !!setup.worktree && repos.length > 0;
  // the list shows the 2 latest projects (the one picked always among them); all are in the picker on the chat box
  const shown = (selected ? [selected, ...agentProjects.filter((p) => p.id !== selected.id)] : agentProjects).slice(0, 2).sort((a, b) => agentProjects.indexOf(a) - agentProjects.indexOf(b));
  // 0 or empty: no limit
  const num = (v: string, min: number, max: number) => (Math.round(Number(v)) > 0 ? Math.min(max, Math.max(min, Math.round(Number(v)))) : 0);
  // a limit as it was kept (clamped, or none): the box shows that, not what was typed
  const kept = <T extends number | undefined>(e: React.FocusEvent<HTMLInputElement>, v: T) => ((e.currentTarget.value = v ? String(v) : ''), v);
  const limit = 'h-8 px-2 text-sm tabular-nums';
  // what Run settings changed from the defaults, on its button, so a limit set once is not forgotten
  const changed = [
    worktree && 'worktree',
    setup.maxSteps && `${setup.maxSteps} steps`,
    setup.maxTokens && `${setup.maxTokens.toLocaleString('en')} tokens`,
    setup.maxUsd && `$${setup.maxUsd}`,
    setup.unlimited && 'unlimited',
    setup.notes === false && 'no notes',
  ].filter(Boolean);

  return (
    <>
      <div className="flex-1 overflow-y-auto px-6 sm:px-10">
        <div className="mx-auto flex min-h-full max-w-4xl flex-col">
          {/* a heading that rises in word by word, where it works and the study tasks; the task box stays at the bottom as in a chat */}
          <div className="flex flex-1 flex-col justify-center gap-4 py-10">
            <header className="text-center">
              <h1 className="text-3xl font-semibold tracking-[-0.025em] text-balance sm:text-[2.5rem]">
                <RisingText text={greeting} />
              </h1>
            </header>

            {/* where it works, as a list to pick from (2 projects, then no project), its options on the card's last row */}
            <section aria-label="Where it works" className="mx-auto w-full max-w-xl overflow-hidden rounded-xl border bg-card text-sm">
              <div className="py-1">
                {[...shown, null].map((p) => {
                  const on = p ? selected?.id === p.id : !selected;
                  return (
                    <div key={p?.id ?? 'none'} className={cn('group flex items-center gap-1 pr-2', on && 'bg-accent/60')}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => pick({ agentProjectId: p?.id ?? '' })}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:text-foreground"
                      >
                        {p ? <FolderOpen className="size-4 shrink-0 text-muted-foreground" /> : <AppWindow className="size-4 shrink-0 text-muted-foreground" />}
                        <span className="min-w-0 truncate">{p ? p.name : 'Conversation (No project)'}</span>
                        {p && p.dirs.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{p.dirs.length} folders</span>}
                        {on && <Check className="ml-auto size-4 shrink-0 text-primary" />}
                      </button>
                      {p && (
                        <Button type="button" variant="ghost" size="icon" className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => setEditing(p)} title="Edit project folders and name" aria-label={`Edit ${p.name}`}>
                          <Pencil />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-1 border-t px-2 py-1.5">
                <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(true)} title="Create a new project with local folders">
                  <Plus /> New project
                </Button>
                <span className="flex-1" />
                <Label
                  htmlFor="agent-notebooks"
                  className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 font-normal hover:bg-accent"
                  title={
                    setup.notebooks
                      ? 'It reads all your notebooks (sources, notes, Studio, past chats) and can also write notes, add and tick sources, make Studio items and new notebooks. Undo does not cover notebooks.'
                      : 'Off: it still reads your notebooks (sources, notes, past chats) to answer you, but changes nothing in them.'
                  }
                >
                  <BookOpen className="size-4 text-muted-foreground" /> Notebooks
                  <Switch id="agent-notebooks" checked={!!setup.notebooks} onCheckedChange={(v) => pick({ notebooks: v })} />
                </Label>
                <Select value={read || 'none'} onValueChange={(v) => pick({ read: v === 'none' ? '' : v })}>
                  <SelectTrigger aria-label="It may also read a Trev" className="h-8 w-auto max-w-48 border-0 bg-transparent px-2 shadow-none hover:bg-accent dark:bg-transparent" title="A Trev it may also read, besides the project">
                    {/* SelectValue drops className and the trigger's own select-value styles miss it here, so style it from the wrapper */}
                    <span className="flex min-w-0 items-center gap-2 *:data-[slot=select-value]:flex *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2">
                      {/* a Trev picked shows its own icon, from its item */}
                      {!read && <Layers className="size-4 shrink-0 text-muted-foreground" />}
                      <SelectValue />
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No Trev</SelectItem>
                    {trevs.map((p) => (
                      <SelectItem key={p.id} value={`trev:${p.id}`}>
                        {p.icon ? <EmojiImg emoji={p.icon} className="size-4 shrink-0" /> : <FolderOpen className="size-4 text-muted-foreground" />}
                        <span className="truncate">{p.name}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSettingsOpen(true)} title={`Models, limits, progress notes${changed.length ? `: ${changed.join(', ')}` : ''}`}>
                  <Settings2 /> Settings
                  {changed.length > 0 && <span className="size-1.5 rounded-full bg-primary" aria-label={`changed: ${changed.join(', ')}`} />}
                </Button>
              </div>
            </section>

            {/* study tasks the notebook tools are made for (agent/notebooks.ts): they turn the notebooks on and fill the box */}
            <section aria-label="Study" className="mx-auto w-full max-w-xl overflow-hidden rounded-xl border bg-card py-1 text-sm">
              {STUDY.map(([Icon, label, task]) => (
                <button
                  key={label}
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-accent/60"
                  onClick={() => {
                    pick({ notebooks: true });
                    compose(task);
                  }}
                >
                  <span className="font-medium text-primary">Study</span>
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  {label}
                </button>
              ))}
            </section>
          </div>

        </div>
      </div>
      {/* at the bottom, where the run's chat keeps it */}
      <Composer
        agentDir={selected ? (selected.dirs[0] ?? '') : ''}
        agentProjectId={selected?.id}
        agent={{ approval: setup.approval, maxSteps: setup.maxSteps, maxTokens: setup.maxTokens, maxUsd: setup.maxUsd, notebooks: !!setup.notebooks, notes: setup.notes !== false, unlimited: !!setup.unlimited, worktree, worktreeBases: worktree ? setup.worktreeBases : undefined, worktreePrefix: worktree ? setup.worktreePrefix : undefined }}
        onApprovalChange={(approval) => pick({ approval })}
        projectId={read ? read.slice('trev:'.length) : undefined}
        // the project it works in, on the strip as a run's chat shows it (ChatPage's agentBar), to pick from all of them
        strip={
          <Select value={selected?.id ?? 'none'} onValueChange={(v) => pick({ agentProjectId: v === 'none' ? '' : v })}>
            <SelectTrigger aria-label="Agent project" className="ml-1.5 h-8 w-auto max-w-64 rounded-full border-0 bg-transparent px-2.5 text-sm font-medium shadow-none hover:bg-accent dark:bg-transparent" title={selected ? selected.dirs.join('\n') : 'No folder: it works in the app'}>
              <span className="flex min-w-0 items-center gap-1.5">
                {selected ? <FolderOpen className="size-4 shrink-0 text-muted-foreground" /> : <AppWindow className="size-4 shrink-0 text-muted-foreground" />}
                <span className="truncate">
                  <SelectValue />
                </span>
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Conversation (No project)</SelectItem>
              {agentProjects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                  {p.dirs.length > 1 ? ` (${p.dirs.length} folders)` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
        placeholder={
          folderCount > 1
            ? setup.notebooks
              ? 'What should the agent do across these folders and your notebooks?'
              : 'What should the agent do across these project folders?'
            : folderCount === 1
              ? setup.notebooks
                ? 'What should the agent do in this project and your notebooks?'
                : 'What should the agent do in this project?'
              : setup.notebooks
                ? 'What should the agent do in your notebooks?'
                : 'What should the agent do in the app? E.g. give my C++ Trev a 🧠 icon'
        }
      />
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="gap-4 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Run settings</DialogTitle>
            <DialogDescription>For the next runs from this page. Approval is on the chat box.</DialogDescription>
          </DialogHeader>
          <Panel icon={<ListChecks />} title="Models" action={null}>
            <p className="text-xs text-muted-foreground">It starts changing files as soon as it knows how. To see and OK a plan first, start the message with /plan.</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
              <div className="space-y-0.5">
                <div>
                  Plan:{' '}
                  <span className="font-medium text-foreground">
                    {agentModels?.plan?.model ?? 'Same as chat model'}
                    {agentModels?.plan && agentModels.planEffort ? ` (${EFFORT_LABEL[agentModels.planEffort]} effort)` : ''}
                  </span>
                </div>
                <div>
                  Subagents: <span className="font-medium text-foreground">{agentModels?.sub?.model ?? 'Flexible (same model by default)'}</span>
                </div>
                <div>
                  Browser: <span className="font-medium text-foreground">{agentModels?.browser?.model ?? 'Auto (vision / chat model)'}</span>
                </div>
              </div>
              <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                <Link to="/models?tab=agent">Configure in Models</Link>
              </Button>
            </div>
          </Panel>
          <hr className="border-border" />
          <Panel
            icon={<GitBranch />}
            title="Worktree"
            action={<Switch checked={worktree} disabled={!repos.length} onCheckedChange={(v) => pick({ worktree: v })} aria-label="Work in a git worktree on a branch of its own" />}
          >
            <p className="text-xs text-muted-foreground">
              {!repos.length
                ? 'For a project folder in a git repository with a commit: the run then works on a branch of its own, and your checkout stays as it is.'
                : worktree
                  ? 'Each run works in its own git worktree on a new branch named after the task; your checkout stays as it is. Commit, push and open a pull request from the Git tab. Files git ignores are copied only when .worktreeinclude names them (such as .env).'
                  : 'Off: it works in your folders as they are.'}
            </p>
            {worktree && (
              <div className="mt-3 grid gap-2">
                {repos.map((r) => (
                  <label key={r.dir} className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span className="min-w-0 truncate" title={r.dir}>
                      {repos.length > 1 ? `${r.dir.split(/[\\/]/).filter(Boolean).at(-1)}: from` : 'Start from'}
                    </span>
                    <Select value={setup.worktreeBases?.[r.dir] && (r.branches.includes(setup.worktreeBases[r.dir]) || setup.worktreeBases[r.dir] === r.remote) ? setup.worktreeBases[r.dir] : r.branch} onValueChange={(v) => pick({ worktreeBases: { ...setup.worktreeBases, [r.dir]: v } })}>
                      <SelectTrigger className="h-8 w-48 font-mono text-xs" aria-label={`Branch the worktree of ${r.dir} starts from`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {r.remote && (
                          <SelectItem value={r.remote} className="font-mono text-xs">
                            {r.remote} (fetched first)
                          </SelectItem>
                        )}
                        {(r.branches.includes(r.branch) ? r.branches : [r.branch, ...r.branches]).map((b) => (
                          <SelectItem key={b} value={b} className="font-mono text-xs">
                            {b}
                            {b === r.branch ? ' (checked out)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                ))}
                <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  Branch names start with
                  <Input
                    className="h-8 w-48 font-mono text-xs"
                    defaultValue={setup.worktreePrefix ?? 'trev/'}
                    maxLength={30}
                    placeholder="trev/"
                    aria-label="Branch name prefix"
                    onBlur={(e) => pick({ worktreePrefix: e.target.value.trim() })}
                  />
                </label>
              </div>
            )}
          </Panel>
          <hr className="border-border" />
          <Panel icon={<Gauge />} title="Limits" action={null}>
            <div className="grid grid-cols-3 gap-2">
              <label className="grid gap-1 text-xs text-muted-foreground">
                Steps
                <Input className={limit} type="number" min={0} max={100} defaultValue={setup.maxSteps || ''} placeholder={paidDefaultSteps ? `${paidDefaultSteps} (Paid default)` : 'none'} onBlur={(e) => pick({ maxSteps: kept(e, num(e.target.value, 1, 100)) })} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                Tokens
                <Input className={limit} type="number" min={0} step={10_000} defaultValue={setup.maxTokens || ''} placeholder={paidDefaultTokens ? `${paidDefaultTokens.toLocaleString()} (Paid default)` : 'none'} onBlur={(e) => pick({ maxTokens: kept(e, num(e.target.value, 10_000, 10_000_000)) })} />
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
            {provider?.category === 'paid' && (
              <div className="mt-3 space-y-2 rounded-lg border border-border bg-background/60 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium">No limits (override Paid defaults)</div>
                    <div className="text-[11px] text-muted-foreground">Run without Paid default step or token caps.</div>
                  </div>
                  <Switch checked={!!setup.unlimited} onCheckedChange={(v) => pick({ unlimited: v })} aria-label="No limits (override Paid defaults)" />
                </div>
                {setup.unlimited && (
                  <p className="flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/15 px-2 py-1 text-[11px] font-medium text-destructive">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Unlimited on Paid API: Agent step &amp; token safety caps are disabled for this run.
                  </p>
                )}
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">Empty or 0: no limit (or Paid default when on a Paid API key). Steps up to 100; tokens not counting cache. At a limit it stops and sums up what it did.</p>
          </Panel>
          <hr className="border-border" />
          <Panel icon={<MessageSquareText />} title="Progress notes" action={<Switch checked={setup.notes !== false} onCheckedChange={(v) => pick({ notes: v })} aria-label="Say in one line what it does before each group of steps" />}>
            <p className="text-xs text-muted-foreground">
              {setup.notes !== false ? 'Before each group of steps it says in one line what it is about to do, so you can follow the run.' : 'Off: it works without saying what it is doing; open the steps to follow it.'} Never with a model on this computer (Ollama,
              llama.cpp): a small model told it may write then forgets to call its tools.
            </p>
          </Panel>
        </DialogContent>
      </Dialog>
      <AgentProjectDialog
        open={creating || !!editing}
        onOpenChange={(v) => {
          if (!v) {
            setCreating(false);
            setEditing(null);
          }
        }}
        project={editing}
        onSaved={(p) => pick({ agentProjectId: p.id })}
        onSkip={() => pick({ agentProjectId: '' })}
      />
    </>
  );
}
