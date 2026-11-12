import { Fragment, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleHelp,
  Clock,
  Download,
  GraduationCap,
  LayoutGrid,
  ListOrdered,
  MessageCircleQuestion,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  Quote,
  RotateCcw,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Table2,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Cited, StudioCard, StudioCheck, StudioPoint, StudioQuestion, StudioRow, StudioSection } from '@/types.ts';
import { toast } from 'sonner';
import { csv, downloadOffice, explainPrompt, mdTable, pointPrompt, pointText, pointsMarkdown, quizPrompt, reportMarkdown, resultsPrompt, savedQuiz, sectionPrompt, sourceLine } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ask } from '@/components/layout/AskDialog.tsx';
import { SourcePictures } from '@/components/chat/Citations.tsx';
import Markdown from '@/components/chat/Markdown.tsx';
import Chart from '@/components/ui-intelligent/Chart.tsx';
import { Rich } from '@/components/ui-intelligent/Tex.tsx';
import { numOf } from '@/components/ui-intelligent/parse.ts';

// Flashcards and quizzes made by Studio. Every card and question carries the passage it came from; the server looked
// that passage up in the source (verified, page). One that is not there is shown as such: check it before trusting it.

export function Source({ c }: { c: Cited }) {
  return (
    <div className={cn('rounded-md border px-2.5 py-1.5 text-xs', c.verified ? 'text-muted-foreground' : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400')}>
      <p className="flex items-center gap-1.5 font-medium">
        {!c.verified && <AlertTriangle className="size-3.5 shrink-0" />}
        {c.verified ? `${c.source}${c.page ? `, page ${c.page}` : ''}` : `Not verified: this passage was not found in ${c.source}. Check it against the source.`}
      </p>
      <p className="mt-0.5 italic">“{c.quote}”</p>
    </div>
  );
}

// Shown in Studio's header (Studio.tsx: Warnings); each such item is marked where it is.
export const unverified = (items: Cited[]) => items.filter((i) => !i.verified).length;

function save(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  a.download = name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  a.click();
  URL.revokeObjectURL(a.href);
}
const downloadCsv = (name: string, rows: string[][]) => save(`${name}.csv`, csv(rows), 'text/csv');
const office = (name: string, markdown: string) => downloadOffice(name, markdown).catch((e: Error) => toast.error(e.message));
const LABEL = { docx: 'Word', xlsx: 'Excel', pdf: 'PDF' };

// Word/Excel/PDF downloads of an output, built by the server (no tokens).
function OfficeButtons({ name, kinds, markdown }: { name: string; kinds: (keyof typeof LABEL)[]; markdown: () => string }) {
  return kinds.map((k) => (
    <Button key={k} variant="outline" size="sm" onClick={() => office(`${name}.${k}`, markdown())}>
      <Download /> {LABEL[k]}
    </Button>
  ));
}

// A ring filled by the share that was right, with "right/total" and the percentage in the middle; the counts beside it.
function Score({ right, total, lines }: { right: number; total: number; lines: [string, number, string?][] }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = total ? Math.round((right / total) * 100) : 0;
  return (
    <div className="space-y-6 text-center">
      <h3 className="text-2xl font-medium">{pct >= 80 ? 'Great work!' : pct >= 50 ? 'Getting there' : "You'll get it next time"}</h3>
      <div className="flex flex-wrap items-center justify-center gap-10 rounded-2xl bg-muted/50 px-6 py-6">
        <div className="relative size-36 shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
            <circle cx="60" cy="60" r={r} fill="none" strokeWidth="12" className="stroke-foreground/15" />
            {right > 0 && <circle cx="60" cy="60" r={r} fill="none" strokeWidth="12" strokeLinecap="round" className="stroke-emerald-500" strokeDasharray={c} strokeDashoffset={c * (1 - right / total)} />}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-medium tabular-nums">
              {right}/{total}
            </span>
            <span className="text-sm text-muted-foreground">{pct}%</span>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1.5 text-left text-sm">
          {lines.map(([label, n, colour]) => (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd className={cn('text-right font-medium tabular-nums', colour)}>{n}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

// Adds a card or changes one: front and back.
function CardEditor({ card, onSave, onClose }: { card: { front: string; back: string } | null; onSave: (front: string, back: string) => Promise<boolean>; onClose: () => void }) {
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [busy, setBusy] = useState(false);
  const field = 'w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{card ? 'Edit the card' : 'Add a card'}</DialogTitle>
        </DialogHeader>
        <label className="space-y-1.5 text-sm font-medium">
          Front
          <textarea value={front} onChange={(e) => setFront(e.target.value)} rows={3} maxLength={2000} className={field} placeholder="A question or a term" />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Back
          <textarea value={back} onChange={(e) => setBack(e.target.value)} rows={4} maxLength={4000} className={field} placeholder="The answer" />
        </label>
        <DialogFooter>
          <Button
            disabled={busy || !front.trim() || !back.trim()}
            onClick={async () => {
              setBusy(true);
              if (await onSave(front.trim(), back.trim())) onClose();
              else setBusy(false);
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Mark = 'know' | 'dont';

// A deck studied one card at a time: click or Space flips it, ✗ / ✓ say whether you knew it and move on, ←/→ move
// without saying. After the last card, how it went. onSave keeps cards added, changed or deleted (resolves false if not).
export function Flashcards({ title, cards, onSave }: { title: string; cards: StudioCard[]; onSave: (cards: StudioCard[]) => Promise<boolean> }) {
  // each card gets a key that stays when cards are added or deleted
  const [deck, setDeck] = useState(() => cards.map((c, k) => ({ ...c, k })));
  const table = () => [['Front', 'Back', 'Source', 'Page'], ...deck.map((c) => [c.front, c.back, c.source, c.page ? String(c.page) : ''])];
  const [order, setOrder] = useState(() => cards.map((_, k) => k));
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [marks, setMarks] = useState<Record<number, Mark>>({});
  const [done, setDone] = useState(false);
  const [report, setReport] = useState(false);
  const [editing, setEditing] = useState<{ k: number | null } | null>(null);
  const card = deck.find((c) => c.k === order[at]) ?? deck[0];
  const known = order.filter((k) => marks[k] === 'know').length;
  const missed = order.filter((k) => marks[k] === 'dont').length;

  const go = (d: number) => {
    setFlipped(false);
    if (at + d >= order.length) setDone(true);
    else setAt(Math.max(0, at + d));
  };
  const mark = (m: Mark) => {
    setMarks((x) => ({ ...x, [card.k]: m }));
    go(1);
  };
  const restart = (keys: number[]) => {
    setOrder(keys);
    setAt(0);
    setFlipped(false);
    setMarks({});
    setDone(false);
    setReport(false);
  };
  const persist = async (next: typeof deck) => {
    if (!(await onSave(next.map(({ k: _, ...c }) => c)))) return false;
    setDeck(next);
    return true;
  };

  useEffect(() => {
    if (done || editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [role=menu]')) return;
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) (e.preventDefault(), setFlipped((f) => !f));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (done)
    return (
      <div className="space-y-5">
        <Score right={known} total={order.length} lines={[['Knew it', known, 'text-emerald-600 dark:text-emerald-400'], ["Didn't know", missed, 'text-destructive'], ['Skipped', order.length - known - missed]]} />
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => setReport(!report)}>
            {report ? 'Hide the report' : 'Full report'}
          </Button>
          {known < order.length && <Button onClick={() => restart(order.filter((k) => marks[k] !== 'know'))}>Study the ones I missed</Button>}
          <Button variant="outline" onClick={() => restart(deck.map((c) => c.k))}>
            <RotateCcw /> Start over
          </Button>
        </div>
        {report && (
          <ol className="divide-y rounded-xl border text-sm">
            {order.map((k) => {
              const c = deck.find((x) => x.k === k)!;
              return (
                <li key={k} className="flex gap-3 px-4 py-2.5">
                  {marks[k] === 'know' ? <Check className="size-4 shrink-0 text-emerald-500" /> : marks[k] === 'dont' ? <X className="size-4 shrink-0 text-destructive" /> : <Minus className="size-4 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{c.front}</span> <span className="text-muted-foreground">— {c.back}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    );

  const face = 'absolute inset-0 flex flex-col rounded-3xl border bg-muted/50 px-8 pt-3 pb-5 [backface-visibility:hidden]';
  // on both faces, so they turn with the card: where you are in the deck, and the deck's menu
  const top = (
    <div className="flex h-9 shrink-0 items-center justify-between">
      <span className="text-xs text-muted-foreground tabular-nums">
        {at + 1}/{order.length}
      </span>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label="Deck options">
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuItem onSelect={() => restart([...order].sort(() => Math.random() - 0.5))}>
            <Shuffle /> Shuffle the deck
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => downloadCsv(title, table())}>
            <Download /> Download the deck
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => office(`${title}.xlsx`, `# ${title}\n\n${mdTable(table())}`)}>
            <Download /> Download as Excel
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setEditing({ k: null })}>
            <Plus /> Add a card
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setEditing({ k: card.k })}>
            <Pencil /> Edit this card
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            disabled={deck.length === 1}
            onSelect={async () => {
              if ((await ask({ title: 'Delete this card?', description: `"${card.front}" leaves the deck.`, confirm: 'Delete', destructive: true })) === null) return;
              if (!(await persist(deck.filter((c) => c.k !== card.k)))) return;
              setOrder((o) => o.filter((k) => k !== card.k));
              setAt((a) => Math.min(a, order.length - 2));
              setFlipped(false);
            }}
          >
            <Trash2 /> Delete this card
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
  return (
    <div className="space-y-3">
      <p className="text-center text-xs text-muted-foreground">Press Space to flip the card, ← / → to move</p>
      <div className="relative h-80 [perspective:2400px]">
        {/* keyed by the card: the next one starts on its front, not mid-turn showing its answer */}
        <div
          key={card.k}
          role="button"
          tabIndex={0}
          aria-label={flipped ? 'Show the question' : 'Show the answer'}
          onClick={(e) => !(e.target as HTMLElement).closest('a, button') && setFlipped(!flipped)}
          onKeyDown={(e) => e.key === 'Enter' && setFlipped(!flipped)}
          className={cn('relative size-full cursor-pointer rounded-3xl transition-transform duration-500 [transform-style:preserve-3d] focus-visible:outline-none motion-reduce:transition-none', flipped && '[transform:rotateY(180deg)]')}
        >
          <div className={face} inert={flipped}>
            {top}
            <div className="flex min-h-0 flex-1 items-center overflow-y-auto [&_.prose]:text-[1.65rem] [&_.prose]:leading-snug">
              <Markdown text={card.front} />
            </div>
            <p className="pt-3 text-center text-xs text-muted-foreground">See the answer</p>
          </div>
          <div className={cn(face, 'bg-accent/60 [transform:rotateY(180deg)]')} inert={!flipped}>
            {top}
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 overflow-y-auto">
              <div className="[&_.prose]:text-xl [&_.prose]:leading-snug">
                <Markdown text={card.back} />
              </div>
              {card.quote && <Source c={card} />}
            </div>
            <p className="pt-3 text-center text-xs text-muted-foreground">See the question</p>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center gap-3 pt-1">
        <Button variant="outline" size="icon" className="size-11 rounded-full" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous card">
          <ArrowLeft />
        </Button>
        <Button variant="outline" className="h-11 min-w-20 rounded-full text-destructive hover:text-destructive" onClick={() => mark('dont')} aria-label="I didn't know it" title="I didn't know it">
          <X /> {missed}
        </Button>
        <Button variant="outline" className="h-11 min-w-20 rounded-full text-emerald-600 hover:text-emerald-600 dark:text-emerald-400" onClick={() => mark('know')} aria-label="I knew it" title="I knew it">
          {known} <Check />
        </Button>
        <Button variant="outline" size="icon" className="size-11 rounded-full text-primary" onClick={() => go(1)} aria-label={at === order.length - 1 ? 'Finish' : 'Next card'}>
          <ArrowRight />
        </Button>
      </div>
      {editing && (
        <CardEditor
          card={editing.k === null ? null : card}
          onClose={() => setEditing(null)}
          onSave={async (front, back) => {
            if (editing.k !== null) return persist(deck.map((c) => (c.k === editing.k ? { ...c, front, back } : c)));
            const k = Math.max(...deck.map((c) => c.k)) + 1;
            if (!(await persist([...deck, { front, back, source: '', quote: '', page: null, verified: false, k }]))) return false;
            setOrder((o) => [...o.slice(0, at + 1), k, ...o.slice(at + 1)]);
            setAt(at + 1);
            setFlipped(false);
            return true;
          }}
        />
      )}
    </div>
  );
}

// A quiz one question at a time in a box of fixed height (long ones scroll): pick an answer to see why each option is
// right or wrong; Explain asks the notebook's chat about it. After the last one, the score.
// `onResults`: shown in a chat (StudioInChat), the end screen can send the results there.
export function Quiz({ id, questions, onExplain, onResults }: { id: string; questions: StudioQuestion[]; onExplain?: (text: string) => void; onResults?: (text: string) => void }) {
  const key = `studio-quiz:${id}`;
  const [saved] = useState(() => savedQuiz(key, questions.length));
  const [at, setAt] = useState(saved.at);
  const [picked, setPicked] = useState(saved.picked);
  const [hint, setHint] = useState(false);
  const [done, setDone] = useState(saved.done);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ at, picked, done }));
    } catch {
      // private mode: not remembered
    }
  }, [key, at, picked, done]);
  const q = questions[at];
  const chose = picked[at];
  const right = questions.filter((x, i) => picked[i] === x.answer).length;
  const answered = picked.filter((p) => p !== undefined).length;
  const move = (i: number) => {
    setAt(i);
    setHint(false);
  };

  if (done)
    return (
      <div className="space-y-5">
        <Score right={right} total={questions.length} lines={[['Right', right, 'text-emerald-600 dark:text-emerald-400'], ['Wrong', answered - right, 'text-destructive'], ['Skipped', questions.length - answered]]} />
        <div className="flex justify-center gap-2">
          <Button variant="outline" onClick={() => (setDone(false), move(0))}>
            Review the answers
          </Button>
          <Button variant={onResults ? 'outline' : 'default'} onClick={() => (setPicked([]), setDone(false), move(0))}>
            <RotateCcw /> Start over
          </Button>
          {onResults && (
            <Button onClick={() => onResults(resultsPrompt(questions, picked))}>
              <Send /> Send my results to the chat
            </Button>
          )}
        </div>
      </div>
    );

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <p className="text-xs text-muted-foreground tabular-nums">
          {at + 1}/{questions.length}
        </p>
        <div className="text-base font-medium">
          <Markdown text={q.question} />
        </div>
        {hint && q.hint && <p className="rounded-lg bg-muted px-3 py-2 text-sm">{q.hint}</p>}
        <div className="space-y-2">
          {q.options.map((o, k) => {
            const shown = chose !== undefined;
            const isRight = k === q.answer;
            const why = q.reasons?.[k] || (isRight ? q.explanation : '');
            const pick = () => !shown && setPicked((p) => Object.assign([...p], { [at]: k }));
            // not a <button>: an option may hold a code block, whose Copy button cannot sit inside one
            return (
              <div
                key={k}
                role="button"
                tabIndex={shown ? -1 : 0}
                aria-disabled={shown}
                onClick={(e) => !(e.target as HTMLElement).closest('button, a') && pick()}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                  e.preventDefault();
                  pick();
                }}
                className={cn(
                  'block w-full rounded-xl border bg-muted/40 px-4 py-3 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                  !shown && 'cursor-pointer hover:bg-accent',
                  shown && isRight && 'border-emerald-500',
                  shown && !isRight && chose === k && 'border-destructive',
                  shown && !isRight && chose !== k && 'text-muted-foreground',
                )}
              >
                <span className="flex items-baseline gap-2">
                  <span className="font-medium">{String.fromCharCode(65 + k)}.</span>
                  {/* a $$…$$ option starts where the letter's text would, not in the middle of the box (!: katex.css is outside Tailwind's layers, so it wins otherwise) */}
                  <span className="min-w-0 flex-1 [&_.katex-display]:my-0! [&_.katex-display]:text-left! [&_.katex-display>.katex]:text-left!">
                    <Markdown text={o} />
                  </span>
                </span>
                {shown && (isRight || chose === k) && (
                  <span className={cn('mt-2 flex items-center gap-1.5 font-medium', isRight ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive')}>
                    {isRight ? <Check className="size-4" /> : <X className="size-4" />} {isRight ? 'Right answer' : 'Not quite'}
                  </span>
                )}
                {shown && why && (
                  <span className="mt-1 block">
                    <Markdown text={why} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {chose !== undefined && (
          <div className="space-y-3">
            {q.quote && <Source c={q} />}
            {onExplain && (
              <Button variant="outline" size="sm" onClick={() => onExplain(explainPrompt(q, chose))}>
                <Sparkles /> Explain
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 border-t pt-3">
        {q.hint && (
          <Button variant="ghost" size="sm" onClick={() => setHint(!hint)} aria-expanded={hint}>
            Hint <ChevronDown className={cn('transition-transform', hint && 'rotate-180')} />
          </Button>
        )}
        <span className="text-xs text-muted-foreground tabular-nums">
          {right}/{answered} right
        </span>
        <Button variant="outline" className="ml-auto rounded-full" disabled={at === 0} onClick={() => move(at - 1)}>
          Previous
        </Button>
        <Button className="rounded-full" onClick={() => (at === questions.length - 1 ? setDone(true) : move(at + 1))}>
          {at === questions.length - 1 ? 'Finish' : 'Next'}
        </Button>
      </div>
    </div>
  );
}

// What was ticked in one Studio output (key points remembered, study-guide sections learned), kept in this browser.
function useTicked(id: string) {
  const key = `studio-ticked:${id}`;
  const [ticked, setTicked] = useState<Set<number>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as number[]);
    } catch {
      return new Set();
    }
  });
  const store = (next: Set<number>) => {
    setTicked(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      // storage blocked (private window): kept until the dialog closes
    }
  };
  const toggle = (i: number, on = !ticked.has(i)) => {
    const next = new Set(ticked);
    if (on) next.add(i);
    else next.delete(i);
    store(next);
  };
  return { ticked, toggle, reset: () => store(new Set()) };
}

function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">
          {done}/{total} · {pct}%
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ExportBar({ title, markdown, children }: { title: string; markdown: () => string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => save(`${title}.md`, markdown(), 'text/markdown')}>
        <Download /> Markdown
      </Button>
      <OfficeButtons name={title} kinds={['docx', 'pdf']} markdown={markdown} />
      {children}
    </div>
  );
}

// A number in a circle; `strong` for the ones that matter most.
const Num = ({ n, strong, done }: { n: number; strong?: boolean; done?: boolean }) => (
  <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums', done ? 'bg-emerald-500 text-white' : strong ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
    {done ? <Check className="size-4" /> : n}
  </span>
);

// A heading without the "1." the AI often numbers it with, since the views number sections themselves.
const bare = (heading: string) => heading.replace(/^\d+[.)]\s+/, '');

// The passage a section rests on: folded away when it was found in the source, shown in full when it was not.
function Cite({ c }: { c: Cited }) {
  if (!c.verified) return <Source c={c} />;
  return (
    <details className="group text-xs text-muted-foreground">
      <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-foreground">
        <Quote className="size-3.5" /> {sourceLine(c)}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <p className="mt-1 border-l-2 pl-2 italic">“{c.quote}”</p>
    </details>
  );
}

const AskButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label={label} title={label} onClick={onClick}>
    <MessageCircleQuestion />
  </Button>
);

// Key points, most important first: the first three stand out; each can be ticked as remembered (kept in this browser),
// gone through one at a time, or asked about in the chat.
export function KeyPoints({ id, title, points, onAsk }: { id: string; title: string; points: (string | StudioPoint)[]; onAsk: (text: string) => void }) {
  const { ticked, toggle, reset } = useTicked(id);
  const [review, setReview] = useState<number | null>(null);

  if (review !== null) {
    const next = () => setReview(review < points.length - 1 ? review + 1 : null);
    const point = points[review];
    return (
      <div className="space-y-4">
        <Progress done={ticked.size} total={points.length} label="Remembered" />
        <div className="flex min-h-56 flex-col justify-center gap-4 rounded-2xl border bg-muted/30 p-6">
          <p className="text-xs font-medium text-muted-foreground">
            Point {review + 1} of {points.length}
            {review < 3 && ' · one of the most important'}
          </p>
          <div className="text-base leading-relaxed">
            <Markdown text={pointText(point)} />
          </div>
          {typeof point !== 'string' && <Cite c={point} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setReview(null)}>
            <X /> End review
          </Button>
          <Button variant="outline" size="sm" className="ml-auto rounded-full" disabled={review === 0} onClick={() => setReview(review - 1)}>
            <ArrowLeft /> Previous
          </Button>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => (toggle(review, false), next())}>
            <RotateCcw /> Still learning
          </Button>
          <Button size="sm" className="rounded-full" onClick={() => (toggle(review, true), next())}>
            <Check /> Got it
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ExportBar title={title} markdown={() => pointsMarkdown(title, points)}>
        <Button size="sm" className="ml-auto rounded-full" onClick={() => setReview(points.findIndex((_, i) => !ticked.has(i)) >= 0 ? points.findIndex((_, i) => !ticked.has(i)) : 0)}>
          <GraduationCap /> Review one by one
        </Button>
      </ExportBar>
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <Progress done={ticked.size} total={points.length} label="Remembered" />
        </div>
        {ticked.size > 0 && (
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw /> Reset
          </Button>
        )}
      </div>
      <ol className="space-y-2">
        {points.map((p, i) => (
          <li key={i} className={cn('flex items-start gap-3 rounded-xl border p-3 transition-opacity', i < 3 && 'border-primary/30 bg-primary/5', ticked.has(i) && 'opacity-60')}>
            <Num n={i + 1} strong={i < 3} done={ticked.has(i)} />
            <div className="min-w-0 flex-1 space-y-1.5 pt-0.5 text-sm">
              <Markdown text={pointText(p)} />
              {typeof p !== 'string' && <Cite c={p} />}
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn('shrink-0', ticked.has(i) ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}
              aria-pressed={ticked.has(i)}
              aria-label={`Remembered point ${i + 1}`}
              title={ticked.has(i) ? 'Remembered' : 'Mark as remembered'}
              onClick={() => toggle(i)}
            >
              {ticked.has(i) ? <CircleCheck /> : <Circle />}
            </Button>
            <AskButton label="Explain this in the chat" onClick={() => onAsk(pointPrompt(pointText(p)))} />
          </li>
        ))}
      </ol>
    </div>
  );
}

// Two panes that scroll apart once the dialog is wide enough: the parts on the left, the open one on the right; one
// column scrolled as a whole on a narrow one. Studio's dialog makes room for it (Studio.tsx: SPLIT).
function Split({ head, nav, label, children }: { head: ReactNode; nav: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 @2xl:min-h-0 @2xl:flex-1">
      <div className="space-y-3">{head}</div>
      <div className="grid gap-4 @2xl:min-h-0 @2xl:flex-1 @2xl:grid-cols-[16rem_minmax(0,1fr)] @2xl:grid-rows-[minmax(0,1fr)]">
        <nav aria-label={label} className="space-y-3 @2xl:overflow-y-auto @2xl:pr-1">
          {nav}
        </nav>
        {children}
      </div>
    </div>
  );
}

// The list of parts in a Split: a number (a tick once learned) and the heading; the open one is marked.
function PartList({ sections, at, onPick, done }: { sections: StudioSection[]; at: number; onPick: (i: number) => void; done?: Set<number> }) {
  return (
    <ol className="space-y-0.5">
      {sections.map((x, i) => (
        <li key={i}>
          <button
            type="button"
            aria-current={i === at ? 'step' : undefined}
            onClick={() => onPick(i)}
            className={cn('flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent/50', i === at && 'bg-accent font-medium')}
          >
            <Num n={i + 1} strong={i === at} done={done?.has(i)} />
            <span className="line-clamp-2 pt-1">{bare(x.heading)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

// A study guide's questions on a part: the answer stays folded until asked for.
function SelfCheck({ checks }: { checks: StudioCheck[] }) {
  return (
    <section className="space-y-2 border-t pt-3">
      <h4 className="text-sm font-medium">Test yourself</h4>
      {checks.map((c, i) => (
        <div key={i} className="space-y-1.5 rounded-lg border bg-muted/30 p-3 text-sm">
          <Markdown text={c.question} />
          <details className="group">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              Show answer <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-1.5 border-l-2 pl-2">
              <Markdown text={c.answer} />
            </div>
          </details>
        </div>
      ))}
    </section>
  );
}

// The open part of a Split, scrolled on its own; `key` it by the part so a new one starts at the top.
function PartPane({ s, n, total, actions }: { s: StudioSection; n: number; total: number; actions: ReactNode }) {
  return (
    <article className="flex min-w-0 flex-col rounded-xl border @2xl:min-h-0">
      <div className="space-y-3 p-4 @2xl:min-h-0 @2xl:flex-1 @2xl:overflow-y-auto">
        <p className="text-xs font-medium text-muted-foreground">
          Part {n} of {total}
        </p>
        <h3 className="text-lg font-semibold">{bare(s.heading)}</h3>
        <div className="text-sm">
          <Markdown text={s.body} />
        </div>
        {s.attachment_id && <SourcePictures id={s.attachment_id} start={s.start ?? 0} length={s.length ?? 0} name={s.source} />}
        {!!s.checks?.length && <SelfCheck checks={s.checks} />}
        <Cite c={s} />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">{actions}</div>
    </article>
  );
}

// A summary read one part at a time: how long it is and its parts on the left, the open part on the right.
export function SummaryView({ title, sections, onAsk }: { title: string; sections: StudioSection[]; onAsk: (text: string) => void }) {
  const [at, setAt] = useState(0);
  const s = sections[at];
  const words = sections.reduce((n, x) => n + x.body.split(/\s+/).length, 0);
  const sources = new Set(sections.map((x) => x.source)).size;
  const facts: [string, LucideIcon][] = [
    [`${Math.max(1, Math.round(words / 200))} min to read`, Clock],
    [`${sections.length} ${sections.length === 1 ? 'part' : 'parts'}`, ListOrdered],
    [`${sources} ${sources === 1 ? 'source' : 'sources'}`, BookOpen],
  ];
  return (
    <Split
      label="Parts"
      head={
        <>
          <ExportBar title={title} markdown={() => reportMarkdown(title, sections)} />
        </>
      }
      nav={
        <>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {facts.map(([text, Icon]) => (
              <span key={text} className="flex items-center gap-1">
                <Icon className="size-3.5" /> {text}
              </span>
            ))}
          </div>
          <PartList sections={sections} at={at} onPick={setAt} />
        </>
      }
    >
      <PartPane
        key={at}
        s={s}
        n={at + 1}
        total={sections.length}
        actions={
          <>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => onAsk(sectionPrompt(bare(s.heading)))}>
              <MessageCircleQuestion /> Ask about this
            </Button>
            <Button variant="outline" size="sm" className="ml-auto rounded-full" disabled={at === 0} onClick={() => setAt(at - 1)}>
              <ArrowLeft /> Previous
            </Button>
            <Button size="sm" className="rounded-full" disabled={at === sections.length - 1} onClick={() => setAt(at + 1)}>
              Next <ArrowRight />
            </Button>
          </>
        }
      />
    </Split>
  );
}

// A FAQ as questions that open on a click, with a search over questions and answers (a search opens every match).
export function Faq({ title, sections, onAsk }: { title: string; sections: StudioSection[]; onAsk: (text: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<number>>(() => new Set([0]));
  const uid = useId();
  const needle = q.trim().toLowerCase();
  const shown = sections.map((s, i) => [s, i] as const).filter(([s]) => !needle || `${s.heading} ${s.body}`.toLowerCase().includes(needle));
  const isOpen = (i: number) => !!needle || open.has(i);
  const allOpen = shown.every(([, i]) => isOpen(i));
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  return (
    <div className="space-y-4">
      <ExportBar title={title} markdown={() => reportMarkdown(title, sections)} />
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${sections.length} questions…`} className="rounded-full pl-9" aria-label="Search the questions" />
        </div>
        {!needle && (
          <Button variant="outline" size="sm" onClick={() => setOpen(allOpen ? new Set() : new Set(sections.map((_, i) => i)))}>
            {allOpen ? 'Collapse all' : 'Expand all'}
          </Button>
        )}
      </div>
      <div className="divide-y overflow-hidden rounded-xl border">
        {shown.map(([s, i]) => (
          <div key={i}>
            <h3>
              <button
                type="button"
                aria-expanded={isOpen(i)}
                aria-controls={`${uid}-${i}`}
                onClick={() => toggle(i)}
                className={cn('flex w-full items-start gap-3 px-4 py-3 text-left text-sm font-medium transition-colors hover:bg-accent/40', isOpen(i) && 'bg-muted/40')}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary">Q</span>
                <Rich text={s.heading} className="flex-1 pt-0.5" />
                <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', isOpen(i) && 'rotate-180')} />
              </button>
            </h3>
            {isOpen(i) && (
              <div id={`${uid}-${i}`} className="space-y-2 px-4 pt-1 pb-4 pl-13 text-sm">
                <Markdown text={s.body} />
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <Cite c={s} />
                  </div>
                  <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground" onClick={() => onAsk(sectionPrompt(s.heading))}>
                    <MessageCircleQuestion /> Ask more
                  </Button>
                </div>
              </div>
            )}
          </div>
        ))}
        {!shown.length && <p className="px-4 py-6 text-center text-sm text-muted-foreground">No question matches “{q.trim()}”.</p>}
      </div>
    </div>
  );
}

// A study guide learned one part at a time: the parts on the left with what was learned (kept in this browser), the
// open part on the right with "got it" to move on and a quiz on it in the chat.
export function StudyGuide({ id, title, sections, onAsk }: { id: string; title: string; sections: StudioSection[]; onAsk: (text: string) => void }) {
  const { ticked, toggle, reset } = useTicked(id);
  const [at, setAt] = useState(() => Math.max(0, sections.findIndex((_, i) => !ticked.has(i))));
  const s = sections[at];
  const last = at === sections.length - 1;
  return (
    <Split
      label="Parts"
      head={
        <ExportBar title={title} markdown={() => reportMarkdown(title, sections)} />
      }
      nav={
        <>
          <Progress done={ticked.size} total={sections.length} label="Learned" />
          {/* by the progress, not under a long list: back to part 1 with nothing learned */}
          <Button variant="outline" size="sm" className="w-fit rounded-full" disabled={!ticked.size && at === 0} onClick={() => (reset(), setAt(0))}>
            <RotateCcw /> Start over
          </Button>
          {ticked.size === sections.length && (
            <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
              <CircleCheck className="size-3.5 shrink-0" /> All learned. Quiz yourself to be sure.
            </p>
          )}
          <PartList sections={sections} at={at} onPick={setAt} done={ticked} />
        </>
      }
    >
      <PartPane
        key={at}
        s={s}
        n={at + 1}
        total={sections.length}
        actions={
          <>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => onAsk(quizPrompt(bare(s.heading)))}>
              <CircleHelp /> Quiz me in the chat
            </Button>
            <Button variant="outline" size="sm" className="ml-auto rounded-full" disabled={at === 0} onClick={() => setAt(at - 1)}>
              <ArrowLeft /> Previous
            </Button>
            {ticked.has(at) && last ? (
              <Button size="sm" className="rounded-full" onClick={() => toggle(at, false)}>
                <RotateCcw /> Not learned yet
              </Button>
            ) : (
              <Button size="sm" className="rounded-full" onClick={() => (toggle(at, true), !last && setAt(at + 1))}>
                <Check /> Got it{!last && <ArrowRight />}
              </Button>
            )}
          </>
        }
      />
    </Split>
  );
}

// A table the AI extracted from the sources: searchable and sortable, as a table, as cards or (with a column of numbers)
// as a chart; a click on a row shows the passage it came from. Saved as CSV, Excel, Word or PDF.
export function DataTable({ title, columns, rows }: { title: string; columns: string[]; rows: StudioRow[] }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: number; dir: 1 | -1 } | null>(null);
  const [view, setView] = useState<'table' | 'cards' | 'chart'>('table');
  const [openRow, setOpenRow] = useState<StudioRow | null>(null);
  const table = () => [[...columns, 'Source', 'Page'], ...rows.map((r) => [...r.cells, r.source, r.page ? String(r.page) : ''])];
  // a column of numbers sorts by number and can be charted against the first column
  const numeric = useMemo(() => columns.map((_, k) => rows.some((r) => r.cells[k]) && rows.every((r) => !r.cells[k] || numOf(r.cells[k]) !== null)), [columns, rows]);
  const charted = numeric.flatMap((n, k) => (n && k > 0 ? [k] : []));
  const [chartPick, setChartPick] = useState<number | null>(null);
  const chartCol = chartPick ?? charted[0];
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle ? rows.filter((r) => r.cells.some((c) => c.toLowerCase().includes(needle))) : rows;
    if (!sort) return list;
    const { k, dir } = sort;
    return [...list].sort((a, b) => dir * (numeric[k] ? (numOf(a.cells[k]) ?? -Infinity) - (numOf(b.cells[k]) ?? -Infinity) : a.cells[k].localeCompare(b.cells[k])));
  }, [rows, q, sort, numeric]);
  const views: ['table' | 'cards' | 'chart', string, LucideIcon][] = [
    ['table', 'Table', Table2],
    ['cards', 'Cards', LayoutGrid],
  ];
  if (charted.length) views.push(['chart', 'Chart', BarChart3]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => downloadCsv(title, table())}>
          <Download /> CSV
        </Button>
        <OfficeButtons name={title} kinds={['xlsx', 'docx', 'pdf']} markdown={() => `# ${title}\n\n${mdTable(table())}`} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${rows.length} rows…`} className="rounded-full pl-9" aria-label="Search the rows" />
        </div>
        <div role="radiogroup" aria-label="View" className="flex rounded-full border p-0.5">
          {views.map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors', view === v ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}
            >
              <Icon className="size-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>
      {q && (
        <p className="text-xs text-muted-foreground">
          {shown.length} of {rows.length} rows
        </p>
      )}

      {view === 'chart' && charted.length ? (
        <div className="@container space-y-3 rounded-xl border p-4">
          {/* one column at a time: columns of numbers rarely share a scale (a count beside a year) */}
          {charted.length > 1 && (
            <div role="radiogroup" aria-label="Column to chart" className="flex flex-wrap gap-1.5">
              {charted.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={chartCol === k}
                  onClick={() => setChartPick(k)}
                  className={cn('rounded-full border px-3 py-1 text-xs transition-colors hover:bg-accent', chartCol === k && 'border-foreground bg-foreground text-background hover:bg-foreground/90')}
                >
                  {columns[k]}
                </button>
              ))}
            </div>
          )}
          {/* shortcut: the first 40 rows only, as more bars do not fit; a search narrows what is charted */}
          <Chart type="chart" kind="bar" labels={shown.slice(0, 40).map((r) => r.cells[0])} series={[{ name: columns[chartCol], values: shown.slice(0, 40).map((r) => numOf(r.cells[chartCol]) ?? 0) }]} />
        </div>
      ) : view === 'cards' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.map((r, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-xl border p-4">
              <p className="font-medium">
                <Rich text={r.cells[0]} />
              </p>
              <dl className="space-y-1.5 text-sm">
                {columns.slice(1).map((c, k) => (
                  <div key={k}>
                    <dt className="text-xs text-muted-foreground">{c}</dt>
                    <dd>{r.cells[k + 1] ? <Rich text={r.cells[k + 1]} /> : '—'}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-auto border-t pt-2">
                <Cite c={r} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/60">
              <tr>
                {columns.map((c, k) => {
                  const Arrow = sort?.k !== k ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
                  return (
                    <th key={k} className={cn('px-3 py-2 font-medium', numeric[k] && 'text-right')} aria-sort={sort?.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                      <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort(sort?.k !== k ? { k, dir: 1 } : sort.dir === 1 ? { k, dir: -1 } : null)}>
                        {c}
                        <Arrow className={cn('size-3.5', sort?.k !== k && 'opacity-40')} />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <Fragment key={i}>
                  {/* the source shows under the row when it is clicked (Enter or Space too); a row whose passage was not found is marked */}
                  <tr
                    tabIndex={0}
                    aria-expanded={openRow === r}
                    title={r.verified ? sourceLine(r) : `${sourceLine(r)}: check it against the source`}
                    className={cn('cursor-pointer border-t align-top transition-colors outline-none hover:bg-accent/40 focus-visible:bg-accent/40', openRow === r && 'bg-muted/40')}
                    onClick={() => setOpenRow(openRow === r ? null : r)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpenRow(openRow === r ? null : r))}
                  >
                    {r.cells.map((c, k) => (
                      <td key={k} className={cn('px-3 py-2', numeric[k] && 'text-right tabular-nums')}>
                        {k === 0 && !r.verified && <AlertTriangle className="mr-1.5 inline size-3.5 -translate-y-px text-amber-600 dark:text-amber-400" aria-label="Source not verified" />}
                        {c ? <Rich text={c} /> : '—'}
                      </td>
                    ))}
                  </tr>
                  {openRow === r && (
                    <tr className="bg-muted/40">
                      <td colSpan={columns.length} className="px-3 pb-3">
                        <Source c={r} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!shown.length && <p className="text-center text-sm text-muted-foreground">No row matches “{q.trim()}”.</p>}
      {view === 'table' && shown.length > 0 && <p className="text-xs text-muted-foreground">Click a row to see the passage it was taken from. ⚠ marks a row whose passage was not found in the source: check it before trusting it.</p>}
    </div>
  );
}
