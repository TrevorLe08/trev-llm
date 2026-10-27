import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, ChevronDown, Download, Minus, MoreVertical, Pencil, Plus, RotateCcw, Shuffle, Sparkles, Trash2, X } from 'lucide-react';
import type { Cited, StudioCard, StudioQuestion, StudioRow, StudioSection } from '@/types.ts';
import { toast } from 'sonner';
import { csv, downloadOffice, explainPrompt, mdTable, reportMarkdown, sourceLine } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ask } from '@/components/layout/AskDialog.tsx';
import Markdown from '@/components/chat/Markdown.tsx';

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

export const unverified = (items: Cited[]) => items.filter((i) => !i.verified).length;

export function Unverified({ items }: { items: Cited[] }) {
  const n = unverified(items);
  return n ? (
    <p className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
      <AlertTriangle className="size-4 shrink-0" /> {n} of {items.length} could not be matched to the sources and are marked: the AI may have got them wrong.
    </p>
  ) : null;
}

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
      <Unverified items={deck} />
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
export function Quiz({ questions, onExplain }: { questions: StudioQuestion[]; onExplain?: (text: string) => void }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<(number | undefined)[]>([]);
  const [hint, setHint] = useState(false);
  const [done, setDone] = useState(false);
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
          <Button onClick={() => (setPicked([]), setDone(false), move(0))}>
            <RotateCcw /> Start over
          </Button>
        </div>
      </div>
    );

  return (
    <div className="flex h-[min(34rem,62vh)] flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        {at === 0 && <Unverified items={questions} />}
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
            return (
              <button
                key={k}
                type="button"
                disabled={shown}
                onClick={() => setPicked((p) => Object.assign([...p], { [at]: k }))}
                className={cn(
                  'block w-full rounded-xl border bg-muted/40 px-4 py-3 text-left text-sm transition-colors',
                  !shown && 'cursor-pointer hover:bg-accent',
                  shown && isRight && 'border-emerald-500',
                  shown && !isRight && chose === k && 'border-destructive',
                  shown && !isRight && chose !== k && 'text-muted-foreground',
                )}
              >
                <span className="flex items-baseline gap-2">
                  <span className="font-medium">{String.fromCharCode(65 + k)}.</span>
                  <span className="min-w-0 flex-1">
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
              </button>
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

// A report: its sections as Markdown, each with the passage it rests on; saved as a .md file.
export function Report({ title, sections }: { title: string; sections: StudioSection[] }) {
  return (
    <div className="space-y-4">
      <Unverified items={sections} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => save(`${title}.md`, reportMarkdown(title, sections), 'text/markdown')}>
          <Download /> Export Markdown
        </Button>
        <OfficeButtons name={title} kinds={['docx', 'pdf']} markdown={() => reportMarkdown(title, sections)} />
      </div>
      {sections.map((s, i) => (
        <section key={i} className="space-y-2">
          <h3 className="text-base font-semibold">{s.heading}</h3>
          <div className="text-sm">
            <Markdown text={s.body} />
          </div>
          <Source c={s} />
        </section>
      ))}
    </div>
  );
}

// A table the AI extracted from the sources: one row per item, with where it was found; saved as CSV.
export function DataTable({ title, columns, rows }: { title: string; columns: string[]; rows: StudioRow[] }) {
  const table = () => [[...columns, 'Source', 'Page'], ...rows.map((r) => [...r.cells, r.source, r.page ? String(r.page) : ''])];
  return (
    <div className="space-y-3">
      <Unverified items={rows} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => downloadCsv(title, table())}>
          <Download /> Export CSV
        </Button>
        <OfficeButtons name={title} kinds={['xlsx', 'docx', 'pdf']} markdown={() => `# ${title}\n\n${mdTable(table())}`} />
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/60">
            <tr>
              {columns.map((c, i) => (
                <th key={i} className="px-3 py-2 font-medium">
                  {c}
                </th>
              ))}
              <th className="px-3 py-2 font-medium">Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t align-top">
                {r.cells.map((c, k) => (
                  <td key={k} className="px-3 py-2">
                    {c}
                  </td>
                ))}
                <td className={cn('px-3 py-2 text-xs', r.verified ? 'text-muted-foreground' : 'text-amber-700 dark:text-amber-400')} title={r.quote}>
                  {!r.verified && <AlertTriangle className="mr-1 inline size-3.5" />}
                  {sourceLine(r)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Hover a source to see the passage it was taken from.</p>
    </div>
  );
}
