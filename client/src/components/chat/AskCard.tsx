import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, ChevronDown, CircleHelp, CornerDownLeft, ShieldCheck } from 'lucide-react';
import { conversationQuery } from '@/api/queries.ts';
import { useStore } from '@/state/store.ts';
import { decideTool } from '@/state/chat.ts';
import { useCurrentProvider } from '@/state/models.ts';
import { answersText, askQuestions, planOf, type AskAnswer } from '@/lib/ask.ts';
import { isMaking, promptStart, toolAction } from '@/lib/tool-label.ts';
import { toolParts, type ToolPart } from '@/lib/tool-view.ts';
import { Code } from '@/components/chat/Markdown.tsx';
import { helperName } from '@/components/agent/HelperChat.tsx';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ToolCall } from '@/types.ts';

interface Option {
  label: string;
  hint?: string;
}
interface Card {
  key: string; // a new key starts the card afresh
  kind: 'ask' | 'approve';
  questions: { title: string; options: Option[]; multi: boolean; code?: ToolPart }[]; // code: the command an approval is for
  other: string; // the placeholder of the write-your-own row
  skip: boolean;
}

const DECISIONS = ['allow', 'always', 'deny'] as const;
const APPROVE: Option[] = [
  { label: 'Allow', hint: 'This once' },
  { label: 'Always allow', hint: 'Do not ask again for this kind of action' },
  { label: 'Deny', hint: 'It is told you said no' },
];

