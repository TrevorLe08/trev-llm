import { useState } from 'react';
import { Check, ChevronRight, Loader2, X } from 'lucide-react';
import { decideTool } from '@/state/chat.ts';
import { useCurrentProvider } from '@/state/models.ts';
import type { ToolCall } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { useNow } from '@/lib/use-now';
import { cn, fmtDuration } from '@/lib/utils';
import { toolAction } from '@/lib/tool-label.ts';

const pretty = (args: string) => {
  try {
    return JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    return args;
  }
};

// Lines a change adds and removes, in green and red ("+14 −2"); nothing when both are 0.
export const LineCounts = ({ add = 0, del = 0 }: { add?: number; del?: number }) =>
  add + del > 0 && (
    <span className="shrink-0 tabular-nums">
      {add > 0 && <span className="text-green-600 dark:text-green-500">+{add}</span>}
      {add > 0 && del > 0 && ' '}
      {del > 0 && <span className="text-red-600 dark:text-red-400">−{del}</span>}
    </span>
  );

// One tool call as a line of the reply's steps ("Edited notes.md +14 −14"), without a box: click it for the arguments
// and the result. A call waiting for approval shows them and the Allow buttons.
export default function ToolCallCard({ call, messageId, live }: { call: ToolCall; messageId: string; live: boolean }) {
  const act = toolAction(call);
  const waiting = live && call.status === 'pending';
  const [open, setOpen] = useState(false);
  const provider = useCurrentProvider(); // a pending call belongs to the reply streaming now, on the current provider
  const [sent, setSent] = useState(false);
  const running = call.status === 'running';
  const now = useNow(live && running && !!call.startedAt);
  const answer = (d: 'allow' | 'always' | 'deny') => {
    setSent(true);
    void decideTool(messageId, call.id, d);
  };
  const shown = open || waiting;
  const failed = call.status === 'error' || call.status === 'denied';

  return (
    <div className="w-full text-sm">
      <button
        className={cn('group/call flex max-w-full cursor-pointer items-center gap-1.5 py-0.5 text-left text-muted-foreground transition-colors hover:text-foreground', failed && 'text-destructive/80 hover:text-destructive')}
        onClick={() => setOpen(!open)}
        aria-expanded={shown}
        title={call.name}
      >
        <span className="shrink-0">{act.verb}</span>
        {act.file && act.target && <FileIcon name={act.target} className="size-4" />}
        {act.target && <span className={cn('min-w-0 truncate', !failed && 'text-foreground/80')}>{act.target}</span>}
        {!failed && <LineCounts add={act.add} del={act.del} />}
        {running && (
          <span className="flex shrink-0 items-center gap-1 tabular-nums">
            <Loader2 className="size-3.5 animate-spin" />
            {call.startedAt && fmtDuration(now - call.startedAt)}
          </span>
        )}
        {call.status === 'pending' && <span className="shrink-0 text-amber-600 dark:text-amber-400">· awaiting approval</span>}
        {failed && <span className="shrink-0">· {call.status === 'denied' ? 'denied' : 'failed'}</span>}
        <ChevronRight className={cn('size-3.5 shrink-0 transition-[transform,opacity] pointer-fine:opacity-0 pointer-fine:group-hover/call:opacity-100', shown && 'rotate-90 pointer-fine:opacity-100')} />
      </button>
      {shown && (
        <div className="mt-1 mb-2 space-y-2">
          <div>
            <div className="mb-1 text-xs text-muted-foreground">
              Arguments · {call.name}
              {call.ms !== undefined && ` · ${fmtDuration(call.ms)}`}
            </div>
            <pre className="max-h-48 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap">{pretty(call.args)}</pre>
          </div>
          {call.result !== undefined && (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">Result</div>
              <pre className={cn('max-h-64 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap', call.status === 'error' && 'text-destructive')}>{call.result}</pre>
            </div>
          )}
        </div>
      )}
      {waiting && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-amber-500/10 px-3 py-2">
          <span className="mr-auto text-xs text-muted-foreground">
            The AI wants to run this tool. Allow?
            {provider?.location === 'cloud' && <span className="text-amber-700 dark:text-amber-400"> The result will be sent to {provider.name} (cloud).</span>}
          </span>
          <Button size="sm" variant="outline" disabled={sent} onClick={() => answer('deny')}>
            <X /> Deny
          </Button>
          <Button size="sm" variant="outline" disabled={sent} onClick={() => answer('always')} title="Don't ask again for this tool">
            Always allow
          </Button>
          <Button size="sm" disabled={sent} onClick={() => answer('allow')} autoFocus>
            <Check /> Allow
          </Button>
        </div>
      )}
    </div>
  );
}
