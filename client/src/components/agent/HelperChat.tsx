import { useEffect, useState } from 'react';
import { Bot, Lock, Square, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { conversationQuery, queryClient } from '@/api/queries.ts';
import { showError, useStore } from '@/state/store.ts';
import { useCurrentProvider, useModels } from '@/state/models.ts';
import { cacheHitRate, fmtPct } from '@/lib/cost.ts';
import { agentSettings } from '@/lib/approval.ts';
import { argsOf } from '@/lib/tool-label.ts';
import { cn, fmtDuration } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import Markdown from '@/components/chat/Markdown.tsx';
import StepsGroup from '@/components/chat/StepsGroup.tsx';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import CacheWarmthBadge from '@/components/chat/CacheWarmthBadge.tsx';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import type { ConvView, ToolCall } from '@/types.ts';
import { groupHelpers, helperBusy, helperName, helperUsage, usageText, type Helper } from '@/lib/helpers.ts';

// A helper is one sub_agent call of an agent run (server agent/sub.ts): the job the agent gave it, its own steps, its report.

export { groupHelpers, helperBusy, helperName, helperUsage, usageText, type Helper } from '@/lib/helpers.ts';

// Every helper of a run, the ones of the reply being written too.
export function useHelpers(conversationId: string, data?: ConvView) {
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const rounds = (data?.messages ?? []).filter((m) => m.role === 'assistant').flatMap((m) => (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])));
  if (streaming && !data?.messages.some((m) => m.id === streaming.id)) rounds.push(...streaming.rounds);
  const rawHidden = agentSettings(data?.conversation.agent_json).hiddenHelpers;
  const hidden = Array.isArray(rawHidden) ? rawHidden.map(String) : undefined;
  return groupHelpers(rounds.flatMap((r) => r.calls), hidden);
}


// A model's logo, as a reply's avatar shows the answering model's (no model known: a robot).
function Logo({ model, className }: { model?: string | null; className?: string }) {
  const icon = useModels().models.find((x) => x.id === model)?.icon;
  return model ? <ModelIcon model={model} icon={icon} className={className} /> : <Bot className={className} />;
}

export const HelperIcon = ({ call, className }: { call: ToolCall; className?: string }) => <Logo model={call.sub?.model} className={className} />;

// A helper's page: its work laid out as a chat between its parent, the agent's model (the job), and the helper (its steps
// and report). Nothing can be sent here: only the agent talks to a helper.
export default function HelperChat({ helper, parent, conversationId, onBack }: { helper: Helper; parent?: string | null; conversationId?: string; onBack: () => void }) {
  const busy = helperBusy(helper);
  const used = helperUsage(helper);
  const activeProvider = useCurrentProvider();
  const warmthKind = used?.providerKind ?? activeProvider?.kind;
  const [stopping, setStopping] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    setStopping(false);
  }, [busy, helper.key]);
  const stopOne = () => {
    if (stopping) return;
    setStopping(true);
    void api(`/helpers/${helper.key}/stop`, 'POST').catch((e: Error) => {
      setStopping(false);
      showError(e.message);
    });
  };
  const removeOne = () => {
    if (!conversationId || removing || busy) return;
    setRemoving(true);
    void api(`/conversations/${conversationId}/helpers/remove`, 'POST', { ids: [helper.key] })
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey });
        onBack();
      })
      .catch((e: Error) => {
        setRemoving(false);
        showError(e.message);
      });
  };
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
          {helper.turns.map((call) => (
            <Turn key={call.id} call={call} parent={parent} name={helperName(helper)} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
        {used && <span className={cn('tabular-nums', used.dropped && 'text-amber-600 dark:text-amber-400')}>{usageText(used)}</span>}
        {!helper.closed && used && <CacheWarmthBadge providerKind={warmthKind} lastAt={used.at} hasCached={used.cached > 0} />}
        <span className="flex items-center gap-1.5">
          <Lock className="size-3.5 shrink-0" /> Only the agent talks to a subagent: you cannot write here.
        </span>
        {busy && helper.sub?.id && (
          <Button variant="outline" size="sm" className="h-7 text-xs" disabled={stopping} onClick={stopOne} title="Stops only this subagent: it ends with what it has and the agent goes on">
            <Square className="size-3" /> {stopping ? 'Stopping…' : 'Stop this subagent'}
          </Button>
        )}
        {!busy && conversationId && (
          <Button variant="outline" size="sm" className="h-7 text-xs hover:text-destructive" disabled={removing} onClick={removeOne} title="Delete this subagent from the list">
            <Trash2 className="size-3" /> Delete
          </Button>
        )}
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onBack}>
          Back to the agent
        </Button>
      </div>
    </div>
  );
}

