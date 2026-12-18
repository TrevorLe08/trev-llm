import { useQuery } from '@tanstack/react-query';
import { BellRing, CirclePause } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { api } from '@/api/client.ts';
import { conversationQuery, queryClient } from '@/api/queries.ts';
import { useBackground } from '@/components/agent/BrowserView.tsx';
import { guard, toggleParams, useStore } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import type { ConvView } from '@/types.ts';

// The start of the message a run parked on a background command goes on with (server agent/waits.ts WAIT_LEAD)
export const WAIT_LEAD = '[Background update]';

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Under a reply that ended with command_wait: while the run is parked, what it waits for and Cancel wait. The run goes
// on by itself; the chat page asks the server every few seconds meanwhile (ChatPage.tsx) to follow it.
export function WaitLine({ conversationId, replyId }: { conversationId: string; replyId: string }) {
  const [, setParams] = useSearchParams();
  const w = useQuery(conversationQuery(conversationId)).data?.waiting;
  const active = !!w && w.reply === replyId;
  const bgJobs = useBackground(conversationId, true, active).data ?? [];
  if (!active) return null;
  const runningBg = bgJobs.filter((j) => j.code === null);
  const runningCount = Math.max(1, runningBg.length);
  const cancel = async () => {
    const v = await guard(() => api<ConvView>(`/conversations/${conversationId}/wait`, 'DELETE'));
    if (v) queryClient.setQueryData(conversationQuery(conversationId).queryKey, v);
  };
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground">
      <CirclePause className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <span className="min-w-0 flex-1">
        Waiting for <span className="font-mono text-foreground">{w.job}</span> ({w.command}){w.until && <> to print “{w.until}” or end</>}: it goes on by itself, by {clock(w.deadline)} at the latest. Writing a message cancels the wait.
      </span>
      <button
        type="button"
        onClick={() => {
          if (!useStore.getState().showParams) toggleParams();
          setParams((p) => (p.set('tab', 'commands'), p));
        }}
        title={runningBg.map((j) => `${j.id}: ${j.command}`).join('\n') || w.command}
        className="cursor-pointer rounded-md border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        {runningCount} {runningCount === 1 ? 'task' : 'tasks'} running
      </button>
      <Button variant="outline" size="sm" className="h-7" onClick={() => void cancel()}>
        Cancel wait
      </Button>
    </div>
  );
}

// The message a parked run went on with: a note from the app, not something the user wrote
export function WaitNote({ text }: { text: string }) {
  const [head, ...rest] = text.slice(WAIT_LEAD.length).trim().split('\n');
  return (
    <div className="w-full max-w-[85%] rounded-xl border bg-card px-3 py-2 text-xs text-muted-foreground">
      <div className="flex items-center gap-1.5 font-medium text-foreground">
        <BellRing className="size-3.5 shrink-0 text-primary" /> {head}
      </div>
      {rest.length > 0 && <pre className="mt-1 max-h-40 overflow-auto font-mono whitespace-pre-wrap">{rest.join('\n').trim()}</pre>}
    </div>
  );
}
