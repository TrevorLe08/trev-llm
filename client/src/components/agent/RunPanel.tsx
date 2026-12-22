import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { noAnsi } from '@/lib/tool-view.ts';
import { AlertTriangle, Bot, ChevronRight, GitBranch, Circle, CircleCheck, CirclePause, CircleX, CircleDollarSign, FileDiff, FileText, Globe, Info, ListChecks, Square, StickyNote, SquareTerminal, Terminal as TerminalIcon, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { conversationQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { folderKey, undoneText, type Undone } from '@/state/chat.ts';
import FilesTab from '@/components/agent/FilesTab.tsx';
import InstructionsTab from '@/components/agent/InstructionsTab.tsx';
import GitTab from '@/components/agent/GitTab.tsx';
import TerminalTab from '@/components/agent/TerminalTab.tsx';
import BrowserView, { ServerList, useBackground, useBrowserSteps } from '@/components/agent/BrowserView.tsx';
import { useSearchParams } from 'react-router';
import { closeDrawer, guard, useStore } from '@/state/store.ts';
import { usePrices } from '@/state/models.ts';
import { cacheHitRate, fmtPct, fmtUsd, replyCacheSaved, replyCost } from '@/lib/cost.ts';
import { modelLabel } from '@/lib/model-name.ts';
import { cn, fmtDuration } from '@/lib/utils';
import { agentSettings, approvalMeta } from '@/lib/approval.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import CacheWarmthBadge from '@/components/chat/CacheWarmthBadge.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { PlanView, useOpenPlan } from '@/components/chat/PlanCard.tsx';
import { planOf, type AskPlan } from '@/lib/ask.ts';
import { hasBrowserCall, latestTodo } from '@/lib/tool-label.ts';
import { runReport, type ChangedFile } from '@/lib/run-report.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import { HelperIcon, helperBusy, helperName, helperUsage, usageText, useHelpers, type Helper } from '@/components/agent/HelperChat.tsx';
import type { ConvView, CostBreakdown, Message, RoleCost, ToolCall } from '@/types.ts';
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
  ['terminal', 'Terminal', TerminalIcon],
  ['browser', 'Browser', Globe],
  // the rest in the header's menu (MAIN_TABS)
  ['instructions', 'Instructions', StickyNote],
  ['git', 'Git', GitBranch],
  ['commands', 'Commands', SquareTerminal],
  ['helpers', 'Subagents', Bot],
  ['cost', 'Cost', CircleDollarSign],
  ['info', 'Info', Info],
] as const;
const MAIN_TABS = 4;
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
  const [showBreakdown, setShowBreakdown] = useState(false);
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
  const activeProviderId = useStore((s) => s.providerId);
  const { data: providers = [] } = useQuery(providersQuery);
  const prices = usePrices();
  // the reply being written: its tokens and cost so far, as the server reports them after each request
  const spent = streaming?.spent;
  const liveStats = spent
    ? ({
        providerId: activeProviderId,
        billed: { prompt: spent.prompt, cached: spent.cached, provider: activeProviderId },
        completionTokens: spent.out,
        usd: spent.usd,
        savedUsd: spent.savedUsd,
        ...(spent.breakdown && { costBreakdown: spent.breakdown }),
        ...(spent.at && {
          lastCache: {
            prompt: spent.lastPrompt ?? 0,
            cached: spent.lastCached ?? 0,
            at: spent.at,
            ...(spent.cacheDropped && { dropped: true }),
          },
        }),
      } as Message['stats'])
    : null;
  const replies: (Pick<Message, 'id' | 'stats' | 'model'> & { calls: ToolCall[] })[] = data.messages
    .filter((m) => m.role === 'assistant')
    .map((m) => ({ id: m.id, stats: streaming?.id === m.id ? (liveStats ?? m.stats) : m.stats, model: m.model, calls: (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])).flatMap((r) => r.calls) }));
  if (streaming && !replies.some((r) => r.id === streaming.id)) replies.push({ id: streaming.id, stats: liveStats, model: null, calls: streaming.rounds.flatMap((r) => r.calls) });
  const busy = !!streaming || !!data.active;
  const calls = replies.flatMap((r) => r.calls);
  const browserSteps = useBrowserSteps(conversationId, data);
  const browsing =
    !!streaming &&
    (streaming.rounds.some((r) => r.calls.some(hasBrowserCall)) ||
      data.messages.some((m) => m.id !== streaming.id && m.role === 'assistant' && m.steps?.some((r) => r.calls.some((c) => c.name === 'sub_agent' && c.sub?.mode === 'browser' && c.status === 'running')))); // the agent or a browser subagent uses it now

  // the checklist as its latest todo_write left it (tool-label.ts todoOf: old calls' {text, done} too)
  const items = (latestTodo(calls) ?? []).map((i) => ({ text: i.text, done: i.status === 'completed', now: i.status === 'in_progress', waiting: i.status === 'waiting', cancelled: i.status === 'cancelled', note: i.note }));
  const next = items.some((i) => i.now) ? items.findIndex((i) => i.now) : items.findIndex((i) => !i.done && !i.cancelled); // older lists mark none
  const plans = calls.map(planOf).filter((p): p is AskPlan => !!p); // the plans it showed for an OK, oldest first
  const shownPlan = planId ? plans.find((p) => p.id === planId) : undefined;
  const allCalls = calls.flatMap((c) => (c.sub?.steps.length ? [c, ...c.sub.steps] : [c]));
  // the files its own steps (and worker subagents) wrote: all the Files tab has to show when the folder has no snapshot
  const touched = [...new Set(allCalls.filter((c) => (c.name === 'ws_write' || c.name === 'ws_edit') && c.status === 'done').map((c) => String(argsOf(c).path ?? '').replace(/\\/g, '/')))];
  const commands = calls.flatMap((c) => [
    ...(c.name === 'run_command' ? [{ c, owner: '' }] : []),
    ...(c.sub?.steps.filter((s) => s.name === 'run_command').map((s) => ({ c: s, owner: helperName(c) })) ?? []),
  ]);
  const helpers = useHelpers(conversationId, data); // respects hiddenHelpers and folds closed ones
  const removeCommands = (body: { ids?: string[]; cleanup?: 'finished' | 'failed' | 'all'; force?: boolean }) =>
    guard(() => api(`/conversations/${conversationId}/commands/remove`, 'POST', body)).then((res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey });
      void bg.refetch();
    });
  const removeHelpersBatch = (body: { ids?: string[]; cleanup?: 'finished' | 'failed' | 'all'; force?: boolean }) =>
    guard(() => api(`/conversations/${conversationId}/helpers/remove`, 'POST', body)).then((res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey });
    });
  const stopHelperOne = (id: string) =>
    void guard(() => api(`/helpers/${id}/stop`, 'POST')).then(() => {
      void queryClient.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey });
    });
  const activeProvider = providers.find((p) => p.id === activeProviderId);
  const helperRow = (c: Helper) => {
    const steps = c.turns.reduce((n, t) => n + (t.sub?.steps.length ?? 0), 0);
    const used = helperUsage(c);
    const on = params.get('helper') === c.key;
    const isBusy = helperBusy(c);
    const isFailed = c.status === 'error';
    return (
      <li key={c.key} className={cn('group/h relative rounded-xl border bg-background transition-colors hover:bg-accent/40', on && 'border-primary/50 bg-accent/50')}>
        <button
          onClick={() => {
            setParams((p) => (p.set('helper', c.key), p));
            closeDrawer(); // on a narrow screen this panel covers the chat
          }}
          aria-current={on ? 'page' : undefined}
          className="flex w-full cursor-pointer items-start gap-2.5 px-3 py-2.5 text-left"
        >
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted">
            <HelperIcon call={c} className="size-4" />
          </span>
          <span className="min-w-0 flex-1 space-y-1">
            <span className="flex flex-wrap items-center gap-1.5 pr-12">
              <span className={cn('truncate font-medium', isFailed && 'text-destructive')}>{helperName(c)}</span>
              {c.sub?.mode === 'write' && (
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                  Write
                </Badge>
              )}
              {c.sub?.mode === 'browser' && (
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                  Browser
                </Badge>
              )}
              {isBusy ? (
                <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-[10px] text-primary">
                  <Spinner kind="helper" className="size-2.5" /> Running
                </Badge>
              ) : isFailed ? (
                <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
                  Failed
                </Badge>
              ) : (
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                  Done
                </Badge>
              )}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              {c.sub?.model && <span className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80">{c.sub.model}</span>}
              <span className="tabular-nums">
                {steps} step{steps === 1 ? '' : 's'}
                {c.turns.length > 1 ? ` · ${c.turns.length} jobs` : ''}
              </span>
            </span>
            {used && (
              <span
                className={cn('block truncate text-xs tabular-nums', used.dropped ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')}
                title={usageText(used)}
              >
                {usageText(used)}
              </span>
            )}
            {!c.closed && used && (used.cached > 0 || (used.providerKind ?? activeProvider?.kind) === 'anthropic') && (
              <CacheWarmthBadge providerKind={used.providerKind ?? activeProvider?.kind} lastAt={used.at} hasCached={used.cached > 0} className="mt-0.5" />
            )}
            {isFailed && c.result && <span className="block truncate text-xs text-destructive">{c.result}</span>}
          </span>
        </button>
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
          <span className="text-xs text-muted-foreground tabular-nums">
            {isBusy ? c.startedAt && <Elapsed start={c.startedAt} /> : c.ms !== undefined && fmtDuration(c.ms)}
          </span>
          {isBusy ? (
            <button
              type="button"
              className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                stopHelperOne(c.key);
              }}
              title="Stop subagent"
              aria-label={`Stop ${helperName(c)}`}
            >
              <Square className="size-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              className="cursor-pointer rounded p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-accent hover:text-destructive group-hover/h:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                void removeHelpersBatch({ ids: [c.key] });
              }}
              title="Remove subagent"
              aria-label={`Remove ${helperName(c)}`}
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      </li>
    );
  };
  // run_command with background answers "Started in the background as bg<N>"; ids stay monotonic across restarts
  const hasFolder = !!data.conversation.agent_dir || (data.conversation.agent_dirs?.length ?? 0) > 0;
  const hooksKey = ['hooks', conversationId];
  type HookStatusItem = { dir: string; file: string; hash: string; trusted: boolean; hasCommands: boolean; commands: string[]; declarativeCount: number; error?: string };
  const { data: hooksData } = useQuery({
    queryKey: hooksKey,
    queryFn: () => api<{ hooks: HookStatusItem[] }>(`/conversations/${conversationId}/hooks`),
    enabled: hasFolder,
  });
  const hooks = hooksData?.hooks ?? [];
  const untrustedHooks = hooks.filter((h) => h.hasCommands && !h.trusted && !h.error);
  const trustHook = (dir: string, hash: string, trusted: boolean) =>
    void guard(() => api(`/conversations/${conversationId}/hooks/trust`, 'POST', { dir, hash, trusted })).then((r) => {
      if (!r) return;
      void queryClient.invalidateQueries({ queryKey: hooksKey });
    });
  const bg = useBackground(conversationId, busy, hasFolder);
  const jobs = bg.data ?? [];
  const live = jobs.filter((j) => j.code === null).length;
  const jobOf = (c: ToolCall) => /background as (bg\d+)/.exec(c.result ?? '')?.[1];
  const title = (c: ToolCall | undefined, command: string) => String((c && argsOf(c).description) || '').trim() || command;
  const rawHiddenCmds = agentSettings(data.conversation.agent_json).hiddenCommands;
  const hiddenCmds = new Set(Array.isArray(rawHiddenCmds) ? rawHiddenCmds.map(String) : []);
  const cmds: CmdRow[] = [
    ...commands
      .filter(({ c }) => !jobs.some((j) => j.id === jobOf(c)))
      .map(({ c, owner }) => {
        const command = String(argsOf(c).command ?? '');
        const code = /^exit code: (\S+)/.exec(c.result ?? '')?.[1];
        const running = c.status === 'running' || c.status === 'pending';
        const out = noAnsi(c.result ?? '').replace(/^exit code: [^\n]*\n?/, '').replace(/^stdout:\n/, '').trim();
        const label = title(c, command);
        return { id: c.id, job: jobOf(c), title: owner ? `[${owner}] ${label}` : label, command, running, start: c.startedAt, ms: c.ms, code, out, failed: c.status === 'error' || c.status === 'denied' || (code !== undefined && code !== '0') };
      }),
    ...jobs.map((j) => {
      const hit = commands.find(({ c }) => jobOf(c) === j.id);
      const label = title(hit?.c, j.command);
      return {
        id: hit?.c.id ?? j.id,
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
  ]
    .filter((r) => r.running || (!hiddenCmds.has(r.id) && !(r.job && hiddenCmds.has(r.job))))
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  const costs = replies.map((r) => replyCost(r.stats, r.model, prices));
  const total = costs.some((c) => c !== undefined) ? costs.reduce<number>((s, c) => s + (c ?? 0), 0) : undefined;
  const totalPrompt = replies.reduce((s, r) => s + (r.stats?.billed?.prompt ?? 0), 0);
  const totalCached = replies.reduce((s, r) => s + (r.stats?.billed?.cached ?? 0), 0);
  const overallHit = cacheHitRate(totalPrompt, totalCached);
  const savedList = replies.map((r) => replyCacheSaved(r.stats, r.model, prices));
  const totalSaved = savedList.some((x) => x !== undefined && x > 0) ? savedList.reduce<number>((s, x) => s + (x ?? 0), 0) : undefined;
  const roleBreakdown = (() => {
    const agg: Record<'plan' | 'execute' | 'subagent', RoleCost> = {
      plan: { steps: 0, prompt: 0, cached: 0, out: 0, usd: 0, models: [] },
      execute: { steps: 0, prompt: 0, cached: 0, out: 0, usd: 0, models: [] },
      subagent: { steps: 0, prompt: 0, cached: 0, out: 0, usd: 0, models: [] },
    };
    let hasBreakdown = false;
    let hasLegacy = false;
    for (const r of replies) {
      const b: CostBreakdown | undefined = r.stats?.costBreakdown;
      if (!b) {
        if ((r.stats?.billed?.prompt ?? 0) > 0) hasLegacy = true;
        continue;
      }
      hasBreakdown = true;
      for (const k of ['plan', 'execute', 'subagent'] as const) {
        const part = b[k];
        if (!part) continue;
        agg[k].steps += part.steps;
        agg[k].prompt += part.prompt;
        agg[k].cached += part.cached;
        agg[k].out += part.out;
        agg[k].usd += part.usd;
        for (const m of part.models ?? []) if (!agg[k].models!.includes(m)) agg[k].models!.push(m);
      }
    }
    return { agg, hasBreakdown, hasLegacy };
  })();
  const latestCacheReply = replies.findLast((r) => r.stats?.lastCache);
  const latestCache = streaming?.spent?.at
    ? { prompt: streaming.spent.lastPrompt ?? 0, cached: streaming.spent.lastCached ?? 0, at: streaming.spent.at, dropped: streaming.spent.cacheDropped }
    : latestCacheReply?.stats?.lastCache;
  const cacheProviderId = (streaming ? activeProviderId : (latestCacheReply?.stats?.providerId ?? latestCacheReply?.stats?.billed?.provider)) || activeProviderId;
  const cacheProvider = providers.find((p) => p.id === cacheProviderId);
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

  // the browser has a tab strip of its own: the panel's menu and close button go at its end, and the page gets the row
  const header = (
      <PanelHeader
        label="Run"
        main={MAIN_TABS}
        compact={tab === 'browser'}
        tabs={data.conversation.agent_worktrees?.length || hasFolder ? TABS : TABS.filter(([id]) => id !== 'git' && id !== 'instructions')}
        tab={tab}
        onTab={(id) => setTab(id)}
        onClose={onClose}
        closeLabel="Hide run panel"
        inset={inset}
        badge={(id) =>
          id === 'commands' && live > 0 ? <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-green-500" title={`${live} running in the background`} />
          : id === 'helpers' && helpers.some(helperBusy) ? <span className="absolute top-1.5 right-1.5 size-1.5 animate-pulse rounded-full bg-primary" title="Subagents running" />
          : id === 'browser' && browsing && tab !== 'browser' ? <span className="absolute top-1.5 right-1.5 size-1.5 animate-pulse rounded-full bg-red-500" title="The agent is using the browser" />
          : null
        }
      />
  );

  return (
    <div className="flex h-full flex-col bg-sidebar/50">
      {tab !== 'browser' && header}
      {untrustedHooks.length > 0 && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-amber-700 dark:text-amber-300">
              Project hooks ({untrustedHooks[0].file}) include shell command{untrustedHooks.reduce((n, h) => n + h.commands.length, 0) > 1 ? 's' : ''} — untrusted
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={() => untrustedHooks.forEach((h) => trustHook(h.dir, h.hash, true))}
            >
              Trust &amp; enable
            </Button>
          </div>
          <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground" title={untrustedHooks.flatMap((h) => h.commands).join(' · ')}>
            {untrustedHooks.flatMap((h) => h.commands).join(' · ')}
          </p>
        </div>
      )}
      {tab === 'browser' && (
        <div className="flex min-h-0 flex-1">
        <BrowserView
          conversationId={conversationId}
          panel={header}
          inset={inset}
          steps={browserSteps}
          busy={busy}
          onClose={() => setTab(picked)}
          expanded={browserAt === 'full'}
          onExpand={narrow ? undefined : () => setParams((p) => (p.set('browser', browserAt === 'full' ? 'live' : 'full'), p), { replace: true })}
        />
        </div>
      )}
      {tab === 'terminal' && (
        <div className="flex min-h-0 flex-1">
          <TerminalTab conversationId={conversationId} />
        </div>
      )}
      <div className={cn('min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm', (tab === 'browser' || tab === 'terminal') && 'hidden')}>
        {tab === 'plan' && planId && (
          <PlanView key={planId} conversationId={conversationId} id={planId} title={shownPlan?.title ?? 'Plan'} onBack={() => setTab('plan', ['plan'])} />
        )}
        {tab === 'plan' && !planId &&
          (items.length ? (
            <>
              <p className="text-xs text-muted-foreground tabular-nums">
                {items.filter((i) => i.done).length} of {items.length} done
                {items.some((i) => i.cancelled) ? ` · ${items.filter((i) => i.cancelled).length} cancelled` : ''}
              </p>
              <ul className="space-y-2">
                {items.map((i, n) => {
                  const now = busy && (items.some((x) => x.now) ? i.now : n === next); // the item(s) it is working on
                  return (
                    <li key={n} className={cn('flex gap-2', (i.done || i.cancelled) && 'text-muted-foreground', now && 'font-medium')}>
                      {i.done ? (
                        <CircleCheck className="mt-0.5 size-4 shrink-0" />
                      ) : i.cancelled ? (
                        <CircleX className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Cancelled" />
                      ) : i.waiting ? (
                        <CirclePause className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Paused, waiting" />
                      ) : now ? (
                        <Spinner kind="tool" className="mt-0.5 size-4 shrink-0" />
                      ) : (
                        <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="min-w-0">
                        <span className={cn(i.cancelled && 'line-through')}>{i.text}</span>
                        {i.waiting && <span className="block text-xs text-muted-foreground">{i.note || 'Waiting'}</span>}
                        {i.cancelled && <span className="block text-xs text-muted-foreground">{i.note || 'Cancelled'}</span>}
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
            <>
              {cmds.some((r) => !r.running) && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {cmds.filter((r) => r.running).length} running · {cmds.filter((r) => !r.running).length} finished
                    {cmds.some((r) => r.failed) ? ` (${cmds.filter((r) => r.failed).length} failed)` : ''}
                  </span>
                  <div className="flex items-center gap-1">
                    {cmds.some((r) => r.failed) && (
                      <Button variant="ghost" size="sm" className="h-6 px-2 text-xs hover:text-destructive" onClick={() => void removeCommands({ cleanup: 'failed' })}>
                        Clear failed
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs hover:text-destructive" onClick={() => void removeCommands({ cleanup: 'finished' })}>
                      Clear finished
                    </Button>
                  </div>
                </div>
              )}
              {(['Running', 'Finished'] as const).map((group) => {
                const list = cmds.filter((r) => r.running === (group === 'Running'));
                return (
                  list.length > 0 && (
                    <details key={group} open className="group/g space-y-2">
                      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                        <ChevronRight className="size-4 transition-transform group-open/g:rotate-90" />
                        {group} <span className="tabular-nums">{list.length}</span>
                      </summary>
                      {list.map((r) => (
                        <details key={`${r.id}:${r.job ?? ''}`} open={r.running && !!r.job} className="group/c overflow-hidden rounded-xl border bg-card">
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
                            {!r.running && (
                              <button
                                type="button"
                                className="shrink-0 cursor-pointer rounded p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-accent hover:text-destructive group-hover/c:opacity-100"
                                title="Remove command from list"
                                aria-label={`Remove ${r.title}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  void removeCommands({ ids: [r.id, ...(r.job ? [r.job] : [])] });
                                }}
                              >
                                <Trash2 className="size-3.5" />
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
              })}
            </>
          ) : (
            <Empty icon={<SquareTerminal />}>No command run yet. Each one shows here, running or finished, with its output.</Empty>
          ))}

        {tab === 'helpers' &&
          (helpers.length ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {helpers.filter(helperBusy).length} running · {helpers.filter((h) => !helperBusy(h) && h.status === 'done').length} done
                  {helpers.some((h) => h.status === 'error') ? (
                    <span className="text-destructive"> · {helpers.filter((h) => h.status === 'error').length} failed</span>
                  ) : null}
                </span>
                {helpers.some((h) => !helperBusy(h)) && (
                  <div className="flex items-center gap-1">
                    {helpers.some((h) => h.status === 'error') && (
                      <Button variant="ghost" size="sm" className="h-6 px-2 text-xs hover:text-destructive" onClick={() => void removeHelpersBatch({ cleanup: 'failed' })}>
                        Clear failed
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs hover:text-destructive" onClick={() => void removeHelpersBatch({ cleanup: 'finished' })}>
                      Clear finished
                    </Button>
                  </div>
                )}
              </div>
              {helpers.some((c) => helperBusy(c)) && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">Running</p>
                  <ul className="space-y-1.5">{helpers.filter((c) => helperBusy(c)).map(helperRow)}</ul>
                </div>
              )}
              {helpers.some((c) => !helperBusy(c) && !c.closed) && (
                <div className="space-y-1.5">
                  {helpers.some(helperBusy) && <p className="text-xs font-medium text-muted-foreground">Finished</p>}
                  <ul className="space-y-1.5">{helpers.filter((c) => !helperBusy(c) && !c.closed).map(helperRow)}</ul>
                </div>
              )}
              {helpers.some((c) => !helperBusy(c) && c.closed) && (
                <details>
                  <summary className="cursor-pointer py-1 text-xs text-muted-foreground select-none">Closed by the agent ({helpers.filter((c) => !helperBusy(c) && c.closed).length})</summary>
                  <ul className="space-y-1.5 pt-1 opacity-75">{helpers.filter((c) => !helperBusy(c) && c.closed).map(helperRow)}</ul>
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
              <dt className="text-muted-foreground">Cache</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                <span>
                  {overallHit === undefined ? '–' : `${fmtPct(overallHit)} hit`}
                  {totalSaved !== undefined && totalSaved > 0 && <span className="text-emerald-600 dark:text-emerald-400"> · saved {fmtUsd(totalSaved)}</span>}
                </span>
                <CacheWarmthBadge providerKind={cacheProvider?.kind} lastAt={latestCache?.at} hasCached={totalCached > 0} />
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
            {latestCache?.dropped && (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  Prefix cache dropped on the latest step ({fmtPct(cacheHitRate(latestCache.prompt, latestCache.cached) ?? 0)} hit). Context pruning, prompt edits, or gateway key rotation can reset the cache.
                </span>
              </div>
            )}
            <div className="rounded-lg border bg-background/60">
              <button
                type="button"
                onClick={() => setShowBreakdown((v) => !v)}
                aria-expanded={showBreakdown}
                className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs font-medium text-foreground/85 hover:text-foreground"
              >
                <span className="flex items-center gap-1.5">
                  <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', showBreakdown && 'rotate-90')} />
                  Cost by role
                </span>
                <span className="text-[11px] font-normal text-muted-foreground">Planner · Execute · Subagents</span>
              </button>
              {showBreakdown && (
                <div className="border-t px-2.5 py-2">
                  {roleBreakdown.hasBreakdown ? (
                    <>
                      <table className="w-full text-xs tabular-nums">
                        <thead className="text-muted-foreground">
                          <tr>
                            <th className="pb-1 text-left font-normal">Role</th>
                            <th className="pb-1 text-right font-normal">In (cached)</th>
                            <th className="pb-1 text-right font-normal">Out</th>
                            <th className="pb-1 text-right font-normal">Cost</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(
                            [
                              ['Planner', roleBreakdown.agg.plan],
                              ['Execute', roleBreakdown.agg.execute],
                              ['Subagents', roleBreakdown.agg.subagent],
                            ] as const
                          ).map(([label, b]) => {
                            const hit = cacheHitRate(b.prompt, b.cached);
                            const modelsText = (b.models ?? []).map((m) => modelLabel(m)).join(', ');
                            return (
                              <tr key={label} className="border-t">
                                <td className="py-1 pr-2">
                                  <div>{label}</div>
                                  {modelsText && (
                                    <div className="max-w-32 truncate text-[10px] text-muted-foreground" title={b.models?.join(', ')}>
                                      {modelsText}
                                    </div>
                                  )}
                                </td>
                                <td
                                  className="py-1 text-right"
                                  title={b.steps > 0 ? `${fmt(b.cached)} cached of ${fmt(b.prompt)} input tokens across ${b.steps} request${b.steps === 1 ? '' : 's'}` : undefined}
                                >
                                  {b.steps > 0 ? (
                                    <>
                                      {fmt(b.prompt)}{' '}
                                      <span className="text-muted-foreground">({fmtPct(hit ?? 0)})</span>
                                    </>
                                  ) : (
                                    '–'
                                  )}
                                </td>
                                <td className="py-1 text-right">{b.steps > 0 ? fmt(b.out) : '–'}</td>
                                <td className="py-1 text-right">{b.steps > 0 ? (b.usd > 0 || total !== undefined ? fmtUsd(b.usd) : '–') : '–'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {roleBreakdown.hasLegacy && (
                        <p className="mt-1.5 text-[11px] text-muted-foreground">Earlier runs recorded before this update are excluded from the role split.</p>
                      )}
                    </>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">Role breakdown is recorded for new runs.</p>
                  )}
                </div>
              )}
            </div>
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
                  const b = r.stats?.billed;
                  const hit = b ? cacheHitRate(b.prompt, b.cached) : undefined;
                  const dropped = !!r.stats?.lastCache?.dropped;
                  return (
                    <tr key={r.id} className="border-t">
                      <td className="py-1">{n + 1}</td>
                      <td className="text-right">{r.calls.length}</td>
                      <td
                        className="text-right"
                        title={b ? `${fmt(b.cached)} cached of ${fmt(b.prompt)} input tokens${dropped ? ' · cache dropped on latest step' : ''}` : undefined}
                      >
                        {b ? (
                          <>
                            {fmt(b.prompt)}{' '}
                            <span className={cn(dropped ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')}>
                              ({fmtPct(hit ?? 0)})
                            </span>
                          </>
                        ) : (
                          '–'
                        )}
                      </td>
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

        {tab === 'instructions' && <InstructionsTab conversationId={conversationId} onOpen={(path) => setParams((p) => (p.set('file', path), p), { replace: true })} />}
        {tab === 'info' && (
          <>
            <InfoPanel conversationId={conversationId} notebook />
            {hooks.length > 0 && (
              <section className="space-y-2 border-t pt-3" aria-label="Project hooks">
                <h3 className="text-xs font-medium text-muted-foreground">Project hooks (.trev/hooks.json)</h3>
                <ul className="space-y-2">
                  {hooks.map((h) => (
                    <li key={h.dir} className="rounded-lg border bg-background p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] font-medium" title={h.dir}>{h.dir}</span>
                        {h.hasCommands && !h.error && (
                          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => trustHook(h.dir, h.hash, !h.trusted)}>
                            {h.trusted ? 'Disable commands' : 'Trust & enable'}
                          </Button>
                        )}
                      </div>
                      {h.error ? (
                        <p className="mt-1 text-destructive">{h.error}</p>
                      ) : (
                        <p className="mt-1 text-muted-foreground">
                          {h.declarativeCount} block rule{h.declarativeCount === 1 ? '' : 's'}
                          {h.hasCommands ? ` · ${h.commands.length} command hook${h.commands.length === 1 ? '' : 's'} (${h.trusted ? 'trusted' : 'disabled until trusted'})` : ''}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