// What waits on the user above the chat box: the tool calls of the reply running now that need an OK, else the
// questions an agent asked (ask_user) at the end of its run, unless they came with a plan. Answering a question sends it as the next message
// (`onAnswer`, through the chat box's own checks); an approval goes straight to the run.
export default function AskCard({ conversationId, onAnswer }: { conversationId: string; onAnswer: (text: string) => void }) {
  const run = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const messages = useQuery(conversationQuery(conversationId)).data?.messages;
  const provider = useCurrentProvider();
  const [decided, setDecided] = useState<string[]>([]); // calls answered here (by reply and id), until the stream says so
  const [, setParams] = useSearchParams();

  const pending: { call: ToolCall; owner?: string; parent?: string }[] = [];
  for (const r of run?.rounds ?? []) {
    for (const c of r.calls) {
      if (c.status === 'pending' && !decided.includes(`${run!.id}/${c.id}`)) pending.push({ call: c });
      for (const sub of c.sub?.steps ?? []) {
        if (sub.status === 'pending' && !decided.includes(`${run!.id}/${c.id}/${sub.id}`)) pending.push({ call: sub, owner: helperName(c), parent: c.id });
      }
    }
  }
  if (run) {
    for (const m of messages ?? []) {
      if (m.id === run.id || m.role !== 'assistant' || !m.steps) continue;
      for (const r of m.steps) {
        for (const c of r.calls) {
          if (c.name !== 'sub_agent' || c.status !== 'running') continue;
          for (const sub of c.sub?.steps ?? []) {
            if (sub.status === 'pending' && !decided.includes(`${run.id}/${c.id}/${sub.id}`)) {
              pending.push({ call: sub, owner: helperName(c), parent: c.id });
            }
          }
        }
      }
    }
  }
  const last = messages?.at(-1);
  const asked = !run && last?.role === 'assistant' && last.stats?.finishReason === 'ask' ? last.steps?.flatMap((r) => r.calls).findLast((c) => c.name === 'ask_user') : undefined;
  // a plan's OK is its card's Proceed in the chat (PlanCard.tsx): a card here covered the plan
  const qs = asked && !planOf(asked) ? askQuestions(asked.args) : [];

  const card: Card | null = pending.length
    ? {
        key: `approve:${pending.map((p) => p.call.id).join()}`,
        kind: 'approve',
        questions: pending.map(({ call: c, owner }) => {
          const a = toolAction(c);
          const lead = owner ? `[${owner}] ` : '';
          // a command: the question, then the command itself as a highlighted block (toolParts' first part)
          // a /plan task, before its plan was OK'd: this once or not (server PLAN_KEY), Always would let the next ones through
          const options = c.once ? APPROVE.filter((o) => o.label !== 'Always allow') : APPROVE;
          if (a.kind === 'run') return { title: `${lead}Allow to run this command?${c.risky ? ' It may delete, overwrite, change the system or send data out, so it asks this once.' : ''}`, options, multi: false, code: toolParts(c)[0] };
          const held = c.firstTest === 'locked' ? ' /first-test locked the tests: it wants to change one after seeing it fail.' : c.firstTest ? ' /first-test: no test has failed yet, and it wants to write code.' : '';
          if (isMaking(c)) return { title: `${lead}${c.name === 'video_create' ? 'Make this video' : a.verb.startsWith('Edit') ? 'Change this picture' : 'Draw this picture'}? “${promptStart(c)}”`, options, multi: false };
          return { title: `${lead}Allow: ${a.verb}${a.target ? ` ${a.target}` : ''}?${held}`, options, multi: false };
        }),
        other: 'Deny, and tell it what to do instead',
        skip: false,
      }
    : qs.length && last
      ? {
          key: last.id,
          kind: 'ask',
          questions: qs.map((q) => ({ title: q.question, options: q.options.map((label) => ({ label })), multi: q.multi })),
          other: qs.some((q) => q.options.length) ? 'Other (write your answer)' : 'Write your answer',
          skip: true,
        }
      : null;

  if (!card) return null;
  return (
    <Questions
      key={card.key}
      card={card}
      cloud={card.kind === 'approve' && provider?.location === 'cloud' ? provider.name : ''}
      onDone={(answers) => {
        if (card.kind === 'ask') return onAnswer(answersText(qs, answers));
        // one approval per question, in order
        answers.forEach((a, i) => {
          const c = pending[i]?.call;
          if (!a || !c) return;
          const other = a.other.trim();
          const decision = other ? 'deny' : (DECISIONS[APPROVE.findIndex((o) => o.label === a.picked[0])] ?? 'allow'); // by label: a plan-first card has no Always
          void decideTool(run!.id, c.id, decision, other);
          // the user let the agent open a page: the browser view shows it (ChatPage.tsx), and only then
          if (c.name === 'browser_open' && decision !== 'deny') setParams((p) => (p.set('browser', 'live'), p), { replace: true });
        });
        setDecided((d) => [...d, ...pending.map((p) => [run!.id, p.parent, p.call.id].filter(Boolean).join('/'))]);
      }}
    />
  );
}

