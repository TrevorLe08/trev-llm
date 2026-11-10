import { useState } from 'react';
import { CheckSquare, Square, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { guard, useStore } from '@/state/store.ts';
import { usePrices } from '@/state/models.ts';
import { fmtUsd, replyCost } from '@/lib/cost.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ask } from '@/components/layout/AskDialog.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import type { ConvView, Message, ToolCall } from '@/types.ts';

// Undoes what reply `messageId` and every later one did to the folder (`paths`: only those files), after asking.
export async function undoRun(conversationId: string, messageId: string, paths?: string[]) {
  const ok = await ask({
    title: paths ? `Undo the changes to ${paths.join(', ')}?` : 'Undo this run?',
    description: `${paths ? 'The file comes back as it was before this run' : 'Files this run (and any later one) changed or deleted come back as they were before it, and files it created are deleted'}. Files you changed yourself since are kept. Commands it ran (installs, files outside the folder) cannot be undone.`,
    confirm: 'Undo',
    destructive: true,
  });
  if (ok === null) return;
  const r = await guard(() => api<{ restored: string[]; removed: string[]; kept: string[] }>(`/conversations/${conversationId}/undo`, 'POST', { messageId, paths }));
  const kept = r?.kept.length ? `. Kept as you changed them: ${r.kept.join(', ')}` : '';
  if (r) toast.success((r.restored.length + r.removed.length ? `Undone: ${r.restored.length} file(s) put back, ${r.removed.length} new file(s) deleted` : 'Nothing to undo') + kept);
}

const TABS = [
  ['plan', 'Plan'],
  ['files', 'Files'],
  ['commands', 'Commands'],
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

// An agent run's side panel: its plan, the files it changed (each run and file can be undone), the commands it ran
// with their output, and what it cost. Built from the replies' steps, and from the reply being written while it runs.
export default function RunPanel({ conversationId, data }: { conversationId: string; data: ConvView }) {
  const [tab, setTab] = useState<Tab>('plan');
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const prices = usePrices();
  const replies: (Pick<Message, 'id' | 'stats' | 'model'> & { calls: ToolCall[] })[] = data.messages
    .filter((m) => m.role === 'assistant')
    .map((m) => ({ id: m.id, stats: m.stats, model: m.model, calls: (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])).flatMap((r) => r.calls) }));
  if (streaming && !replies.some((r) => r.id === streaming.id)) replies.push({ id: streaming.id, stats: null, model: null, calls: streaming.rounds.flatMap((r) => r.calls) });
  const busy = !!streaming || !!data.active;
  const calls = replies.flatMap((r) => r.calls);

  const plan = calls.findLast((c) => c.name === 'todo_write');
  const items = ((plan && argsOf(plan).items) ?? []) as { text?: string; done?: boolean }[];
  const changed = replies.map((r) => ({ id: r.id, files: [...new Set(r.calls.filter((c) => (c.name === 'ws_write' || c.name === 'ws_edit') && c.status === 'done').map((c) => String(argsOf(c).path ?? '').replace(/\\/g, '/')))] }));
  const commands = calls.filter((c) => c.name === 'run_command');
  const limits = (() => {
    try {
      return { approval: 'ask', maxSteps: 50, maxTokens: 300_000, ...JSON.parse(data.conversation.agent_json ?? '{}') };
    } catch {
      return { approval: 'ask', maxSteps: 50, maxTokens: 300_000 };
    }
  })();

  return (
    <div className="flex h-full flex-col bg-sidebar/50">
      <div className="flex flex-wrap gap-1 border-b px-3 py-2" role="tablist" aria-label="Run">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn('cursor-pointer rounded-md px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground', tab === id && 'bg-muted font-medium text-foreground')}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        {tab === 'plan' &&
          (items.length ? (
            <ul className="space-y-1.5">
              {items.map((i, n) => (
                <li key={n} className={cn('flex gap-2', i.done && 'text-muted-foreground line-through')}>
                  {i.done ? <CheckSquare className="mt-0.5 size-4 shrink-0" /> : <Square className="mt-0.5 size-4 shrink-0" />}
                  {String(i.text ?? '')}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No plan yet: the agent writes one (todo_write) for tasks of several steps.</p>
          ))}

        {tab === 'files' &&
          (changed.some((r) => r.files.length) ? (
            changed.map(
              (r, n) =>
                r.files.length > 0 && (
                  <section key={r.id} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="flex-1 text-xs font-medium text-muted-foreground">Run {n + 1}</h3>
                      <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void undoRun(conversationId, r.id)} title="Put back every file this run and the later ones changed">
                        <Undo2 /> Undo run{n < changed.length - 1 ? ' and later' : ''}
                      </Button>
                    </div>
                    <ul>
                      {r.files.map((f) => (
                        <li key={f} className="group flex items-center gap-1 rounded-md px-1 hover:bg-accent/50">
                          <span className="min-w-0 flex-1 truncate font-mono text-xs" title={f}>
                            {f}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                            disabled={busy}
                            onClick={() => void undoRun(conversationId, r.id, [f])}
                            aria-label={`Undo the changes to ${f}`}
                            title="Undo this file"
                          >
                            <Undo2 />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ),
            )
          ) : (
            <p className="text-muted-foreground">No file changed yet.</p>
          ))}

        {tab === 'commands' &&
          (commands.length ? (
            commands.map((c) => {
              const code = /^exit code: (-?\d+)/.exec(c.result ?? '')?.[1];
              return (
                <details key={c.id} className="rounded-lg border bg-background">
                  <summary className="flex cursor-pointer items-center gap-2 px-3 py-2">
                    <code className="min-w-0 flex-1 truncate text-xs">{String(argsOf(c).command ?? '')}</code>
                    <span className={cn('shrink-0 text-xs', code === '0' ? 'text-muted-foreground' : 'text-destructive')}>
                      {c.status === 'done' || c.status === 'error' ? `exit ${code ?? '?'}` : c.status}
                      {c.ms !== undefined && ` · ${(c.ms / 1000).toFixed(1)} s`}
                    </span>
                  </summary>
                  <pre className="max-h-80 overflow-auto border-t px-3 py-2 text-xs whitespace-pre-wrap">{c.result ?? ''}</pre>
                </details>
              );
            })
          ) : (
            <p className="text-muted-foreground">No command run yet.</p>
          ))}

        {tab === 'cost' && (
          <>
            <p className="text-muted-foreground">
              Limits: {limits.maxSteps} steps, {fmt(limits.maxTokens)} tokens (not counting cache){limits.maxUsd ? `, $${limits.maxUsd}` : ''}. {limits.planFirst ? 'Shows its plan first. ' : ''}Approval:{' '}
              {limits.approval === 'ask' ? 'ask every change and command' : limits.approval === 'edits' ? 'files without asking, commands ask' : 'nothing asks'}.
            </p>
            <table className="w-full text-xs">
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
                  const cost = replyCost(r.stats, r.model, prices);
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
