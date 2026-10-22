import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, RotateCcw, Shuffle } from 'lucide-react';
import type { Cited, StudioCard, StudioQuestion, StudioRow, StudioSection } from '@/types.ts';
import { csv, reportMarkdown, sourceLine } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import Markdown from '@/components/chat/Markdown.tsx';

// Flashcards and quizzes made by Studio. Every card and question carries the passage it came from; the server looked
// that passage up in the source (verified, page). One that is not there is shown as such: check it before trusting it.

function Source({ c }: { c: Cited }) {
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

export function Flashcards({ title, cards }: { title: string; cards: StudioCard[] }) {
  const [order, setOrder] = useState(() => cards.map((_, i) => i));
  const [at, setAt] = useState(0);
  const [back, setBack] = useState(false);
  const card = cards[order[at]];
  const go = (d: number) => {
    setAt((a) => Math.min(order.length - 1, Math.max(0, a + d)));
    setBack(false);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) (e.preventDefault(), setBack((b) => !b));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="space-y-3">
      <Unverified items={cards} />
      <button
        type="button"
        onClick={() => setBack(!back)}
        className={cn('flex min-h-48 w-full flex-col items-center justify-center gap-2 rounded-xl border p-6 text-center text-lg transition-colors hover:bg-accent/40', back && 'bg-accent/40')}
        aria-label={back ? 'Show the front' : 'Show the answer'}
      >
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{back ? 'Answer' : 'Question'}</span>
        {back ? card.back : card.front}
      </button>
      {back && <Source c={card} />}
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous card">
          <ChevronLeft />
        </Button>
        <span className="flex-1 text-center text-sm text-muted-foreground tabular-nums">
          {at + 1} / {order.length} · click the card or press Space to flip
        </span>
        <Button variant="outline" size="icon" onClick={() => go(1)} disabled={at === order.length - 1} aria-label="Next card">
          <ChevronRight />
        </Button>
      </div>
      <div className="flex gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setOrder((o) => [...o].sort(() => Math.random() - 0.5));
            setAt(0);
            setBack(false);
          }}
        >
          <Shuffle /> Shuffle
        </Button>
        <Button variant="ghost" size="sm" onClick={() => downloadCsv(title, [['Front', 'Back', 'Source', 'Page'], ...cards.map((c) => [c.front, c.back, c.source, c.page ? String(c.page) : ''])])}>
          <Download /> Export CSV
        </Button>
      </div>
    </div>
  );
}

export function Quiz({ questions }: { questions: StudioQuestion[] }) {
  const [picked, setPicked] = useState<(number | undefined)[]>([]);
  const done = picked.filter((p) => p !== undefined).length;
  const right = questions.filter((q, i) => picked[i] === q.answer).length;

  return (
    <div className="space-y-4">
      <Unverified items={questions} />
      <div className="flex items-center gap-2 text-sm">
        <span className="flex-1 font-medium tabular-nums">
          Score: {right} / {done} answered <span className="font-normal text-muted-foreground">of {questions.length}</span>
        </span>
        <Button variant="ghost" size="sm" onClick={() => setPicked([])} disabled={!done}>
          <RotateCcw /> Start over
        </Button>
      </div>
      <ol className="space-y-5">
        {questions.map((q, i) => {
          const chose = picked[i];
          return (
            <li key={i} className="space-y-2">
              <p className="text-sm font-medium">
                {i + 1}. {q.question}
              </p>
              <div className="space-y-1.5">
                {q.options.map((o, k) => (
                  <button
                    key={k}
                    type="button"
                    disabled={chose !== undefined}
                    onClick={() => setPicked((p) => Object.assign([...p], { [i]: k }))}
                    className={cn(
                      'block w-full rounded-lg border px-3 py-2 text-left text-sm transition-colors enabled:hover:bg-accent/50',
                      chose !== undefined && k === q.answer && 'border-emerald-500/60 bg-emerald-500/10',
                      chose === k && k !== q.answer && 'border-destructive/60 bg-destructive/10',
                    )}
                  >
                    {o}
                  </button>
                ))}
              </div>
              {chose !== undefined && (
                <div className="space-y-1.5">
                  <p className="text-sm">
                    <b>{chose === q.answer ? 'Correct. ' : 'Not quite. '}</b>
                    {q.explanation}
                  </p>
                  <Source c={q} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// A report: its sections as Markdown, each with the passage it rests on; saved as a .md file.
export function Report({ title, sections }: { title: string; sections: StudioSection[] }) {
  return (
    <div className="space-y-4">
      <Unverified items={sections} />
      <Button variant="outline" size="sm" onClick={() => save(`${title}.md`, reportMarkdown(title, sections), 'text/markdown')}>
        <Download /> Export Markdown
      </Button>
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
  return (
    <div className="space-y-3">
      <Unverified items={rows} />
      <Button variant="outline" size="sm" onClick={() => downloadCsv(title, [[...columns, 'Source', 'Page'], ...rows.map((r) => [...r.cells, r.source, r.page ? String(r.page) : ''])])}>
        <Download /> Export CSV
      </Button>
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