// The questions show only here (not in the reply's text), so the card folds to its question line rather than closing.
function Questions({ card, cloud, onDone }: { card: Card; cloud: string; onDone: (answers: AskAnswer[]) => void }) {
  const n = card.questions.length;
  const [i, setI] = useState(0);
  const [folded, setFolded] = useState(false);
  // an approval starts on Allow; a question on nothing picked
  const [answers, setAnswers] = useState<AskAnswer[]>(() => card.questions.map(() => (card.kind === 'approve' ? { picked: [APPROVE[0].label], other: '' } : null)));
  const box = useRef<HTMLDivElement>(null);
  const q = card.questions[i];
  const a = answers[i];
  const set = (v: AskAnswer) => setAnswers((all) => all.with(i, v));

  useEffect(() => box.current?.focus({ preventScroll: true }), [i]); // the number keys work at once, and again after each move

  const pick = (label: string) => {
    const picked = a?.picked ?? [];
    set({ other: a?.other ?? '', picked: q.multi ? (picked.includes(label) ? picked.filter((p) => p !== label) : [...picked, label]) : [label] });
  };
  // next question, or done after the last; `skip`: this one gets no answer
  const next = (skip = false) => {
    const all = skip ? answers.with(i, null) : answers;
    if (skip) setAnswers(all);
    if (i < n - 1) return setI(i + 1);
    onDone(all);
  };
  const answered = !!a && (a.picked.length > 0 || a.other.trim() !== '');

  return (
    <div
      ref={box}
      tabIndex={-1}
      role="group"
      aria-label={card.kind === 'approve' ? 'Approval needed' : 'The agent asks you'}
      className="mx-auto mb-2 max-w-4xl rounded-2xl border bg-popover text-popover-foreground shadow-lg outline-none" // solid: it floats over the chat
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        const k = Number(e.key);
        if (k >= 1 && k <= q.options.length) {
          e.preventDefault();
          pick(q.options[k - 1].label);
        } else if (e.key === 'Enter' && answered) {
          e.preventDefault();
          next();
        } else if (e.key === 'Escape') setFolded(true);
      }}
    >
      <div className="flex items-center gap-2 px-4 pt-3 pb-1">
        {card.kind === 'approve' ? <ShieldCheck className="size-4 shrink-0 text-amber-500" /> : <CircleHelp className="size-4 shrink-0 text-primary" />}
        <p className="min-w-0 flex-1 text-sm font-medium">{q.title}</p>
        {n > 1 && (
          <span className="flex shrink-0 items-center text-xs text-muted-foreground tabular-nums">
            <Button variant="ghost" size="icon-xs" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Previous question">
              <ArrowLeft />
            </Button>
            {i + 1}/{n}
            <Button variant="ghost" size="icon-xs" disabled={i === n - 1} onClick={() => setI(i + 1)} aria-label="Next question">
              <ArrowRight />
            </Button>
          </span>
        )}
        <Button variant="ghost" size="icon-xs" className="text-muted-foreground" onClick={() => setFolded(!folded)} aria-expanded={!folded} aria-label={folded ? 'Show the choices' : 'Hide the choices'}>
          <ChevronDown className={cn('transition-transform', folded && 'rotate-180')} />
        </Button>
      </div>
      {q.code && !folded && (
        <div className="px-4 pt-1 pb-1.5">
          <Code {...q.code} bare className="my-0 text-xs [&_pre]:max-h-40 [&_pre]:overflow-y-auto [&_pre]:py-2.5" />
        </div>
      )}
      {cloud && !folded && <p className="px-4 text-xs text-amber-700 dark:text-amber-400">The result will be sent to {cloud} (cloud).</p>}
      {!folded && (
        <div className="px-2 pt-1 pb-2">
          {q.options.map((o, k) => {
            const on = !!a?.picked.includes(o.label);
            return (
              <button
                key={o.label}
                type="button"
                aria-pressed={on}
                onClick={() => pick(o.label)}
                className={cn('flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted/60', on && 'bg-muted hover:bg-muted')}
              >
                <Badge on={on}>{k + 1}</Badge>
                <span className="min-w-0 flex-1">
                  {o.label}
                  {o.hint && <span className="ml-2 text-xs text-muted-foreground">{o.hint}</span>}
                </span>
              </button>
            );
          })}
          <div className="flex flex-wrap items-center gap-x-3 px-2.5 py-1">
            <Badge on={!!a?.other.trim()}>{q.options.length + 1}</Badge>
            <input
              value={a?.other ?? ''}
              onChange={(e) => set({ picked: q.multi ? (a?.picked ?? []) : [], other: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && answered) {
                  e.preventDefault();
                  next();
                }
              }}
              placeholder={card.other}
              aria-label={card.other}
              className="min-w-52 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-muted-foreground"
            />
            <span className="ml-auto flex shrink-0 items-center gap-1">
              {card.skip && (
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => next(true)}>
                  Skip
                </Button>
              )}
              <Button size="sm" className="rounded-full" disabled={!answered} onClick={() => next()}>
                {i < n - 1 ? 'Next' : card.kind === 'approve' ? 'Confirm' : 'Continue'} <CornerDownLeft />
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

const Badge = ({ on, children }: { on: boolean; children: number }) => (
  <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md bg-muted text-xs text-muted-foreground tabular-nums', on && 'bg-primary text-primary-foreground')}>{children}</span>
);
