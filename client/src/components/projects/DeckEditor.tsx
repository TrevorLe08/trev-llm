import { useEffect, useRef, useState, type DragEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Copy, Plus, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { HtmlSlide, type DeckView } from '@/components/notebooks/HtmlSlide.tsx';
import { joinDeck, moveItem, sanitizeSlideBody, splitDeck, titleOf } from '@/lib/deck-md.ts';
import { cn } from '@/lib/utils';

// A deck the AI wrote, edited as its slides: drag one (or its arrows) to reorder, copy or remove it, and type its title
// and content; slide 0 is the cover (title, subtitle, Theme:). The slides are drawn as the .pptx will read them, by
// the server (/projects/deck-preview), a moment after typing stops.
export default function DeckEditor({ text, onChange }: { text: string; onChange: (md: string) => void }) {
  const [deck, setDeck] = useState(() => splitDeck(text));
  const lastEmitted = useRef(text);
  useEffect(() => {
    if (text !== lastEmitted.current) {
      lastEmitted.current = text;
      setDeck(splitDeck(text));
    }
  }, [text]);
  const { head, parts } = deck;
  const [sel, setSel] = useState(0); // 0 the cover, n the nth slide part
  const [drag, setDrag] = useState<number | null>(null);
  const [asked, setAsked] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setAsked(text), 400);
    return () => clearTimeout(t);
  }, [text]);
  const { data, error } = useQuery({
    queryKey: ['deck-preview', asked],
    queryFn: () => {
      const d = splitDeck(asked);
      return api<{ deck: DeckView; first: number[] }>('/projects/deck-preview', 'POST', { head: d.head, parts: d.parts });
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
  const set = (ps: string[], h = head) => {
    setDeck({ head: h, parts: ps });
    const joined = joinDeck(h, ps);
    lastEmitted.current = joined;
    onChange(joined);
  };
  const at = Math.min(sel, parts.length);
  const part = at ? parts[at - 1] : '';
  const body = part.replace(/^.*(\r?\n|$)/, '');
  const slideOf = (n: number) => (n === 0 ? 0 : data && data.first[n - 1] !== undefined ? data.first[n - 1] + 1 : null); // HtmlSlide's n
  const move = (from: number, to: number) => {
    if (to < 1 || to > parts.length || from === to) return;
    set(moveItem(parts, from - 1, to - 1));
    setSel(to);
  };
  const copy = (n: number) => (set([...parts.slice(0, n), parts[n - 1], ...parts.slice(n)]), setSel(n + 1));
  const remove = (n: number) => parts.length > 1 && (set(parts.filter((_, i) => i !== n - 1)), setSel(Math.min(n, parts.length - 1)));
  const add = () => (set([...parts.slice(0, at), '## New slide\n\n- A point\n', ...parts.slice(at)]), setSel(at + 1));
  const onDrop = (e: DragEvent, n: number) => (e.preventDefault(), drag !== null && move(drag, n), setDrag(null));
  const shown = slideOf(at);
  const typed = (p: string) => /^##[ \t]*([^\r\n]*)/.exec(p)?.[1] ?? ''; // the title as typed, empty too
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2" role="list" aria-label="Slides">
        {[0, ...parts.map((_, i) => i + 1)].map((n) => {
          const s = slideOf(n);
          return (
            <div
              key={n}
              role="listitem"
              draggable={n > 0}
              onDragStart={() => setDrag(n)}
              onDragOver={(e) => n > 0 && drag !== null && e.preventDefault()}
              onDrop={(e) => onDrop(e, n)}
              onDragEnd={() => setDrag(null)}
              onClick={() => setSel(n)}
              className={cn('group cursor-pointer rounded-md border p-1 text-xs', n === at && 'ring-2 ring-primary', drag === n && 'opacity-40')}
            >
              {data && s !== null && s <= data.deck.slides.length ? (
                <HtmlSlide deck={data.deck} n={s} className="pointer-events-none w-full rounded" />
              ) : (
                <div className="flex aspect-video items-center justify-center rounded bg-muted p-2 text-center text-muted-foreground">{n ? titleOf(parts[n - 1]) : 'Cover'}</div>
              )}
              <div className="mt-1 flex items-center gap-0.5">
                <span className="min-w-0 flex-1 truncate" title={n ? titleOf(parts[n - 1]) : 'Cover'}>
                  {n ? `${n}. ${titleOf(parts[n - 1])}` : 'Cover'}
                </span>
                {n > 0 && (
                  <span className="flex opacity-60 group-hover:opacity-100 group-focus-within:opacity-100">
                    <Button variant="ghost" size="icon-sm" className="size-6" aria-label={`Move slide ${n} earlier`} disabled={n === 1} onClick={(e) => (e.stopPropagation(), move(n, n - 1))}>
                      <ArrowLeft />
                    </Button>
                    <Button variant="ghost" size="icon-sm" className="size-6" aria-label={`Move slide ${n} later`} disabled={n === parts.length} onClick={(e) => (e.stopPropagation(), move(n, n + 1))}>
                      <ArrowRight />
                    </Button>
                    <Button variant="ghost" size="icon-sm" className="size-6" aria-label={`Duplicate slide ${n}`} onClick={(e) => (e.stopPropagation(), copy(n))}>
                      <Copy />
                    </Button>
                    <Button variant="ghost" size="icon-sm" className="size-6" aria-label={`Delete slide ${n}`} disabled={parts.length <= 1} onClick={(e) => (e.stopPropagation(), remove(n))}>
                      <Trash2 />
                    </Button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
        <button type="button" onClick={add} className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground hover:bg-accent">
          <Plus className="size-4" /> Slide after {at ? at : 'the cover'}
        </button>
      </div>
      {error && <p className="text-xs text-destructive">{error.message}</p>}
      <div className="grid min-h-0 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          {at ? (
            <>
              <Input value={typed(part)} onChange={(e) => set(parts.map((p, i) => (i === at - 1 ? `## ${e.target.value.replace(/\n/g, ' ')}\n${body}` : p)))} aria-label={`Title of slide ${at}`} placeholder="Slide title" />
              <Textarea
                value={body}
                onChange={(e) => set(parts.map((p, i) => (i === at - 1 ? `## ${typed(p)}\n${sanitizeSlideBody(e.target.value)}` : p)))}
                aria-label={`Content of slide ${at}`}
                className="min-h-48 flex-1 font-mono text-xs"
                placeholder={'- A point\n- Another\n\nNote: what to say'}
              />
            </>
          ) : (
            <Textarea value={head} onChange={(e) => set(parts, sanitizeSlideBody(e.target.value))} aria-label="Cover" className="min-h-48 flex-1 font-mono text-xs" placeholder={'# Deck title\nA subtitle\nTheme: ocean'} />
          )}
          <p className="text-xs text-muted-foreground">- bullets, 1. steps, &gt; a quote, a table, Tip: … at the foot, Note: … what to say. A long list goes on to more slides.</p>
        </div>
        {data && shown !== null && shown <= data.deck.slides.length && <HtmlSlide deck={data.deck} n={shown} className="w-full self-start rounded-lg border" />}
      </div>
    </div>
  );
}
