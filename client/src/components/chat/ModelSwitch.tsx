import { conversationQuery, queryClient } from '@/api/queries.ts';
import { useStore } from '@/state/store.ts';
import { AUTO, useModels } from '@/state/models.ts';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import { EFFORT_LABEL } from '@/components/chat/EffortPicker.tsx';
import { capEffort, effortOf, type Effort, type Message } from '@/types.ts';
import { cn } from '@/lib/utils';
import { modelLabel } from '@/lib/model-name.ts';

// The effort a reply was made at: saved with it when it ends (stats.effort) or, while it streams, the level picked
// for this kind of chat, as the model takes it (the server's rule: Ultracode as it is, else capped to the model).
// None for a model without reasoning control. `agent`: an agent run, whose level goes up to Ultracode.
export function useReplyEffort(m: Message, agent: boolean): Effort | undefined {
  // Auto effort (a chat with Auto, none picked): the level the server sends with the model it picked ('model' event)
  const sent = useStore((s) => (s.streaming?.id === m.id ? s.streaming.effort : undefined));
  const picked = useStore((s) => {
    if (s.streaming?.id !== m.id) return null;
    // a generation's agent has a level of its own (state/chat.ts sends that one)
    const level = agent ? s.agentEffort : queryClient.getQueryData(conversationQuery(m.conversation_id).queryKey)?.conversation.board_id ? s.boardEffort : s.effort;
    return agent || s.model !== AUTO || level ? effortOf(level, agent) : null;
  });
  const model = useStore((s) => (s.streaming?.id === m.id ? s.streaming.model : null)) ?? m.model;
  const ok = useModels().models.find((x) => x.id === model)?.reasoning;
  if (m.stats) return m.stats.effort;
  if (sent) return sent;
  if (!picked || !ok?.length) return undefined;
  return picked === 'ultra' ? picked : capEffort(ok, picked);
}

// A reply's effort by its model's name, in the effort picker's colour; Ultracode, the agent's top level, in a drifting
// gradient (index.css .ultracode-text).
export const EffortTag = ({ effort }: { effort: Effort }) => (
  <span className="shrink-0">
    · <span className={cn('font-medium', effort === 'ultra' ? 'ultracode-text' : 'text-primary')}>{EFFORT_LABEL[effort]}</span>
  </span>
);

// "Switched to <icon> <model> · <effort>" across the chat where the model changes from the reply before (not when
// only the effort does): ChatView draws it above the message that asked the new model.
export function ModelSwitch({ m, agent }: { m: Message; agent: boolean }) {
  const effort = useReplyEffort(m, agent);
  const icon = useModels().models.find((x) => x.id === m.model)?.icon;
  const auto = !!m.auto || m.model === AUTO;
  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground" role="note">
      <span className="h-px flex-1 bg-border" />
      <span className="flex min-w-0 items-center gap-1.5">
        Switched to
        {auto ? <span className="font-medium text-foreground">Auto</span> : (
          <>
            <ModelIcon model={m.model ?? ''} icon={icon} className="size-4 shrink-0" />
            <span className="truncate font-medium text-foreground" title={m.model ?? undefined}>{modelLabel(m.model ?? '')}</span>
          </>
        )}
        {effort && <EffortTag effort={effort} />}
      </span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

// Where a reply's model differs from the one before it on this path: the index to draw ModelSwitch above (the user's
// message that asked it, else the reply itself), with the reply. Auto counts as one model.
export function modelSwitches(messages: Message[]) {
  const out = new Map<number, Message>();
  let before: string | undefined;
  messages.forEach((m, i) => {
    if (m.role !== 'assistant' || !m.model) return;
    const now = m.auto || m.model === AUTO ? AUTO : m.model;
    if (before !== undefined && now !== before) out.set(messages[i - 1]?.role === 'user' ? i - 1 : i, m);
    before = now;
  });
  return out;
}
