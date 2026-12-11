import { useEffect, useState, type ReactNode } from 'react';
import { noAnsi } from '@/lib/tool-view.ts';
import { Bot, ChevronRight, GitBranch, Circle, CircleCheck, CirclePause, CircleDollarSign, FileDiff, FileText, Globe, Info, ListChecks, SquareTerminal } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { folderKey, undoneText, type Undone } from '@/state/chat.ts';
import FilesTab from '@/components/agent/FilesTab.tsx';
import GitTab from '@/components/agent/GitTab.tsx';
import BrowserView, { ServerList, useBackground, useBrowserSteps } from '@/components/agent/BrowserView.tsx';
import { useSearchParams } from 'react-router';
import { closeDrawer, guard, useStore } from '@/state/store.ts';
import { usePrices } from '@/state/models.ts';
import { fmtUsd, replyCost } from '@/lib/cost.ts';
import { cn, fmtDuration } from '@/lib/utils';
import { approvalMeta } from '@/lib/approval.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { PlanView, useOpenPlan } from '@/components/chat/PlanCard.tsx';
import { planOf, type AskPlan } from '@/lib/ask.ts';
import { latestTodo } from '@/lib/tool-label.ts';
import { runReport, type ChangedFile } from '@/lib/run-report.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { Button } from '@/components/ui/button';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import { groupHelpers, HelperIcon, helperBusy, helperName, helperUsage, usageText, type Helper } from '@/components/agent/HelperChat.tsx';
import type { ConvView, Message, ToolCall } from '@/types.ts';
import PanelHeader from '@/components/layout/PanelHeader.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// Undoes what reply `messageId` and every later one did to the folder (`paths`: only those files), after asking.
// `step`: back to the folder as that step of the reply left it. `alone`: that reply only, the later ones kept.
export async function undoRun(conversationId: string, messageId: string, paths?: string[], how: { step?: number; alone?: boolean } = {}) {
  const ok = await ask({
    title: how.step ? `Go back to step ${how.step}?` : how.alone ? 'Undo only this run?' : paths ? `Undo the changes to ${paths.join(', ')}?` : 'Undo this run?',
    description: `${
      how.step
        ? 'The folder goes back to how it was right after this step: what the run did after it, and every later run, is undone'
        : how.alone
          ? 'What this run changed comes back as it was before it, and files it created are deleted. Later runs stay: a file one of them changed again is kept'
          : paths
            ? 'The file comes back as it was before this run'
            : 'Files this run (and any later one) changed or deleted come back as they were before it, and files it created are deleted'
    }. Files you changed yourself since are kept. Commands it ran (installs, files outside the folder) cannot be undone.`,
    confirm: how.step ? 'Go back' : 'Undo',
    destructive: true,
  });
  if (ok === null) return;
  const r = await guard(() => api<Undone>(`/conversations/${conversationId}/undo`, 'POST', { messageId, paths, ...how }));
  if (!r) return;
  toast.success(`Undone: ${undoneText(r)}`);
  void queryClient.invalidateQueries({ queryKey: folderKey(conversationId) });
}

const TABS = [
  ['plan', 'Plan', ListChecks],
  ['files', 'Files', FileDiff],
  ['git', 'Git', GitBranch],
  ['commands', 'Commands', SquareTerminal],
  ['browser', 'Browser', Globe],
  ['helpers', 'Subagents', Bot],
  ['cost', 'Cost', CircleDollarSign],
  ['info', 'Info', Info],
] as const;
type Tab = (typeof TABS)[number][0];
// One command of the Commands tab: one it ran, or one left running in the background (`job`).
interface CmdRow {
  id: string;
  job?: string;
  title: string; // the description it gave, else the command
  command: string;
  running: boolean;
  start?: number;
  ms?: number;
  code?: string;
  out: string;
  failed: boolean;
}

const argsOf = (c: ToolCall): Record<string, unknown> => {
  try {
    return JSON.parse(c.args) ?? {};
  } catch {
    return {};
  }
};
const fmt = (n: number) => n.toLocaleString('en');