const LONG = 600; // characters of a job shown before "Show all"

// One job of the helper: the parent's message (folded when long), then the helper's steps and report.
function Turn({ call, parent, name }: { call: ToolCall; parent?: string | null; name: string }) {
  const busy = helperBusy(call);
  const steps = call.sub?.steps ?? [];
  const task = String(argsOf(call).task ?? '');
  const long = task.length > LONG || task.split('\n').length > 10;
  const [all, setAll] = useState(false);
  const avatar = 'flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted';
  return (
    <>
      <div className="flex flex-row-reverse gap-3">
        <div className={avatar}>
          <Logo model={parent} className="size-5" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-end gap-1.5">
          <div className="text-xs font-medium text-muted-foreground">
            Parent{parent && ` · ${parent}`}
            {call.sub?.continues && ' · follow-up'}
          </div>
          <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2 text-primary-foreground">
            <div className={cn('whitespace-pre-wrap', long && !all && 'max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]')}>{task}</div>
            {long && (
              <button type="button" className="mt-1 cursor-pointer text-xs font-medium underline underline-offset-2 opacity-90 hover:opacity-100" onClick={() => setAll(!all)} aria-expanded={all}>
                {all ? 'Show less' : `Show all (${task.length.toLocaleString('en')} characters)`}
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="flex gap-3">
        <div className={avatar}>
          <HelperIcon call={call} className="size-5" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span className="min-w-0 truncate">
              {name}
              {call.sub?.mode === 'write' && ' · Changes files'}
              {call.sub?.mode === 'browser' && ' · Browser testing'}
              {call.sub?.model && ` · ${call.sub.model}`}
            </span>
            {busy && call.startedAt && <Elapsed start={call.startedAt} />}
            {busy && call.sub?.usage && call.sub.usage.prompt > 0 && (() => {
              const liveHit = cacheHitRate(call.sub.usage.prompt, call.sub.usage.cached);
              return (
                <span
                  className={cn(
                    'tabular-nums',
                    call.sub.cacheDropped
                      ? 'text-amber-600 dark:text-amber-400'
                      : (liveHit ?? 0) >= 0.5
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-muted-foreground',
                  )}
                  title={
                    call.sub.cacheDropped
                      ? `Prefix cache dropped on latest step (${call.sub.usage.cached.toLocaleString('en')} / ${call.sub.usage.prompt.toLocaleString('en')} cached overall)`
                      : `${call.sub.usage.cached.toLocaleString('en')} cached of ${call.sub.usage.prompt.toLocaleString('en')} input tokens so far`
                  }
                >
                  · {fmtPct(liveHit ?? 0)} cached{call.sub.cacheDropped ? ' (dropped)' : ''}
                </span>
              );
            })()}
          </div>
          {/* a run from before a helper's steps were kept has only the job and the report */}
          {steps.length > 0 && <StepsGroup rounds={[{ content: '', calls: steps }]} live={busy} perRound={false} />}
          {busy && !steps.length && <span className="animate-pulse text-sm text-muted-foreground">Starting…</span>}
          {/* "[subagent id] " is for the agent (its follow-ups), not for reading */}
          {!busy && call.result && (call.status === 'done' ? <Markdown text={call.result.replace(/^\[subagent \w+\] /, '')} /> : <p className="text-sm text-destructive">{call.result}</p>)}
          {!busy && (
            <div className="text-xs text-muted-foreground tabular-nums">
              {steps.length} step{steps.length === 1 ? '' : 's'}
              {call.ms !== undefined && ` · ${fmtDuration(call.ms)}`}
              {call.sub?.usage && (
                <span className={cn(call.sub.cacheDropped && 'text-amber-600 dark:text-amber-400')}>
                  {` · ${usageText({ ...call.sub.usage, dropped: call.sub.cacheDropped })}`}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
