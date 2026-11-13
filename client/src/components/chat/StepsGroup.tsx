import { useState } from 'react';
import { ChevronRight, MessageSquareText } from 'lucide-react';
import type { Round } from '@/types.ts';
import { cn, fmtDuration } from '@/lib/utils';
import Markdown from '@/components/chat/Markdown.tsx';
import Thinking from '@/components/chat/Thinking.tsx';
import ToolCallCard, { LineCounts, ShotThumb } from '@/components/chat/ToolCallCard.tsx';
import { stepText, stepsSummary } from '@/lib/tool-label.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// Everything a tool-using reply did before its answer (thinking, tool calls, text in between), behind one summary line.
// Open while the reply is being written, collapsed once done; a tool waiting for approval always shows.
export default function StepsGroup({ rounds, live, perRound }: { rounds: Round[]; live: boolean; perRound: boolean }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const calls = rounds.flatMap((r) => r.calls);
  const waiting = live && calls.some((c) => c.status === 'pending');
  const open = waiting || (userOpen ?? live);
  const ms = rounds.reduce((n, r) => n + (r.thinkMs ?? 0) + r.calls.reduce((m, c) => m + (c.ms ?? 0), 0), 0);
  const summary = stepsSummary(calls);
  const shot = calls.findLast((c) => c.shot)?.shot; // on the line while the steps are folded

  return (
    <div className="w-full text-sm">
      <div className="flex items-center gap-2">
        <button className="flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 py-1 text-left text-muted-foreground transition-colors hover:text-foreground" onClick={() => setUserOpen(!open)} aria-expanded={open}>
          {live && <Spinner kind="tool" className="size-4 shrink-0" />}
          <span className="min-w-0 truncate">{summary.text}</span>
          <LineCounts add={summary.add} del={summary.del} />
          {!live && ms > 0 && <span className="shrink-0 text-xs tabular-nums">· {fmtDuration(ms)}</span>}
          <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
        </button>
        {!open && shot && <ShotThumb id={shot} alt="The last screenshot of these steps" />}
      </div>
      {open && (
        // the steps as one card, blurred over a background picture like the other cards (index.css)
        <div className="mt-1 flex flex-col gap-1 rounded-xl border bg-card px-4 py-3">
          {rounds.map((r, i) => (
            <div key={i} className="flex flex-col gap-2">
              {r.said?.map((t, n) => (
                <div key={n} className="self-end rounded-xl bg-primary/10 px-3 py-1.5 text-sm" title="You said this while the agent worked; it read it before this step">
                  <span className="text-xs text-muted-foreground">You, while it worked: </span>
                  {t}
                </div>
              ))}
              {perRound && r.reasoning && <Thinking text={r.reasoning} ms={r.thinkMs} start={r.thinkStart} active={live && i === rounds.length - 1 && r.thinkMs === undefined} boxed={false} />}
              {stepText(r.content) && (
                // said between tool calls: a step like the thinking's, not an answer card
                <div className="flex gap-3">
                  <MessageSquareText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1 leading-relaxed text-muted-foreground [&_p]:my-0">
                    <Markdown text={stepText(r.content)} />
                  </div>
                </div>
              )}
              {r.calls.map((c) => (
                <ToolCallCard key={c.id} call={c} live={live} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