const Empty = ({ icon, children }: { icon: ReactNode; children: string }) => (
  <div className="flex flex-col items-center gap-3 px-4 py-12 text-center text-muted-foreground [&_svg]:size-6">
    {icon}
    {children}
  </div>
);

// An agent run's side panel: its plan, the files it changed (each run and file can be undone), the commands it ran
// with their output, the helpers it gave searches to (each opens as a page of its own), and what it cost. Built from the replies' steps, and from the reply being written while it runs.
// The Browser tab is the agent's browser (BrowserView.tsx), shown while the address has ?browser (live, or full: the
// panel takes the chat's place too); any other tab drops it, so the Composer's Browser button and links to a page open it.
// inset: room on the left for the app's sidebar button (Layout.tsx), which floats over a panel on the left
export default function RunPanel({ conversationId, data, onClose, inset = false }: { conversationId: string; data: ConvView; onClose?: () => void; inset?: boolean }) {
  const [picked, setPicked] = useState<Exclude<Tab, 'browser'>>('plan');
  const [params, setParams] = useSearchParams(); // ?helper=<call id>: the helper whose page is open
  const browserAt = params.get('browser');
  const tab: Tab = browserAt ? 'browser' : picked;
  // one change of the address for each (`drop`: more params to take off): two in a row would each start from the same
  // address, the second undoing the first
  const setTab = (t: Tab, drop: string[] = []) => {
    if (t !== 'browser') setPicked(t);
    if (!drop.length && (t === 'browser') === !!browserAt) return;
    setParams((p) => (t === 'browser' ? p.get('browser') || p.set('browser', 'live') : p.delete('browser'), drop.forEach((k) => p.delete(k)), p), { replace: true });
  };
  const narrow = useStore((s) => s.narrow);
  // ?file=<path>: a file named in the chat (ToolCallCard), opened in the Files tab once and then dropped from the address
  // a path the model wrote in full is made relative to its folder, as the tab lists them
  // shortcut: two folders with the same name get "-2" in the tab, not matched here; match workspaceRoots' names if that bites
  const showFile = (() => {
    const raw = params.get('file');
    if (!raw) return null;
    const dirs = data.conversation.agent_dirs?.length ? data.conversation.agent_dirs : data.conversation.agent_dir ? [data.conversation.agent_dir] : [];
    for (const d of dirs) {
      const root = d.replace(/\\/g, '/').replace(/\/+$/, '');
      if (raw.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
        const rest = raw.slice(root.length + 1);
        return dirs.length > 1 ? `${root.slice(root.lastIndexOf('/') + 1)}/${rest}` : rest;
      }
    }
    return raw;
  })();
  useEffect(() => {
    if (showFile) setTab('files');
  }, [showFile]);
  // ?tab=<tab>: a tab asked for from elsewhere (the browser's "Show dev server logs"), opened once
  const askedTab = params.get('tab');
  useEffect(() => {
    if (askedTab) setTab(TABS.some(([id]) => id === askedTab) ? (askedTab as Tab) : tab, ['tab']);
  }, [askedTab]);
  // ?plan=<call id>: a plan opened from the chat or the list below (PlanCard.tsx), read in the Plan tab
  const planId = params.get('plan');
  useEffect(() => {
    if (planId) setTab('plan');
  }, [planId]);
  const openPlan = useOpenPlan(conversationId);
  const fileShown = () => setParams((p) => (p.delete('file'), p), { replace: true });
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const prices = usePrices();
  // the reply being written: its tokens and cost so far, as the server reports them after each request
  const spent = streaming?.spent;
  const liveStats = spent ? ({ billed: { prompt: spent.prompt, cached: spent.cached, provider: '' }, completionTokens: spent.out, usd: spent.usd } as Message['stats']) : null;
  const replies: (Pick<Message, 'id' | 'stats' | 'model'> & { calls: ToolCall[] })[] = data.messages
    .filter((m) => m.role === 'assistant')
    .map((m) => ({ id: m.id, stats: streaming?.id === m.id ? (liveStats ?? m.stats) : m.stats, model: m.model, calls: (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])).flatMap((r) => r.calls) }));
  if (streaming && !replies.some((r) => r.id === streaming.id)) replies.push({ id: streaming.id, stats: liveStats, model: null, calls: streaming.rounds.flatMap((r) => r.calls) });
  const busy = !!streaming || !!data.active;
  const calls = replies.flatMap((r) => r.calls);
  const browserSteps = useBrowserSteps(conversationId, data);
  const browsing = !!streaming && streaming.rounds.some((r) => r.calls.some((c) => c.name.startsWith('browser_'))); // the agent uses it now

  // the checklist as its latest todo_write left it (tool-label.ts todoOf: old calls' {text, done} too)
  const items = (latestTodo(calls) ?? []).map((i) => ({ text: i.text, done: i.status === 'completed', now: i.status === 'in_progress', waiting: i.status === 'waiting', note: i.note }));
  const next = items.some((i) => i.now) ? items.findIndex((i) => i.now) : items.findIndex((i) => !i.done); // older lists mark none
  const plans = calls.map(planOf).filter((p): p is AskPlan => !!p); // the plans it showed for an OK, oldest first
  const shownPlan = planId ? plans.find((p) => p.id === planId) : undefined;
  const allCalls = calls.flatMap((c) => (c.sub?.steps.length ? [c, ...c.sub.steps] : [c]));
  // the files its own steps (and worker subagents) wrote: all the Files tab has to show when the folder has no snapshot
  const touched = [...new Set(allCalls.filter((c) => (c.name === 'ws_write' || c.name === 'ws_edit') && c.status === 'done').map((c) => String(argsOf(c).path ?? '').replace(/\\/g, '/')))];
  const commands = calls.flatMap((c) => [
    ...(c.name === 'run_command' ? [{ c, owner: '' }] : []),
    ...(c.sub?.steps.filter((s) => s.name === 'run_command').map((s) => ({ c: s, owner: helperName(c) })) ?? []),
  ]);
  const helpers = groupHelpers(calls); // a subagent with its follow-ups is one row; the ones the agent closed fold away
  const helperRow = (c: Helper) => {
    const steps = c.turns.reduce((n, t) => n + (t.sub?.steps.length ?? 0), 0);
    const used = helperUsage(c);
    const on = params.get('helper') === c.key;
    return (
      <li key={c.key}>
        {/* opens the helper's own page in place of the chat, with its tab under the top bar (ChatPage) */}
        <button
          onClick={() => {
            setParams((p) => (p.set('helper', c.key), p));
            closeDrawer(); // on a narrow screen this panel covers the chat
          }}
          aria-current={on ? 'page' : undefined}
          className={cn('flex w-full cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-left transition-colors hover:bg-accent/50', on && 'border-primary/50 bg-accent/50')}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted">
            <HelperIcon call={c} className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate font-medium', c.status === 'error' && 'text-destructive')}>{helperName(c)}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {[c.sub?.mode === 'write' && 'Changes files', c.sub?.model, c.sub && `${steps} step${steps === 1 ? '' : 's'}`, c.turns.length > 1 && `${c.turns.length} jobs`, c.status === 'error' && 'no report'].filter(Boolean).join(' · ')}
            </span>
            {used && <span className="block truncate text-xs text-muted-foreground tabular-nums">{usageText(used)}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
            {helperBusy(c) ? (
              <>
                <Spinner kind="helper" className="size-3.5" />
                {c.startedAt && <Elapsed start={c.startedAt} />}
              </>
            ) : (
              c.ms !== undefined && fmtDuration(c.ms)
            )}
          </span>
        </button>
      </li>
    );
  };
  // commands left running (a dev server, a watcher)
  const bg = useBackground(conversationId, busy, !!data.conversation.agent_dir || (data.conversation.agent_dirs?.length ?? 0) > 0);
  const jobs = bg.data ?? [];
  const live = jobs.filter((j) => j.code === null).length;
  // run_command with background answers "Started in the background as bg1": that command shows as its job, live
  // shortcut: job ids restart at bg1 when the server restarts, so an old call may take a new job's place; key jobs by run if that shows
  const jobOf = (c: ToolCall) => /background as (bg\d+)/.exec(c.result ?? '')?.[1];
  const title = (c: ToolCall | undefined, command: string) => String((c && argsOf(c).description) || '').trim() || command;
  const cmds: CmdRow[] = [
    ...commands
      .filter(({ c }) => !jobs.some((j) => j.id === jobOf(c)))
      .map(({ c, owner }) => {
        const command = String(argsOf(c).command ?? '');
        const code = /^exit code: (\S+)/.exec(c.result ?? '')?.[1];
        const running = c.status === 'running' || c.status === 'pending';
        const out = noAnsi(c.result ?? '').replace(/^exit code: [^\n]*\n?/, '').replace(/^stdout:\n/, '').trim();
        const label = title(c, command);
        return { id: c.id, title: owner ? `[${owner}] ${label}` : label, command, running, start: c.startedAt, ms: c.ms, code, out, failed: c.status === 'error' || c.status === 'denied' || (code !== undefined && code !== '0') };
      }),
    ...jobs.map((j) => {
      const hit = commands.find(({ c }) => jobOf(c) === j.id);
      const label = title(hit?.c, j.command);
      return {
        id: j.id,
        job: j.id,
        title: hit?.owner ? `[${hit.owner}] ${label}` : label,
        command: j.command,
        running: j.code === null,
        start: j.startedAt,
        ms: j.code === null ? undefined : (j.endedAt ?? j.startedAt) - j.startedAt,
        code: j.code === null ? undefined : String(j.code),
        out: noAnsi(j.out).trim(),
        failed: j.code !== null && j.code !== 0,
      };
    }),
  ].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  const costs = replies.map((r) => replyCost(r.stats, r.model, prices));
  const total = costs.some((c) => c !== undefined) ? costs.reduce<number>((s, c) => s + (c ?? 0), 0) : undefined;
  const limits = (() => {
    try {
      return { approval: 'ask', maxSteps: 0, maxTokens: 0, ...JSON.parse(data.conversation.agent_json ?? '{}') };
    } catch {
      return { approval: 'ask', maxSteps: 0, maxTokens: 0 };
    }
  })();

  // the run as Markdown, with the files that differ from before its first run when it has a folder
  const exportReport = async () => {
    const changed = data.conversation.agent_dir ? ((await api<{ files: ChangedFile[] }>(`/conversations/${conversationId}/changes`).catch(() => null))?.files ?? []) : [];
    downloadBlob(`${data.conversation.title || 'Agent run'}.md`, new Blob([runReport(data, changed)], { type: 'text/markdown;charset=utf-8' }));
  };

  return (
    <div className="flex h-full flex-col bg-sidebar/50">
      <PanelHeader
        label="Run"
        tabs={data.conversation.agent_worktrees?.length ? TABS : TABS.filter(([id]) => id !== 'git')}
        tab={tab}
        onTab={(id) => setTab(id)}
        onClose={onClose}
        closeLabel="Hide run panel"
        inset={inset}
        badge={(id) =>
          id === 'commands' && live > 0 ? <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-green-500" title={`${live} running in the background`} />
          : id === 'browser' && browsing && tab !== 'browser' ? <span className="absolute top-1.5 right-1.5 size-1.5 animate-pulse rounded-full bg-red-500" title="The agent is using the browser" />
          : null
        }
      />
      {tab === 'browser' && (
        <div className="flex min-h-0 flex-1">
        <BrowserView
          conversationId={conversationId}
          steps={browserSteps}
          busy={busy}
          onClose={() => setTab(picked)}
          expanded={browserAt === 'full'}
          onExpand={narrow ? undefined : () => setParams((p) => (p.set('browser', browserAt === 'full' ? 'live' : 'full'), p), { replace: true })}
        />
        </div>
      )}
      <div className={cn('min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm', tab === 'browser' && 'hidden')}>
        {tab === 'plan' && planId && (
          <PlanView key={planId} conversationId={conversationId} id={planId} title={shownPlan?.title ?? 'Plan'} onBack={() => setTab('plan', ['plan'])} />
        )}
        {tab === 'plan' && !planId &&
          (items.length ? (
            <>
              <p className="text-xs text-muted-foreground tabular-nums">
                {items.filter((i) => i.done).length} of {items.length} done
              </p>
              <ul className="space-y-2">
                {items.map((i, n) => {
                  const now = busy && n === next; // the item it is working on
                  return (
                    <li key={n} className={cn('flex gap-2', i.done && 'text-muted-foreground', now && 'font-medium')}>
                      {i.done ? <CircleCheck className="mt-0.5 size-4 shrink-0" /> : i.waiting ? <CirclePause className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Paused, waiting" /> : now ? <Spinner kind="tool" className="mt-0.5 size-4 shrink-0" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0">
                        {i.text}
                        {i.waiting && <span className="block text-xs text-muted-foreground">{i.note || 'Waiting'}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            !plans.length && <Empty icon={<ListChecks />}>No plan yet: the agent writes one for tasks of several steps.</Empty>
          ))}
        {tab === 'plan' && !planId && plans.length > 0 && (
          <section className="space-y-2 pt-2" aria-label="Plans">
            <h3 className="text-sm text-muted-foreground">Plans</h3>
            <ul className="space-y-1">
              {plans.map((p) => (
                <li key={p.id}>
                  <button onClick={() => void openPlan(p.id)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-left transition-colors hover:bg-accent/50">
                    <FileText className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.title}</span>
                      {p.about && <span className="block truncate text-xs text-muted-foreground">{p.about}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'files' && <FilesTab conversationId={conversationId} replies={replies.map((r) => r.id)} busy={busy} touched={touched} onUndo={(id, paths, alone) => void undoRun(conversationId, id, paths, { alone })} show={showFile} onShown={fileShown} />}

        {tab === 'git' && <GitTab conversationId={conversationId} busy={busy} multi={(data.conversation.agent_dirs?.length ?? 0) > 1} />}

        {tab === 'commands' && jobs.some((j) => j.code === null && j.url) && (
          <section className="space-y-2" aria-label="Servers">
            <h3 className="text-sm text-muted-foreground">Servers</h3>
            <ServerList conversationId={conversationId} jobs={jobs} busy={busy} />
          </section>
        )}
        {tab === 'commands' &&
          (cmds.length ? (
            (['Running', 'Finished'] as const).map((group) => {
              const list = cmds.filter((r) => r.running === (group === 'Running'));
              return (
                list.length > 0 && (
                  <details key={group} open className="group/g space-y-2">
                    <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                      <ChevronRight className="size-4 transition-transform group-open/g:rotate-90" />
                      {group} <span className="tabular-nums">{list.length}</span>
                    </summary>
                    {list.map((r) => (
                      <details key={r.id} open={r.running && !!r.job} className="group/c overflow-hidden rounded-xl border bg-card">
                        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/c:rotate-90" />
                          <span className={cn('min-w-0 flex-1 truncate', r.failed && 'text-destructive')} title={r.command}>
                            {r.title}
                          </span>
                          {r.running ? (
                            <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
                              <Spinner kind="tool" className="size-3.5" />
                              {r.start && <Elapsed start={r.start} />}
                            </span>
                          ) : (
                            <span className={cn('shrink-0 text-xs tabular-nums', r.failed ? 'text-destructive' : 'text-muted-foreground')}>
                              {r.failed && r.code !== undefined && `exit ${r.code} · `}
                              {r.ms !== undefined && fmtDuration(r.ms)}
                            </span>
                          )}
                          {r.job && r.running && (
                            <button
                              className="shrink-0 cursor-pointer rounded px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-destructive"
                              onClick={(e) => {
                                e.preventDefault(); // not the summary's open/close
                                void guard(() => api(`/conversations/${conversationId}/background/${r.job}/stop`, 'POST')).then(() => bg.refetch());
                              }}
                            >
                              Stop
                            </button>
                          )}
                        </summary>
                        <pre className="border-t px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap text-muted-foreground">
                          <span className="select-none">$ </span>
                          {r.command}
                        </pre>
                        <pre className="max-h-72 overflow-auto border-t px-3 py-2 text-xs whitespace-pre-wrap">{r.out || (r.running ? '(nothing printed yet)' : '(no output)')}</pre>
                      </details>
                    ))}
                  </details>
                )
              );
            })
          ) : (
            <Empty icon={<SquareTerminal />}>No command run yet. Each one shows here, running or finished, with its output.</Empty>
          ))}

        {tab === 'helpers' &&
          (helpers.length ? (
            <>
              <ul className="space-y-1">{helpers.filter((c) => !c.closed).map(helperRow)}</ul>
              {helpers.some((c) => c.closed) && (
                <details>
                  <summary className="cursor-pointer py-1 text-xs text-muted-foreground select-none">Closed by the agent ({helpers.filter((c) => c.closed).length})</summary>
                  <ul className="space-y-1 opacity-70">{helpers.filter((c) => c.closed).map(helperRow)}</ul>
                </details>
              )}
            </>
          ) : (
            <Empty icon={<Bot />}>No subagent yet. Subagents read files in normal mode and can also edit and run commands as workers in Ultracode: each shows here, click it to read its work.</Empty>
          ))}

        {tab === 'cost' && (
          <>
            <Button variant="outline" size="sm" className="h-8 text-xs" disabled={busy} onClick={() => void exportReport()} title="The tasks, the steps they took, what they answered and the files they changed, as a Markdown file">
              <FileText /> Export report (Markdown)
            </Button>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Spent</dt>
              <dd className="font-medium tabular-nums">
                {total === undefined ? '–' : fmtUsd(total)} · {calls.length} step{calls.length === 1 ? '' : 's'}
              </dd>
              <dt className="text-muted-foreground">Limits</dt>
              <dd className="tabular-nums">
                {limits.maxSteps || 'No'} step limit · {limits.maxTokens ? fmt(limits.maxTokens) : 'no'} token limit{limits.maxUsd ? ` · $${limits.maxUsd}` : ''}
              </dd>
              <dt className="text-muted-foreground">Approval</dt>
              <dd>
                {approvalMeta(limits.approval).title}
              </dd>
            </dl>
            <table className="w-full text-xs tabular-nums">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 text-left font-normal">Run</th>
                  <th className="text-right font-normal">Steps</th>
                  <th className="text-right font-normal">In (cached)</th>
                  <th className="text-right font-normal">Out</th>
                  <th className="text-right font-normal">Cost</th>
                </tr>
              </thead>
              <tbody>
                {replies.map((r, n) => {
                  const cost = costs[n];
                  return (
                    <tr key={r.id} className="border-t">
                      <td className="py-1">{n + 1}</td>
                      <td className="text-right">{r.calls.length}</td>
                      <td className="text-right">{r.stats?.billed ? `${fmt(r.stats.billed.prompt)} (${fmt(r.stats.billed.cached)})` : '–'}</td>
                      <td className="text-right">{r.stats?.completionTokens ? fmt(r.stats.completionTokens) : '–'}</td>
                      <td className="text-right">{cost === undefined ? '–' : fmtUsd(cost)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {busy && <p className="text-muted-foreground">The run being written counts up after each model request, its subagents' at their own model's price.</p>}
          </>
        )}

        {tab === 'info' && <InfoPanel conversationId={conversationId} notebook />}
      </div>
    </div>
  );
}
