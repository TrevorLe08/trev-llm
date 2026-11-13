import { useState, type ReactNode } from 'react';
import { Bot, Circle, CircleCheck, ListChecks, SquareTerminal } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { folderKey, undoneText, type Undone } from '@/state/chat.ts';
import FilesTab from '@/components/agent/FilesTab.tsx';
import { useSearchParams } from 'react-router';
import { closeDrawer, guard, useStore } from '@/state/store.ts';
import { usePrices } from '@/state/models.ts';
import { fmtUsd, replyCost } from '@/lib/cost.ts';
import { cn, fmtDuration } from '@/lib/utils';
import { ask } from '@/components/layout/AskDialog.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import { HelperIcon, helperBusy, helperName } from '@/components/agent/HelperChat.tsx';
import type { ConvView, Message, ToolCall } from '@/types.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// Undoes what reply `messageId` and every later one did to the folder (`paths`: only those files), after asking.
export async function undoRun(conversationId: string, messageId: string, paths?: string[]) {
  const ok = await ask({
    title: paths ? `Undo the changes to ${paths.join(', ')}?` : 'Undo this run?',
    description: `${paths ? 'The file comes back as it was before this run' : 'Files this run (and any later one) changed or deleted come back as they were before it, and files it created are deleted'}. Files you changed yourself since are kept. Commands it ran (installs, files outside the folder) cannot be undone.`,
    confirm: 'Undo',
    destructive: true,
  });
  if (ok === null) return;
  const r = await guard(() => api<Undone>(`/conversations/${conversationId}/undo`, 'POST', { messageId, paths }));
  if (!r) return;
  toast.success(`Undone: ${undoneText(r)}`);
  void queryClient.invalidateQueries({ queryKey: folderKey(conversationId) });
}

const TABS = [
  ['plan', 'Plan'],
  ['files', 'Files'],
  ['commands', 'Commands'],
  ['helpers', 'Helpers'],
  ['cost', 'Cost'],
  ['info', 'Info'],
] as const;
type Tab = (typeof TABS)[number][0];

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
export default function RunPanel({ conversationId, data }: { conversationId: string; data: ConvView }) {
  const [tab, setTab] = useState<Tab>('plan');
  const [params, setParams] = useSearchParams(); // ?helper=<call id>: the helper whose page is open
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const prices = usePrices();
  const replies: (Pick<Message, 'id' | 'stats' | 'model'> & { calls: ToolCall[] })[] = data.messages
    .filter((m) => m.role === 'assistant')
    .map((m) => ({ id: m.id, stats: m.stats, model: m.model, calls: (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])).flatMap((r) => r.calls) }));
  if (streaming && !replies.some((r) => r.id === streaming.id)) replies.push({ id: streaming.id, stats: null, model: null, calls: streaming.rounds.flatMap((r) => r.calls) });
  const busy = !!streaming || !!data.active;
  const calls = replies.flatMap((r) => r.calls);

  const plan = calls.findLast((c) => c.name === 'todo_write');
  const items = ((plan && (argsOf(plan).todos ?? argsOf(plan).items)) ?? []) as { text?: string; done?: boolean }[]; // items: the name before
  const next = items.findIndex((i) => !i.done);
  // the files its own steps wrote: all the Files tab has to show when the folder has no snapshot
  const touched = [...new Set(calls.filter((c) => (c.name === 'ws_write' || c.name === 'ws_edit') && c.status === 'done').map((c) => String(argsOf(c).path ?? '').replace(/\\/g, '/')))];
  const commands = calls.filter((c) => c.name === 'run_command');
  const helpers = calls.filter((c) => c.name === 'sub_agent');
  const costs = replies.map((r) => replyCost(r.stats, r.model, prices));
  const total = costs.some((c) => c !== undefined) ? costs.reduce<number>((s, c) => s + (c ?? 0), 0) : undefined;
  const limits = (() => {
    try {
      return { approval: 'ask', maxSteps: 0, maxTokens: 0, ...JSON.parse(data.conversation.agent_json ?? '{}') };
    } catch {
      return { approval: 'ask', maxSteps: 0, maxTokens: 0 };
    }
  })();

  return (
    <div className="flex h-full flex-col bg-sidebar/50">
      <div className="m-3 mb-0 grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5" role="tablist" aria-label="Run">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn('cursor-pointer truncate rounded-md px-2 py-1 text-[0.8125rem] text-muted-foreground transition-colors hover:text-foreground', tab === id && 'bg-background font-medium text-foreground shadow-xs')}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        {tab === 'plan' &&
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
                      {i.done ? <CircleCheck className="mt-0.5 size-4 shrink-0" /> : now ? <Spinner kind="tool" className="mt-0.5 size-4 shrink-0" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                      {String(i.text ?? '')}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <Empty icon={<ListChecks />}>No plan yet: the agent writes one for tasks of several steps.</Empty>
          ))}

        {tab === 'files' && <FilesTab conversationId={conversationId} replies={replies.map((r) => r.id)} busy={busy} touched={touched} onUndo={(id, paths) => void undoRun(conversationId, id, paths)} />}

        {tab === 'commands' &&
          (commands.length ? (
            commands.map((c) => {
              const code = /^exit code: (-?\d+)/.exec(c.result ?? '')?.[1];
              return (
                <details key={c.id} className="rounded-lg border bg-background">
                  <summary className="flex cursor-pointer items-center gap-2 px-3 py-2">
                    <code className="min-w-0 flex-1 truncate text-xs">{String(argsOf(c).command ?? '')}</code>
                    <span className={cn('shrink-0 text-xs tabular-nums', code === '0' || !(c.status === 'done' || c.status === 'error') ? 'text-muted-foreground' : 'text-destructive')}>
                      {c.status === 'done' || c.status === 'error' ? `exit ${code ?? '?'}` : c.status}
                      {c.ms !== undefined && ` · ${(c.ms / 1000).toFixed(1)} s`}
                    </span>
                  </summary>
                  <pre className="max-h-80 overflow-auto border-t px-3 py-2 text-xs whitespace-pre-wrap">{c.result ?? ''}</pre>
                </details>
              );
            })
          ) : (
            <Empty icon={<SquareTerminal />}>No command run yet. Each one shows here with its exit code and output.</Empty>
          ))}

        {tab === 'helpers' &&
          (helpers.length ? (
            <ul className="space-y-1">
              {helpers.map((c) => {
                const steps = c.sub?.steps.length ?? 0;
                const on = params.get('helper') === c.id;
                return (
                  <li key={c.id}>
                    {/* opens the helper's own page in place of the chat, with its tab under the top bar (ChatPage) */}
                    <button
                      onClick={() => {
                        setParams((p) => (p.set('helper', c.id), p));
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
                          {[c.sub?.model, c.sub && `${steps} step${steps === 1 ? '' : 's'}`, c.status === 'error' && 'no report'].filter(Boolean).join(' · ')}
                        </span>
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
              })}
            </ul>
          ) : (
            <Empty icon={<Bot />}>No helper yet. When the agent gives a search to a helper (sub_agent), it shows here: click it to read its work.</Empty>
          ))}

        {tab === 'cost' && (
          <>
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
                {limits.approval === 'ask' ? 'Ask before each change' : limits.approval === 'edits' ? 'Ask only for commands' : 'Never ask'}
                {limits.planFirst ? ' · plan first' : ''}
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
            {busy && <p className="text-muted-foreground">The run being written shows its tokens when it ends.</p>}
          </>
        )}

        {tab === 'info' && <InfoPanel conversationId={conversationId} notebook />}
      </div>
    </div>
  );
}
