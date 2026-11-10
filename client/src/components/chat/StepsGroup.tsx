import { useState } from 'react';
import { ChevronDown, ListChecks, Loader2 } from 'lucide-react';
import type { Round } from '@/types.ts';
import { cn, fmtDuration } from '@/lib/utils';
import Markdown from '@/components/chat/Markdown.tsx';
import Thinking from '@/components/chat/Thinking.tsx';
import ToolCallCard from '@/components/chat/ToolCallCard.tsx';

// Everything a tool-using reply did before its answer (thinking, tool calls, text in between), behind one summary line.
// Open while the reply is being written, collapsed once done; a tool waiting for approval always shows.
export default function StepsGroup({ rounds, messageId, live, perRound }: { rounds: Round[]; messageId: string; live: boolean; perRound: boolean }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const calls = rounds.flatMap((r) => r.calls);
  const waiting = live && calls.some((c) => c.status === 'pending');
  const open = waiting || (userOpen ?? live);
  const servers = [...new Set(calls.map((c) => /^mcp__(.+?)__/.exec(c.name)?.[1] ?? (c.name.startsWith('skill_') ? 'skill' : c.name)))];
  const thoughts = rounds.filter((r) => r.reasoning).length;
  const ms = rounds.reduce((n, r) => n + (r.thinkMs ?? 0) + r.calls.reduce((m, c) => m + (c.ms ?? 0), 0), 0);
  const summary = [`${live ? 'Using' : 'Used'} ${calls.length} tool${calls.length === 1 ? '' : 's'}${servers.length ? ` (${servers.join(', ')})` : ''}`, thoughts && `thought ${thoughts} time${thoughts === 1 ? '' : 's'}`].filter(Boolean).join(' · ');

  return (
    <div className="w-full rounded-lg border bg-muted/20 text-sm">
      <button className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-foreground" onClick={() => setUserOpen(!open)} aria-expanded={open}>
        {live ? <Loader2 className="size-4 shrink-0 animate-spin" /> : <ListChecks className="size-4 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{summary}</span>
        {!live && ms > 0 && <span className="shrink-0 text-xs tabular-nums">{fmtDuration(ms)}</span>}
        <ChevronDown className={cn('size-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t p-2">
          {rounds.map((r, i) => (
            <div key={i} className="flex flex-col gap-2">
              {r.said?.map((t, n) => (
                <div key={n} className="self-end rounded-xl bg-primary/10 px-3 py-1.5 text-sm" title="You said this while the agent worked; it read it before this step">
                  <span className="text-xs text-muted-foreground">You, while it worked: </span>
                  {t}
                </div>
              ))}
              {perRound && r.reasoning && <Thinking text={r.reasoning} ms={r.thinkMs} start={r.thinkStart} active={live && i === rounds.length - 1 && r.thinkMs === undefined} />}
              {r.content && (
                <div className="px-1 text-muted-foreground">
                  <Markdown text={r.content} />
                </div>
              )}
              {r.calls.map((c) => (
                <ToolCallCard key={c.id} call={c} messageId={messageId} live={live} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
