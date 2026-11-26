import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ArrowLeft, CircleCheck, CornerDownLeft, FileText } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { setPanelWide, showError, toggleParams, useStore } from '@/state/store.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import Markdown from '@/components/chat/Markdown.tsx';
import { Button } from '@/components/ui/button';
import type { AskPlan } from '@/lib/ask.ts';

// A plan an agent asked to approve (ask_user's "plan"): a card in the chat, read in the run panel (?plan=<call id>) from
// its saved Markdown file (server agent/plans.ts), which Clean up may have deleted.
const planQuery = (conversationId: string, id: string) => ({
  queryKey: ['plan', conversationId, id],
  queryFn: () => api<{ text: string }>(`/conversations/${conversationId}/plans/${id}`).then((r) => r.text),
  retry: false,
});
const gone = (err: unknown) => (err as { status?: number } | null)?.status === 404;
const GONE = 'Clean up (Settings → Storage) deleted the saved plan files. The chat is still here, but this plan can no longer be opened.';

export function useOpenPlan(conversationId: string) {
  const [, setParams] = useSearchParams();
  return async (id: string) => {
    try {
      await queryClient.fetchQuery(planQuery(conversationId, id)); // fresh each click: the file may be gone since
    } catch (err) {
      if (gone(err)) void ask({ title: 'This plan file was deleted', description: GONE, confirm: 'OK' });
      else showError((err as Error).message);
      return;
    }
    const s = useStore.getState();
    if (!(s.narrow ? s.drawer === 'info' : s.showParams)) toggleParams(); // the panel was hidden with ?plan still set
    setParams((p) => (p.set('plan', id), p), { replace: true });
  };
}

// The card under the reply. proceed: the reply is waiting for the OK.
export function PlanCard({ conversationId, plan, proceed }: { conversationId: string; plan: AskPlan; proceed?: () => void }) {
  const open = useOpenPlan(conversationId);
  return (
    <section aria-label="The plan" className="w-full max-w-2xl cursor-pointer rounded-2xl border bg-card px-4 py-3 transition-colors hover:bg-accent/40" onClick={() => void open(plan.id)}>
      <button type="button" className="flex cursor-pointer items-center gap-2 text-left text-sm font-medium" onClick={(e) => (e.stopPropagation(), void open(plan.id))}>
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        {plan.title}
      </button>
      {plan.about && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{plan.about}</p>}
      {proceed && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button size="sm" className="rounded-full" onClick={(e) => (e.stopPropagation(), proceed())}>
            Proceed <CornerDownLeft />
          </Button>
          <span className="text-xs text-muted-foreground">or write in the chat box what to change</span>
        </div>
      )}
    </section>
  );
}

// The user's OK (Proceed), in place of their answer: "Approved · Plan"
export function PlanChip({ conversationId, plan }: { conversationId: string; plan: AskPlan }) {
  const open = useOpenPlan(conversationId);
  return (
    <div className="flex max-w-full items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm whitespace-nowrap text-muted-foreground">
      <CircleCheck className="size-4 shrink-0" />
      Approved
      <button type="button" className="flex min-w-0 cursor-pointer items-center gap-1.5 text-primary hover:underline" onClick={() => void open(plan.id)} title={plan.title}>
        <FileText className="size-4 shrink-0" />
        <span className="truncate">{plan.title}</span>
      </button>
    </div>
  );
}

// The run panel's Plan tab while ?plan is set: the plan, read in a wide panel
export function PlanView({ conversationId, id, title, onBack }: { conversationId: string; id: string; title: string; onBack: () => void }) {
  const q = useQuery(planQuery(conversationId, id));
  useEffect(() => {
    setPanelWide(true);
    return () => void setPanelWide(false);
  }, [id]);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={onBack} aria-label="Back to the plan list" title="Back">
          <ArrowLeft />
        </Button>
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      </div>
      {q.data !== undefined ? (
        <Markdown text={q.data} />
      ) : q.error ? (
        <p className="py-8 text-center text-muted-foreground">{gone(q.error) ? GONE : (q.error as Error).message}</p>
      ) : null}
    </div>
  );
}
