import { useState } from 'react';
import { ChevronRight, Undo2 } from 'lucide-react';
import type { Round } from '@/types.ts';
import { cn, fmtDuration } from '@/lib/utils';
import Markdown from '@/components/chat/Markdown.tsx';
import Thinking from '@/components/chat/Thinking.tsx';
import ToolCallCard, { LineCounts, ShotThumb } from '@/components/chat/ToolCallCard.tsx';
import { argsOf, isMaking, lastShotOf, latestTodo, splitLiveSteps, stepsSummary, type LiveSegment } from '@/lib/tool-label.ts';
import TodoBlock from '@/components/chat/TodoBlock.tsx';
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
    return <div className="flex w-full min-w-0 flex-col gap-1.5 rounded-xl border bg-card px-4 py-3 text-sm">{renderItems()}</div>;
  }

  const waiting = seg.calls.some((c) => c.status === 'running' && (c.sub?.steps?.some((s) => s.status === 'pending') ?? false)) || seg.calls.some((c) => c.status === 'pending');
  const hasLiveBrowserSub = seg.calls.some((c) => c.name === 'sub_agent' && c.sub?.mode === 'browser');
  // folded while it runs: the line above says what it is doing; open for approvals, or, until the user clicks, a picture being drawn (its prompt) and live browser subagents
  const open = waiting || (userOpen ?? (hasLiveBrowserSub || seg.calls.some((c) => c.status === 'running' && isMaking(c))));
  const summary = stepsSummary(seg.calls);
  const ms = seg.items.reduce((n, it) => n + (it.kind === 'think' ? (it.ms ?? 0) : it.kind === 'call' ? (it.call.ms ?? 0) : 0), 0);
  const shot = lastShotOf(seg.calls);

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
      {open && <div className="mt-1 flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card px-4 py-3">{renderItems()}</div>}
    </div>
  );
}

// While a tool-using reply streams (`live`), progress notes sit outside the step cards between work segments so the
// user can read them cleanly as prose. Once finished (`live === false`), those progress notes are dropped and all steps
// fold into one consolidated group.
// A reply with a checklist (todo_write) shows it as a block of its own (TodoBlock), not as steps: while it runs, the
// rounds done are above it and the round going on (its thinking, note and calls) below, as Claude Code pins its list.
// onBack, back: an agent run with a folder, done: Go back to its steps in `back`, those the server saved a snapshot after
// (server snapshot.ts: n counts the reply's steps that called tools).
export default function StepsGroup({ rounds, live, perRound, onBack, back, waitingBgId }: { rounds: Round[]; live: boolean; perRound: boolean; onBack?: (step: number) => void; back?: number[]; waitingBgId?: string }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const todo = latestTodo(rounds.flatMap((r) => r.calls));
  const steps = rounds.map((r) => ({
    ...r,
    calls: r.calls.filter(
      (c) =>
        !(todo && c.name === 'todo_write') &&
        !(c.name === 'sub_agent_wait' && c.status !== 'error') &&
        !(live && waitingBgId && c.name === 'command_output' && c.status === 'running' && String(argsOf(c).id ?? '').trim() === waitingBgId),
    ),
  }));
  const backTo = new Map<Round, number>(); // a step shown -> its number, when there is a snapshot to go back to
  let called = 0;
  rounds.forEach((r, i) => {
    if (r.calls.length) called++;
    if (r.calls.length && back?.includes(called)) backTo.set(steps[i], called);
  });

  if (live) {
    const lastRoundIdx = rounds.length - 1;
    const before: LiveSegment[] = [];
    const now: LiveSegment[] = [];
    for (const seg of splitLiveSteps(steps, perRound)) {
      if (!todo) before.push(seg);
      else if (seg.kind !== 'work') (seg.round < lastRoundIdx ? before : now).push(seg);
      else {
        const part = (items: typeof seg.items, key: string) => ({ ...seg, key, items, calls: items.flatMap((it) => (it.kind === 'call' ? [it.call] : [])) });
        const old = seg.items.filter((it) => it.round < lastRoundIdx);
        const cur = seg.items.filter((it) => it.round === lastRoundIdx);
        if (old.length) before.push(part(old, seg.key));
        if (cur.length) now.push(part(cur, `${seg.key}-now`));
      }
    }
    const show = (seg: LiveSegment) => {
      if (seg.kind === 'said') {
        return (
          <div key={seg.key} className="ml-auto w-fit max-w-[85%] rounded-xl bg-primary/10 px-3 py-1.5 text-sm whitespace-pre-wrap" title="You said this while the agent worked; it read it before this step">
            <span className="text-xs text-muted-foreground">You, while it worked: </span>
            {seg.text}
          </div>
        );
      }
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
    };
    return (
      <div className="flex w-full flex-col gap-2.5">
        {before.map(show)}
        {todo && <TodoBlock items={todo} live />}
        {now.map(show)}
      </div>
    );
  }

  const calls = steps.flatMap((r) => r.calls);
  const open = userOpen ?? false;
  const shownRounds = steps.filter((r) => r.said?.length || (perRound && r.reasoning) || r.calls.length);
  if (!todo && !shownRounds.length) return null;
  const ms = rounds.reduce((n, r) => n + (r.thinkMs ?? 0) + r.calls.reduce((m, c) => m + (c.ms ?? 0), 0), 0);
  const summary = stepsSummary(calls);
  const shot = lastShotOf(calls); // on the line while the steps are folded

  return (
    <div className="w-full text-sm">
      {todo && <TodoBlock items={todo} live={false} />}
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
        <div className="mt-1 flex min-w-0 flex-col gap-1 rounded-xl border bg-card px-4 py-3">
          {shownRounds.map((r, i) => (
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
              {onBack && backTo.has(r) && (
                <button
                  type="button"
                  className="flex items-center gap-1 self-end text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => onBack(backTo.get(r)!)}
                  title="Put the folder back as it was right after this step: what came after it, in this run and later ones, is undone"
                >
                  <Undo2 className="size-3.5" /> Go back to here
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
