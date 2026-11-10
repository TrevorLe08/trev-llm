import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleCheck, RotateCcw, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button.tsx';
import { explainPrompt } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import type { Block } from './parse.ts';
import { Radio, Rich } from './Tex.tsx';
import { OLD_TITLE, useCompose } from './compose.ts';

type Study = Extract<Block, { type: 'study' }>;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pill = (on: boolean) => cn('flex-1 rounded-full px-3 py-1.5 text-sm font-medium transition-colors', on ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground');

// A learning deck: levels of flashcards and a quiz over all of them, graded at the end. Nothing is kept after a reload.
export default function StudyDeck({ levels }: Study) {
  const send = useCompose();
  const cardsTotal = levels.reduce((n, l) => n + l.cards.length, 0);
  const questions = levels.flatMap((l) => l.questions.map((q) => ({ ...q, level: l.name })));
  const [level, setLevel] = useState(() => Math.max(0, levels.findIndex((l) => l.cards.length)));
  const [tab, setTab] = useState<'cards' | 'quiz'>(cardsTotal ? 'cards' : 'quiz');
  const [known, setKnown] = useState<Set<string>>(new Set()); // `${level}.${card}`
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [graded, setGraded] = useState(false);
  const answered = Object.keys(picked).length;
  const right = questions.filter((q, i) => picked[i] === q.answer).length;
  const learnt = (l: number) => levels[l].cards.length > 0 && levels[l].cards.every((_, i) => known.has(`${l}.${i}`));

  const stats: [string, string][] = [
    ...(cardsTotal ? ([['Known', `${known.size}/${cardsTotal}`]] as [string, string][]) : []),
    ...(questions.length ? ([[graded ? 'Quiz score' : 'Quiz answered', `${graded ? right : answered}/${questions.length}`]] as [string, string][]) : []),
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-3">
        {stats.map(([label, value]) => (
          <div key={label}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      {levels.length > 1 && tab === 'cards' && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Choose a level</p>
          {levels.map((l, i) => (
            <button
              key={i}
              type="button"
              disabled={!l.cards.length}
              aria-pressed={level === i}
              onClick={() => setLevel(i)}
              className={cn('flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors hover:bg-accent disabled:opacity-50', level === i ? 'border-primary bg-primary/5' : 'bg-muted/30')}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-semibold">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{l.name || `Level ${i + 1}`}</span>
                <span className="block text-xs text-muted-foreground">
                  {plural(l.cards.length, 'card')}
                  {l.questions.length ? ` · ${plural(l.questions.length, 'question')}` : ''}
                </span>
              </span>
              {learnt(i) && <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
            </button>
          ))}
        </div>
      )}

      {cardsTotal > 0 && questions.length > 0 && (
        <div role="tablist" className="flex gap-1 rounded-full border p-1">
          <button type="button" role="tab" aria-selected={tab === 'cards'} className={pill(tab === 'cards')} onClick={() => setTab('cards')}>
            Flashcards
          </button>
          <button type="button" role="tab" aria-selected={tab === 'quiz'} className={pill(tab === 'quiz')} onClick={() => setTab('quiz')}>
            Quiz
          </button>
        </div>
      )}

      {tab === 'cards' ? (
        <Cards key={level} name={levels.length > 1 ? levels[level].name || `Level ${level + 1}` : ''} cards={levels[level].cards} known={(i) => known.has(`${level}.${i}`)} toggle={(i) => setKnown((s) => {
          const next = new Set(s);
          const k = `${level}.${i}`;
          if (!next.delete(k)) next.add(k);
          return next;
        })} />
      ) : (
        <div className="space-y-3">
          {graded && (
            <p className={cn('rounded-lg px-3 py-2 text-sm font-medium', right === questions.length ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-muted')}>
              {right} of {questions.length} right ({Math.round((right / questions.length) * 100)}%)
            </p>
          )}
          {questions.map((q, i) => (
            // min-w-0: a fieldset is otherwise as wide as its widest line of code or formula, past the card
            <fieldset key={i} className="min-w-0 space-y-2 rounded-xl border p-3">
              <legend className="sr-only">Question {i + 1}</legend>
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="flex size-5 items-center justify-center rounded-full bg-muted font-medium text-foreground tabular-nums">{i + 1}</span>
                {levels.length > 1 && q.level}
              </p>
              <div className="text-sm font-medium"><Rich text={q.question} className="prose-sm" /></div>
              <div className="space-y-1">
                {q.options.map((o, k) => {
                  const chosen = picked[i] === k;
                  const isRight = k === q.answer;
                  return (
                    <label
                      key={k}
                      className={cn(
                        'flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-accent/50',
                        graded && isRight && 'bg-emerald-500/10',
                        graded && chosen && !isRight && 'bg-destructive/10',
                        graded && 'cursor-default',
                      )}
                    >
                      <Radio name={`q${i}`} checked={chosen} disabled={graded} onChange={() => setPicked((p) => ({ ...p, [i]: k }))} />
                      <div className="min-w-0 flex-1"><Rich text={o} className="prose-sm" /></div>
                      {graded && isRight && <Check className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                      {graded && chosen && !isRight && <X className="size-4 shrink-0 text-destructive" />}
                    </label>
                  );
                })}
              </div>
              {graded && (q.explanation || picked[i] !== q.answer) && (
                <div className="flex flex-wrap items-start gap-2 border-t pt-2 text-sm text-muted-foreground">
                  {q.explanation && <div className="min-w-0 flex-1"><Rich text={q.explanation} className="prose-sm" /></div>}
                  {picked[i] !== undefined && picked[i] !== q.answer && (
                    <Button variant="outline" size="sm" disabled={!send} title={send ? undefined : OLD_TITLE} onClick={() => send?.(explainPrompt(q, picked[i]))}>
                      <Sparkles /> Explain
                    </Button>
                  )}
                </div>
              )}
            </fieldset>
          ))}
          {graded ? (
            <Button variant="outline" className="w-full rounded-full" onClick={() => (setPicked({}), setGraded(false))}>
              <RotateCcw /> Try again
            </Button>
          ) : (
            <Button className="w-full rounded-full" disabled={!answered} onClick={() => setGraded(true)}>
              Grade the quiz ({answered}/{questions.length} answered)
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Cards({ name, cards, known, toggle }: { name: string; cards: Study['levels'][number]['cards']; known: (i: number) => boolean; toggle: (i: number) => void }) {
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const go = (i: number) => (setAt(i), setFlipped(false));
  const c = cards[at];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs">
        {name ? <span className="rounded-full bg-muted px-2 py-0.5 font-medium">{name}</span> : <span />}
        <span className="text-muted-foreground tabular-nums">
          Card {at + 1}/{cards.length}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${((at + 1) / cards.length) * 100}%` }} />
      </div>
      {/* not a <button>: a face may hold a code block with its own Copy button, which must not flip the card */}
      <div
        role="button"
        tabIndex={0}
        onClick={(e) => !(e.target as HTMLElement).closest('button') && setFlipped(!flipped)}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setFlipped(!flipped))}
        className="flex min-h-48 w-full cursor-pointer flex-col rounded-2xl border bg-muted/30 p-5 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="mb-3 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">{flipped ? 'Answer' : 'Question · click to flip'}</span>
        <span className="block text-lg font-semibold"><Rich text={flipped ? c.back : c.front} /></span>
        {!flipped && c.hint && <span className="mt-3 block text-sm text-muted-foreground"><Rich text={c.hint} className="prose-sm" /></span>}
        <span className="mt-auto flex items-center justify-between pt-4 text-xs text-muted-foreground">
          {flipped ? 'Back to the question' : 'Show the answer'}
          <RotateCcw className="size-3.5" />
        </span>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1 rounded-full" disabled={at === 0} onClick={() => go(at - 1)}>
          <ChevronLeft /> Previous
        </Button>
        <Button variant={known(at) ? 'default' : 'outline'} className="rounded-full" aria-pressed={known(at)} onClick={() => toggle(at)}>
          <Check /> I know it
        </Button>
        <Button className="flex-1 rounded-full" disabled={at === cards.length - 1} onClick={() => go(at + 1)}>
          Next <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
