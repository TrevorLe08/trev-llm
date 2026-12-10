import { Bot, Lock } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { useModels } from '@/state/models.ts';
import { argsOf } from '@/lib/tool-label.ts';
import { fmtDuration } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import Markdown from '@/components/chat/Markdown.tsx';
import StepsGroup from '@/components/chat/StepsGroup.tsx';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import type { ConvView, ToolCall } from '@/types.ts';

// A helper is one sub_agent call of an agent run (server agent/sub.ts): the job the agent gave it, its own steps, its report.

// Its name: the role the agent gave it, else the start of its job.
export const helperName = (c: ToolCall) => {
  const a = argsOf(c);
  return String(a.role ?? '').trim() || String(a.task ?? '').trim().split(/\s+/).slice(0, 6).join(' ') || 'Subagent';
};

// Every helper of a run, the ones of the reply being written too.
export function useHelpers(conversationId: string, data?: ConvView) {
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const rounds = (data?.messages ?? []).filter((m) => m.role === 'assistant').flatMap((m) => (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])));
  if (streaming && !data?.messages.some((m) => m.id === streaming.id)) rounds.push(...streaming.rounds);
  return rounds.flatMap((r) => r.calls).filter((c) => c.name === 'sub_agent');
}

export const helperBusy = (c: ToolCall) => c.status === 'running' || c.status === 'pending';

// A model's logo, as a reply's avatar shows the answering model's (no model known: a robot).
function Logo({ model, className }: { model?: string | null; className?: string }) {
  const icon = useModels().models.find((x) => x.id === model)?.icon;
  return model ? <ModelIcon model={model} icon={icon} className={className} /> : <Bot className={className} />;
}

export const HelperIcon = ({ call, className }: { call: ToolCall; className?: string }) => <Logo model={call.sub?.model} className={className} />;

// A helper's page: its work laid out as a chat between its parent, the agent's model (the job), and the helper (its steps
// and report). Nothing can be sent here: only the agent talks to a helper.
export default function HelperChat({ call, parent, onBack }: { call: ToolCall; parent?: string | null; onBack: () => void }) {
  const busy = helperBusy(call);
  const steps = call.sub?.steps ?? [];
  const avatar = 'flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted';
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
          <div className="flex flex-row-reverse gap-3">
            <div className={avatar}>
              <Logo model={parent} className="size-5" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-end gap-1.5">
              <div className="text-xs font-medium text-muted-foreground">Parent{parent && ` · ${parent}`}</div>
              <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2 whitespace-pre-wrap text-primary-foreground">{String(argsOf(call).task ?? '')}</div>
            </div>
          </div>
          <div className="flex gap-3">
            <div className={avatar}>
              <HelperIcon call={call} className="size-5" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="min-w-0 truncate">
                  {helperName(call)}
                  {call.sub?.mode === 'write' && ' · Changes files'}
                  {call.sub?.model && ` · ${call.sub.model}`}
                </span>
                {busy && call.startedAt && <Elapsed start={call.startedAt} />}
              </div>
              {/* a run from before a helper's steps were kept has only the job and the report */}
              {steps.length > 0 && <StepsGroup rounds={[{ content: '', calls: steps }]} live={busy} perRound={false} />}
              {busy && !steps.length && <span className="animate-pulse text-sm text-muted-foreground">Starting…</span>}
              {!busy && call.result && (call.status === 'done' ? <Markdown text={call.result} /> : <p className="text-sm text-destructive">{call.result}</p>)}
              {!busy && (
                <div className="text-xs text-muted-foreground tabular-nums">
                  {steps.length} step{steps.length === 1 ? '' : 's'}
                  {call.ms !== undefined && ` · ${fmtDuration(call.ms)}`}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Lock className="size-3.5 shrink-0" /> Only the agent talks to a subagent: you cannot write here.
        </span>
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onBack}>
          Back to the agent
        </Button>
      </div>
    </div>
  );
}
