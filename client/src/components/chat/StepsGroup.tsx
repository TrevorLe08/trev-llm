import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Round } from '@/types.ts';
import { cn, fmtDuration } from '@/lib/utils';
import Markdown from '@/components/chat/Markdown.tsx';
import Thinking from '@/components/chat/Thinking.tsx';
import ToolCallCard, { LineCounts, ShotThumb } from '@/components/chat/ToolCallCard.tsx';
import { splitLiveSteps, stepsSummary, type LiveSegment } from '@/lib/tool-label.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';

function LiveWorkBlock({ seg, lastRoundIdx, active }: { seg: Extract<LiveSegment, { kind: 'work' }>; lastRoundIdx: number; active: boolean }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);

  if (seg.calls.length === 0 && seg.items.every((it) => it.kind === 'think')) {
    return (
      <>
        {seg.items.map((it) =>
          it.kind === 'think' ? (
            <Thinking key={`think-${it.round}`} text={it.text} ms={it.ms} start={it.start} active={it.round === lastRoundIdx && it.ms === undefined} boxed />
          ) : null,
        )}
      </>
    );
  }

  const renderItems = () =>
    seg.items.map((it) => {
      if (it.kind === 'said') {
        return (
          <div key={`said-${it.round}-${it.index}`} className="self-end rounded-xl bg-primary/10 px-3 py-1.5 text-sm" title="You said this while the agent worked; it read it before this step">
            <span className="text-xs text-muted-foreground">You, while it worked: </span>
            {it.text}
          </div>
        );
      }
      if (it.kind === 'think') {
        return <Thinking key={`think-${it.round}`} text={it.text} ms={it.ms} start={it.start} active={it.round === lastRoundIdx && it.ms === undefined} boxed={false} />;
      }
      return <ToolCallCard key={it.call.id} call={it.call} live />;
    });

  if (seg.calls.length === 0) {
    return <div className="flex w-full flex-col gap-1.5 rounded-xl border bg-card px-4 py-3 text-sm">{renderItems()}</div>;
  }

  const waiting = seg.calls.some((c) => c.status === 'pending');
  const open = waiting || (userOpen ?? true);
  const summary = stepsSummary(seg.calls);
  const ms = seg.items.reduce((n, it) => n + (it.kind === 'think' ? (it.ms ?? 0) : it.kind === 'call' ? (it.call.ms ?? 0) : 0), 0);
  const shot = seg.calls.findLast((c) => c.shot)?.shot;

  return (
    <div className="w-full text-sm">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 py-1 text-left text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => setUserOpen(!open)}
          aria-expanded={open}
        >
          {active && <Spinner kind="tool" className="size-4 shrink-0" />}
          <span className="min-w-0 truncate">{summary.text}</span>
          <LineCounts add={summary.add} del={summary.del} />
          {!active && ms > 0 && <span className="shrink-0 text-xs tabular-nums">· {fmtDuration(ms)}</span>}
          <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
        </button>
        {!open && shot && <ShotThumb id={shot} alt="The last screenshot of these steps" />}
      </div>
      {open && <div className="mt-1 flex flex-col gap-1.5 rounded-xl border bg-card px-4 py-3">{renderItems()}</div>}
    </div>
  );
}

// While a tool-using reply streams (`live`), progress notes sit outside the step cards between work segments so the
// user can read them cleanly as prose. Once finished (`live === false`), those progress notes are dropped and all steps
// fold into one consolidated group.
export default function StepsGroup({ rounds, live, perRound }: { rounds: Round[]; live: boolean; perRound: boolean }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);

  if (live) {
    const segments = splitLiveSteps(rounds, perRound);
    const lastRoundIdx = rounds.length - 1;
    return (
      <div className="flex w-full flex-col gap-2.5">
        {segments.map((seg) => {
          if (seg.kind === 'note') {
            return (
              <div key={seg.key} className="w-full min-w-0">
                <Markdown text={seg.text} live />
              </div>
            );
          }
          // the wait between steps shows as one "working" line under the reply (MessageItem), not on a block
          const segActive = seg.calls.some((c) => c.status === 'running') || seg.items.some((it) => it.kind === 'think' && it.round === lastRoundIdx && it.ms === undefined);
          return <LiveWorkBlock key={seg.key} seg={seg} lastRoundIdx={lastRoundIdx} active={segActive} />;
        })}
      </div>
    );
  }

  const calls = rounds.flatMap((r) => r.calls);
  const open = userOpen ?? false;
  const ms = rounds.reduce((n, r) => n + (r.thinkMs ?? 0) + r.calls.reduce((m, c) => m + (c.ms ?? 0), 0), 0);
  const summary = stepsSummary(calls);
  const shot = calls.findLast((c) => c.shot)?.shot; // on the line while the steps are folded
  const visibleRounds = rounds.filter((r) => r.said?.length || (perRound && r.reasoning) || r.calls.length);

  return (
    <div className="w-full text-sm">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 py-1 text-left text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => setUserOpen(!open)}
          aria-expanded={open}
        >
          <span className="min-w-0 truncate">{summary.text}</span>
          <LineCounts add={summary.add} del={summary.del} />
          {ms > 0 && <span className="shrink-0 text-xs tabular-nums">· {fmtDuration(ms)}</span>}
          <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
        </button>
        {!open && shot && <ShotThumb id={shot} alt="The last screenshot of these steps" />}
      </div>
      {open && (
        // the steps as one card, blurred over a background picture like the other cards (index.css)
        <div className="mt-1 flex flex-col gap-1 rounded-xl border bg-card px-4 py-3">
          {visibleRounds.map((r, i) => (
            <div key={i} className="flex flex-col gap-2">
              {r.said?.map((t, n) => (
                <div key={n} className="self-end rounded-xl bg-primary/10 px-3 py-1.5 text-sm" title="You said this while the agent worked; it read it before this step">
                  <span className="text-xs text-muted-foreground">You, while it worked: </span>
                  {t}
                </div>
              ))}
              {perRound && r.reasoning && <Thinking text={r.reasoning} ms={r.thinkMs} start={r.thinkStart} active={false} boxed={false} />}
              {r.calls.map((c) => (
                <ToolCallCard key={c.id} call={c} live={false} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
