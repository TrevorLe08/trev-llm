import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Ban,
  BookOpen,
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleHelp,
  Clock,
  Download,
  GraduationCap,
  Keyboard,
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
import { csv, downloadBlob, downloadOffice, explainPrompt, isRight, mdTable, pointPrompt, pointText, pointsMarkdown, quizPrompt, reportMarkdown, resultsPrompt, rightPick, savedQuiz, sectionPrompt, shuffle, sourceLine, toRetry, type QuizPick } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ask } from '@/components/layout/AskDialog.tsx';
import { SourcePictures } from '@/components/chat/Citations.tsx';
import Markdown from '@/components/chat/Markdown.tsx';
import Chart from '@/components/ui-intelligent/Chart.tsx';
import { Rich, Tex } from '@/components/ui-intelligent/Tex.tsx';
import { numOf } from '@/components/ui-intelligent/parse.ts';

// Flashcards and quizzes made by Studio. Every card and question carries the passage it came from; the server looked
// that passage up in the source (verified, page). One that is not there is shown as such: check it before trusting it.

export function Source({ c, picture }: { c: Cited; picture?: boolean }) {
  return (
    <div className={cn('rounded-md border px-2.5 py-1.5 text-xs', c.verified ? 'text-muted-foreground' : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400')}>
      <p className="flex items-center gap-1.5 font-medium">
        {!c.verified && <AlertTriangle className="size-3.5 shrink-0" />}
        {c.verified ? `${c.source}${c.page ? `, page ${c.page}` : ''}` : picture ? `Read from the table or figure on page ${c.page} of ${c.source}, not from its text: check it there.` : `Not verified: this passage was not found in ${c.source}. Check it against the source.`}
      </p>
      {c.quote && <p className="mt-0.5 italic">“{c.quote}”</p>}
    </div>
  );
}

// Shown in Studio's header (Studio.tsx: Warnings); each such item is marked where it is.
export const unverified = (items: Cited[]) => items.filter((i) => !i.verified).length;

const save = (name: string, text: string, type: string) => downloadBlob(name, new Blob([text], { type: `${type};charset=utf-8` }));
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
// right or wrong; Explain asks the notebook's chat about it. After the last one, the score. A multi question is ticked
// then checked; a cloze one is filled with its pieces (a piece goes to the first empty blank, a filled blank empties on
// a click), then checked; a match one is joined with lines (MatchBoard), then checked. Keys, while the focus is in it:
// 1-9 or A-F pick an option, Enter checks or goes on, left/right arrows move. The end screen lists the questions (a click
// goes back to one), retries only the wrong and skipped ones, or starts over in a new order.
// `onResults`: shown in a chat (StudioInChat), the end screen can send the results there. `autoFocus`: the keys work at
// once (the Studio dialog; not in a chat, where it would take the focus from the chat box).
export function Quiz({ id, questions, onExplain, onResults, autoFocus = false }: { id: string; questions: StudioQuestion[]; onExplain?: (text: string) => void; onResults?: (text: string) => void; autoFocus?: boolean }) {
  const key = `studio-quiz:${id}`;
  const [saved] = useState(() => savedQuiz(key, questions.length));
  const [order, setOrder] = useState(saved.order); // the questions being taken, as indexes; `at` is a place in it
  const [at, setAt] = useState(saved.at);
  const [picked, setPicked] = useState(saved.picked); // by question index
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) box.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  const [hint, setHint] = useState(false);
  const [done, setDone] = useState(saved.done);
  const [draft, setDraft] = useState<(number | undefined)[]>([]); // multi: the options ticked; cloze: the piece in each blank; match: the option of each left item
  // a cloze piece dropped on a blank takes it (the piece there goes back); dropped anywhere else it goes back to the pieces
  const [drag, grab] = usePieceDrag((k, b) => setDraft((d) => (b === null ? d.map((x) => (x === k ? undefined : x)) : Object.assign(d.map((x) => (x === k ? undefined : x)), { [b]: k }))));
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ at, picked, done, order }));
    } catch {
      // private mode: not remembered
    }
  }, [key, at, picked, done, order]);
  const qi = order[at];
  const q = questions[qi];
  const type = q.type ?? 'single';
  const chose = picked[qi];
  const shown = chose !== undefined;
  const right = order.filter((i) => isRight(questions[i], picked[i])).length;
  const answered = order.filter((i) => picked[i] !== undefined).length;
  const move = (i: number) => {
    setAt(i);
    setHint(false);
    setDraft([]);
  };
  const last = at === order.length - 1;
  const next = () => (last ? setDone(true) : move(at + 1));
  const answer = (p: QuizPick) => setPicked((all) => Object.assign([...all], { [qi]: p }));
  const correct = rightPick(q);
  const mine = shown ? (typeof chose === 'number' ? [chose] : chose) : draft;
  // a cloze question opens with its instruction on a line of its own (studio.ts TYPE_ASK), older ones without one
  const cut = type === 'cloze' ? q.question.indexOf('\n') : -1;
  const lead = cut > 0 ? q.question.slice(0, cut).trim() : '';
  const blanks = q.question.slice(cut + 1).split(/_{3,}/);
  const pick = (k: number) => {
    if (shown || type === 'cloze' || type === 'match') return;
    if (type === 'single') answer(k);
    else setDraft((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k]));
  };
  const canCheck = type === 'multi' ? draft.length > 0 : draft.filter((x) => x !== undefined).length >= (type === 'match' ? (q.left?.length ?? 0) : blanks.length - 1);
  const check = () => answer(type === 'multi' ? [...(draft as number[])].sort((a, b) => a - b) : (draft as number[]));
  const onKeys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || t.closest('input, textarea, [contenteditable="true"]')) return;
    const k = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : /^[a-f]$/i.test(e.key) ? e.key.toLowerCase().charCodeAt(0) - 97 : -1;
    if (k >= 0 && k < q.options.length && (type === 'single' || type === 'multi')) pick(k);
    // Enter on a button or an option already does what that one does
    else if (e.key === 'Enter' && !t.closest('button, a, [role="button"], [role="checkbox"], [role="radio"]')) {
      if (shown) next();
      else if (type !== 'single' && canCheck) check();
      else return;
    } else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft' && at > 0) move(at - 1);
    else return;
    e.preventDefault();
  };

  if (done) {
    const retry = toRetry(questions, picked, order);
    return (
      <div className="space-y-5">
        <Score right={right} total={order.length} lines={[['Right', right, 'text-emerald-600 dark:text-emerald-400'], ['Wrong', answered - right, 'text-destructive'], ['Skipped', order.length - answered]]} />
        {/* each question by its number: green right, red wrong, plain skipped; a click goes back to it */}
        <div className="flex flex-wrap justify-center gap-1.5" aria-label="Questions">
          {order.map((i, k) => {
            const p = picked[i];
            const ok = p === undefined ? null : isRight(questions[i], p);
            return (
              <button
                key={i}
                type="button"
                onClick={() => (setDone(false), move(k))}
                title={ok === null ? 'Skipped' : ok ? 'Right' : 'Wrong'}
                aria-label={`Question ${k + 1}: ${ok === null ? 'skipped' : ok ? 'right' : 'wrong'}`}
                className={cn(
                  'flex size-9 cursor-pointer items-center justify-center rounded-lg border text-sm font-medium tabular-nums transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                  ok === true && 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                  ok === false && 'border-destructive bg-destructive/10 text-destructive',
                )}
              >
                {k + 1}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {retry.length > 0 && (
            <Button onClick={() => (setPicked((all) => all.map((p, i) => (retry.includes(i) ? undefined : p))), setOrder(retry), setDone(false), move(0))}>
              <RotateCcw /> Retry the {retry.length} I missed
            </Button>
          )}
          <Button variant="outline" onClick={() => (setPicked([]), setOrder(shuffle(questions.map((_, i) => i))), setDone(false), move(0))}>
            <Shuffle /> Start over, new order
          </Button>
          {onResults && (
            <Button variant="outline" onClick={() => onResults(resultsPrompt(order.map((i) => questions[i]), order.map((i) => picked[i])))}>
              <Send /> Send my results to the chat
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div ref={box} tabIndex={-1} onKeyDown={onKeys} className="flex h-full flex-col outline-none">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <p className="text-xs text-muted-foreground tabular-nums">
          {at + 1}/{order.length}
          {order.length < questions.length && ' · retrying the missed ones'}
          {type === 'multi' && ` · Tick every right answer (${correct.length})`}
          {type === 'cloze' && ' · Drag the pieces below into the blanks, or click them'}
          {type === 'match' && ' · Join each item on the left to its partner: drag a line, or click one then the other'}
        </p>
        {type === 'cloze' && lead && (
          <p className="text-sm font-semibold">
            <Tex text={lead} />
          </p>
        )}
        {type === 'cloze' ? (
          <p className="text-base leading-10 font-medium">
            {blanks.map((text, b) => (
              <Fragment key={b}>
                <Tex text={text} />
                {b < blanks.length - 1 && (
                  <Blank
                    piece={mine[b] === undefined ? undefined : q.options[mine[b]!]}
                    state={!shown ? undefined : mine[b] === correct[b] ? 'right' : correct.includes(mine[b]!) ? 'misplaced' : 'wrong'}
                    rightPiece={q.options[correct[b]]}
                    label={`Blank ${b + 1}`}
                    onClick={() => !shown && setDraft((d) => Object.assign([...d], { [b]: undefined }))}
                    blank={b}
                    dragging={drag !== null && drag.k === mine[b]}
                    over={drag?.over === b}
                    onGrab={shown || mine[b] === undefined ? undefined : (e) => grab(e, mine[b]!)}
                  />
                )}
              </Fragment>
            ))}
          </p>
        ) : (
          <div className="text-base font-medium">
            <Markdown text={q.question} />
          </div>
        )}
        {hint && q.hint && <p className="rounded-lg bg-muted px-3 py-2 text-sm">{q.hint}</p>}
        {type === 'cloze' && !shown && (
          <div className="flex min-h-10 flex-wrap gap-2" aria-label="Pieces">
            {q.options.map((o, k) =>
              draft.includes(k) ? null : (
                <button
                  key={k}
                  type="button"
                  onPointerDown={(e) => grab(e, k)}
                  onClick={() => {
                    const empty = Array.from({ length: blanks.length - 1 }, (_, b) => b).find((b) => draft[b] === undefined);
                    if (empty !== undefined) setDraft((d) => Object.assign([...d], { [empty]: k }));
                  }}
                  className={cn(
                    'cursor-grab touch-none rounded-full border bg-muted/40 px-3.5 py-1.5 text-sm select-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                    drag?.k === k && 'opacity-0', // it is in the hand
                  )}
                >
                  <Tex text={o} />
                </button>
              ),
            )}
          </div>
        )}
        {drag && <HeldPiece drag={drag} text={q.options[drag.k]} />}
        {type === 'match' && <MatchBoard key={qi} left={q.left ?? []} options={q.options} pairs={mine} correct={correct} shown={shown} onChange={setDraft} />}
        {type !== 'match' && (type !== 'cloze' || shown) && (
          <div className="space-y-2">
            {q.options.map((o, k) => {
              const on = mine.includes(k);
              const ok = correct.includes(k);
              // single: the right one is shown as such; multi: a right one not ticked was missed
              // cloze, only the pieces put in a blank are coloured: right there, in another blank's place, or fitting none;
              // one left out only says where it goes
              const [at, goes] = [mine.indexOf(k), correct.indexOf(k)];
              const status = !shown
                ? null
                : type === 'cloze'
                  ? at < 0 ? (goes < 0 ? 'decoy' : 'unused') : at === goes ? 'right' : goes < 0 ? 'wrong' : 'misplaced'
                  : ok && on ? 'right' : on ? 'wrong' : ok ? (type === 'multi' ? 'missed' : 'right') : null;
              const said = {
                right: type === 'cloze' ? `You put it in blank ${at + 1}: right` : 'Right answer',
                wrong: type === 'cloze' ? `You put it in blank ${at + 1}, but it fits no blank` : 'Not quite',
                missed: 'Missed: this one is right too',
                misplaced: `You put it in blank ${at + 1}, but it goes in blank ${goes + 1}`,
                unused: `Not used, but it goes in blank ${goes + 1}`,
                decoy: 'Not used, rightly: it fits no blank',
              };
              const why = q.reasons?.[k] || (ok && type === 'single' ? q.explanation : '');
              // not a <button>: an option may hold a code block, whose Copy button cannot sit inside one
              return (
                <div
                  key={k}
                  role={type === 'multi' ? 'checkbox' : 'button'}
                  aria-checked={type === 'multi' ? on : undefined}
                  tabIndex={shown || type === 'cloze' ? -1 : 0}
                  aria-disabled={shown}
                  onClick={(e) => !(e.target as HTMLElement).closest('button, a') && pick(k)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                    e.preventDefault();
                    pick(k);
                  }}
                  className={cn(
                    'block w-full rounded-xl border bg-muted/40 px-4 py-3 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                    !shown && type !== 'cloze' && 'cursor-pointer hover:bg-accent',
                    !shown && on && 'border-primary bg-primary/10',
                    status === 'right' && 'border-emerald-500',
                    status === 'wrong' && 'border-destructive',
                    (status === 'missed' || status === 'misplaced') && 'border-amber-500',
                    shown && !status && 'text-muted-foreground',
                  )}
                >
                  <span className="flex items-baseline gap-2">
                    {type === 'multi' ? (
                      // a box to tick, not a letter: several may be right
                      <span className={cn('flex size-4 shrink-0 translate-y-0.5 items-center justify-center self-start rounded border-2 border-muted-foreground/60', on && 'border-primary bg-primary text-primary-foreground')}>
                        {on && <Check className="size-3" strokeWidth={3} />}
                      </span>
                    ) : (
                      <span className="font-medium">{String.fromCharCode(65 + k)}.</span>
                    )}
                    {/* a $$…$$ option starts where the letter's text would, not in the middle of the box (!: katex.css is outside Tailwind's layers, so it wins otherwise) */}
                    <span className="min-w-0 flex-1 [&_.katex-display]:my-0! [&_.katex-display]:text-left! [&_.katex-display>.katex]:text-left!">
                      <Markdown text={o} />
                    </span>
                  </span>
                  {status && (
                    <span
                      className={cn(
                        'mt-2 flex items-center gap-1.5 font-medium',
                        status === 'right' ? 'text-emerald-600 dark:text-emerald-400' : status === 'wrong' ? 'text-destructive' : status === 'unused' || status === 'decoy' ? 'text-muted-foreground' : 'text-amber-600 dark:text-amber-400',
                      )}
                    >
                      {status === 'right' ? <Check className="size-4" /> : status === 'wrong' ? <X className="size-4" /> : status === 'misplaced' ? <ArrowLeftRight className="size-4" /> : status === 'unused' ? <ArrowRight className="size-4" /> : status === 'decoy' ? <Ban className="size-4" /> : <AlertTriangle className="size-4" />}{' '}
                      {said[status]}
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
        )}
        {!shown && type !== 'single' && (
          <Button className="rounded-full" disabled={!canCheck} onClick={check}>
            Check
          </Button>
        )}
        {shown && (
          <div className="space-y-3">
            {type !== 'single' && <p className="text-sm">{q.explanation}</p>}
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
        <span className="hidden text-muted-foreground sm:inline" title="Keys: 1-9 or A-F pick an answer · Enter checks or goes on · ← → move" aria-label="Keys: 1 to 9 or A to F pick an answer, Enter checks or goes on, arrows move">
          <Keyboard className="size-4" />
        </span>
        <Button variant="outline" className="ml-auto rounded-full" disabled={at === 0} onClick={() => move(at - 1)}>
          Previous
        </Button>
        <Button className="rounded-full" onClick={next}>
          {last ? 'Finish' : 'Next'}
        </Button>
      </div>
    </div>
  );
}

// Stops the click a mouse drag ends with (on the element under both its press and its release). Only that one: the
// next press ends it, so a drag that made no click cannot eat the next real one (a background tab's timers lag).
function swallowDragClick() {
  const swallow = (c: MouseEvent) => c.stopPropagation();
  const stop = () => window.removeEventListener('click', swallow, true);
  window.addEventListener('click', swallow, { capture: true, once: true });
  window.addEventListener('pointerdown', stop, { capture: true, once: true });
  setTimeout(stop);
}

type PieceDrag = { k: number; x: number; y: number; dx: number; dy: number; over: number | null };

// Drags a cloze piece with the pointer (mouse, pen or finger): the piece itself follows it, and where it is let go it
// lands on the blank under it ([data-blank]), or on nothing (null). A press that does not move stays a click.
function usePieceDrag(drop: (k: number, blank: number | null) => void) {
  const [drag, setDrag] = useState<PieceDrag | null>(null);
  const grab = (e: PointerEvent<HTMLElement>, k: number) => {
    if (e.button !== 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const [x0, y0] = [e.clientX, e.clientY];
    let moved = false;
    const blankAt = (x: number, y: number) => {
      const b = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-blank]')?.dataset.blank;
      return b === undefined ? null : Number(b);
    };
    const move = (ev: globalThis.PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      moved = true;
      document.documentElement.classList.add('holding-piece'); // index.css: the grabbing hand everywhere
      setDrag({ k, x: ev.clientX, y: ev.clientY, dx: x0 - box.left, dy: y0 - box.top, over: blankAt(ev.clientX, ev.clientY) });
    };
    const up = (ev: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!moved) return;
      document.documentElement.classList.remove('holding-piece');
      setDrag(null);
      if (ev.type === 'pointerup') drop(k, blankAt(ev.clientX, ev.clientY));
      swallowDragClick(); // it must not also put the piece in or take it out
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  return [drag, grab] as const;
}

// The piece in the hand, over everything (a portal: the dialog's transform would move a fixed element).
function HeldPiece({ drag, text }: { drag: PieceDrag; text: string }) {
  return createPortal(
    <div
      className="pointer-events-none fixed z-[100] scale-105 rounded-full border border-primary bg-card px-3.5 py-1.5 text-sm shadow-lg"
      style={{ left: drag.x - drag.dx, top: drag.y - drag.dy }}
    >
      <Tex text={text} />
    </div>,
    document.body,
  );
}

// A blank of a cloze question: empty, or the piece put in it (a click takes it out, or drag it to another blank or
// away). `over`: a piece is held over it. Checked: green when right; when not, amber if its piece belongs in another
// blank, red if it fits none, either one with an arrow to the right piece.
function Blank({ piece: put, state, rightPiece, label, onClick, blank, dragging, over, onGrab }: { piece?: string; state?: 'right' | 'misplaced' | 'wrong'; rightPiece: string; label: string; onClick: () => void; blank: number; dragging: boolean; over: boolean; onGrab?: (e: PointerEvent<HTMLElement>) => void }) {
  const piece = dragging ? undefined : put; // its piece is in the hand
  return (
    // one piece of the line: a wrong blank and the arrow to its right piece never part at a line end
    <span className="inline-flex items-center align-middle">
      <button
        type="button"
        data-blank={blank}
        onClick={onClick}
        onPointerDown={onGrab}
        disabled={!!state || piece === undefined}
        aria-label={piece === undefined ? `${label}, empty` : `${label}: ${piece}${state ? '' : ', click to take it out'}`}
        className={cn(
          'mx-1 inline-flex min-w-20 items-center justify-center rounded-full border-2 border-dashed px-3 align-middle text-sm leading-7 font-normal transition-colors select-none',
          piece !== undefined && 'border-solid bg-primary/10 enabled:hover:bg-accent',
          onGrab && 'cursor-grab touch-none',
          over && 'border-primary bg-primary/20',
          state && 'gap-1 pl-2',
          state === 'right' && 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
          state === 'misplaced' && 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300 [&>span]:line-through',
          state === 'wrong' && 'border-destructive bg-destructive/10 text-destructive [&>span]:line-through',
        )}
      >
        {state === 'right' && <Check className="size-3.5 shrink-0" strokeWidth={3} />}
        {state === 'misplaced' && <ArrowLeftRight className="size-3.5 shrink-0" strokeWidth={3} />}
        {state === 'wrong' && <X className="size-3.5 shrink-0" strokeWidth={3} />}
        {piece === undefined ? ' ' : <span><Tex text={piece} /></span>}
      </button>
      {/* a wrong blank: an arrow to the piece that goes there, drawn apart from a right answer (dashed, no tick) */}
      {(state === 'wrong' || state === 'misplaced') && (
        <span className="mr-1 inline-flex items-center gap-1 align-middle" aria-label={`should be ${rightPiece}`}>
          <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="inline-flex items-center rounded-full border-2 border-dashed border-emerald-500 px-3 text-sm leading-7 font-normal text-emerald-700 dark:text-emerald-300">
            <Tex text={rightPiece} />
          </span>
        </span>
      )}
    </span>
  );
}

type Pt = { x: number; y: number };
type End = { side: 'l' | 'r'; i: number };
// one colour per pair of a match question (the left item's), up to 8; no green or red, which mean right and wrong
const PAIR_COLORS = ['#60a5fa', '#fb923c', '#a78bfa', '#facc15', '#f472b6', '#22d3ee', '#a3e635', '#e879f9']; // hues far apart, next ones unalike
const tint = (c: string | undefined) => (c ? { borderColor: c, backgroundColor: `${c}1f` } : undefined);

// A match question: the left items in order, their partners on the right (shuffled on the server), joined by lines.
// A line is drawn by dragging from an item to one in the other column, or by clicking one then the other; joining an
// item again moves its line, and clicking a joined item takes its line off and picks it. While answering, each pair has
// its own colour (PAIR_COLORS). Checked, it shows one of two views, never both at once: the person's lines (right ones
// green with a tick, wrong ones red with a cross) or the right matches, each pair in its colour.
function MatchBoard({ left, options, pairs, correct, shown, onChange }: { left: string[]; options: string[]; pairs: (number | undefined)[]; correct: number[]; shown: boolean; onChange: (pairs: (number | undefined)[]) => void }) {
  const board = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<{ l: Pt[]; r: Pt[] }>({ l: [], r: [] }); // where each item's line starts, in the board
  const [sel, setSel] = useState<End | null>(null);
  const [pull, setPull] = useState<(End & Pt) | null>(null); // a line being dragged to the pointer
  const [view, setView] = useState<'mine' | 'right'>('mine');
  const showRight = shown && view === 'right'; // the right matches are drawn instead of the person's
  const allRight = left.every((_, i) => pairs[i] === correct[i]);
  useLayoutEffect(() => {
    const el = board.current!;
    const measure = () => {
      const b = el.getBoundingClientRect();
      const at = (side: End['side']) =>
        [...el.querySelectorAll<HTMLElement>(`[data-side="${side}"]`)].map((n) => {
          const r = n.getBoundingClientRect();
          return { x: (side === 'l' ? r.right : r.left) - b.left, y: r.top + r.height / 2 - b.top };
        });
      setGeo({ l: at('l'), r: at('r') });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [left, options]);

  const joinedTo = (e: End) => (e.side === 'l' ? pairs[e.i] : pairs.indexOf(e.i));
  const join = (a: End, b: End) => {
    const [l, r] = a.side === 'l' ? [a.i, b.i] : [b.i, a.i];
    onChange(Object.assign(pairs.map((x) => (x === r ? undefined : x)), { [l]: r }));
    setSel(null);
  };
  const unjoin = (e: End) => onChange(e.side === 'l' ? Object.assign([...pairs], { [e.i]: undefined }) : pairs.map((x) => (x === e.i ? undefined : x)));
  const click = (e: End) => {
    if (sel && sel.side !== e.side) return join(sel, e);
    if (sel && sel.i === e.i) return setSel(null);
    const j = joinedTo(e);
    if (j !== undefined && j >= 0) unjoin(e);
    setSel(e);
  };
  // a press that moves draws a line to the pointer; let go on an item of the other column to join them
  const press = (ev: PointerEvent<HTMLElement>, e: End) => {
    if (ev.button !== 0 || shown) return;
    const [x0, y0] = [ev.clientX, ev.clientY];
    let moved = false;
    const here = (p: globalThis.PointerEvent) => {
      const b = board.current!.getBoundingClientRect();
      return { x: p.clientX - b.left, y: p.clientY - b.top };
    };
    const move = (p: globalThis.PointerEvent) => {
      if (!moved && Math.hypot(p.clientX - x0, p.clientY - y0) < 5) return;
      moved = true;
      document.documentElement.classList.add('holding-piece'); // index.css: the grabbing hand everywhere
      setPull({ ...e, ...here(p) });
    };
    const up = (p: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!moved) return;
      document.documentElement.classList.remove('holding-piece');
      setPull(null);
      const to = document.elementFromPoint(p.clientX, p.clientY)?.closest<HTMLElement>('[data-side]');
      if (p.type === 'pointerup' && to && board.current!.contains(to) && to.dataset.side !== e.side) join(e, { side: to.dataset.side as End['side'], i: Number(to.dataset.i) });
      swallowDragClick(); // it must not also pick the item
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // an S curve that leaves each item level with it, bending more the farther apart the ends
  const line = (a: Pt | undefined, b: Pt | undefined, cls: string, id: string, color?: string) => {
    if (!a || !b) return null;
    const c = Math.max(24, Math.abs(b.x - a.x) / 2) * Math.sign(b.x - a.x || 1);
    return (
      <g key={id} className={cls} style={color ? { color } : undefined}>
        <path d={`M${a.x},${a.y} C${a.x + c},${a.y} ${b.x - c},${b.y} ${b.x},${b.y}`} fill="none" strokeWidth={2.5} strokeLinecap="round" className="stroke-current" />
        <circle cx={a.x} cy={a.y} r={4} className="fill-current" />
        <circle cx={b.x} cy={b.y} r={4} className="fill-current" />
      </g>
    );
  };
  const item = (e: End, text: string) => {
    const j = joinedTo(e);
    const joined = j !== undefined && j >= 0;
    // the person's view: both ends of a line marked right or wrong; the right-answer view marks nothing
    const ok = !shown || showRight || !joined ? null : e.side === 'l' ? pairs[e.i] === correct[e.i] : correct[j] === e.i;
    // the colour of its pair: the one it is joined in while answering, its right one in the right-answer view
    const pair = !shown ? (joined ? (e.side === 'l' ? e.i : j) : -1) : showRight ? (e.side === 'l' ? e.i : correct.indexOf(e.i)) : -1;
    return (
      <button
        key={`${e.side}${e.i}`}
        type="button"
        data-side={e.side}
        data-i={e.i}
        disabled={shown}
        aria-pressed={sel?.side === e.side && sel.i === e.i}
        onPointerDown={(ev) => press(ev, e)}
        onClick={() => click(e)}
        style={tint(PAIR_COLORS[pair])}
        className={cn(
          'flex min-h-11 items-center gap-2 rounded-xl border-2 bg-muted/40 px-3 py-2 text-left text-sm transition-colors select-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
          !shown && 'cursor-grab touch-none hover:bg-accent',
          sel?.side === e.side && sel.i === e.i && 'border-primary ring-[3px] ring-primary/30',
          ok === true && 'border-emerald-500 bg-emerald-500/10',
          ok === false && 'border-destructive bg-destructive/10',
        )}
      >
        {ok === true && <Check className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />}
        {ok === false && <X className="size-4 shrink-0 text-destructive" strokeWidth={3} />}
        <span className="min-w-0 flex-1">
          <Tex text={text} />
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-3">
      {shown && !allRight && (
        <div role="radiogroup" aria-label="Lines shown" className="flex w-fit rounded-full border p-0.5 text-sm">
          {(['mine', 'right'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={cn('rounded-full px-3 py-1 transition-colors', view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {v === 'mine' ? 'Your answer' : 'Right answer'}
            </button>
          ))}
        </div>
      )}
      <div ref={board} className="relative flex justify-between gap-16">
        <div className="flex min-w-0 flex-1 flex-col justify-around gap-3">{left.map((t, i) => item({ side: 'l', i }, t))}</div>
        <div className="flex min-w-0 flex-1 flex-col justify-around gap-3">{options.map((t, i) => item({ side: 'r', i }, t))}</div>
        <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
          {left.map((_, i) => {
            const r = showRight ? correct[i] : pairs[i];
            if (r === undefined) return null;
            return line(geo.l[i], geo.r[r], !shown || showRight ? '' : r === correct[i] ? 'text-emerald-500' : 'text-destructive', `p${i}`, !shown || showRight ? PAIR_COLORS[i] : undefined);
          })}
          {pull && line(pull.side === 'l' ? geo.l[pull.i] : geo.r[pull.i], pull, 'text-primary', 'pull', pull.side === 'l' ? PAIR_COLORS[pull.i] : undefined)}
        </svg>
      </div>
      {shown && (
        <ul className="space-y-1 text-sm">
          {left.map((t, i) => {
            const ok = pairs[i] === correct[i];
            return (
              <li key={i} className="flex items-baseline gap-2">
                {ok ? <Check className="size-4 shrink-0 translate-y-0.5 text-emerald-600 dark:text-emerald-400" /> : <X className="size-4 shrink-0 translate-y-0.5 text-destructive" />}
                <span>
                  <Tex text={t} /> → <Tex text={options[pairs[i]!] ?? '?'} />
                  {!ok && (
                    <span className="text-emerald-700 dark:text-emerald-300">
                      {' '}
                      · right: <Tex text={options[correct[i]]} />
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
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
