import { useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { ChevronLeft, ChevronRight, Download, Presentation } from 'lucide-react';
import { cn } from '@/lib/utils';
import { guard } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { HtmlSlide, type DeckView } from '@/components/notebooks/HtmlSlide.tsx';

// A slide deck made by Studio or by the AI in a project, drawn as HTML (HtmlSlide: maths by KaTeX): slide 1 is the
// title slide made from the deck's title, the others are the slides. The .pptx is the server's, with maths as text.
export function SlideDeck({ deck, pptx }: { deck: DeckView; pptx: string }) {
  const [i, setI] = useState(0);
  const total = deck.slides.length + 1;
  const go = (to: number) => setI(Math.min(total - 1, Math.max(0, to)));
  const strip = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLDivElement>(null);

  // arrow keys turn the pages (the dialog has nothing else to type in)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setI((v) => Math.min(total - 1, Math.max(0, v + (e.key === 'ArrowRight' ? 1 : -1))));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);
  useEffect(() => {
    strip.current?.children[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [i]);

  // the slide on screen as a 1920 px wide picture
  const savePng = () =>
    guard(async () => {
      const el = shown.current!;
      const link = Object.assign(document.createElement('a'), { href: await toPng(el, { pixelRatio: 1920 / el.offsetWidth }), download: `${deck.title} - slide ${i + 1}.png` });
      link.click();
    });

  const notes = i ? deck.slides[i - 1].notes : '';
  return (
    <div className="space-y-3">
      <HtmlSlide ref={shown} deck={deck} n={i} className="w-full rounded-lg border" />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon-sm" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous slide">
          <ChevronLeft />
        </Button>
        <span className="min-w-14 text-center text-sm tabular-nums">
          {i + 1} / {total}
        </span>
        <Button variant="outline" size="icon-sm" onClick={() => go(i + 1)} disabled={i === total - 1} aria-label="Next slide">
          <ChevronRight />
        </Button>
        <span className="flex-1" />
        <Button variant="outline" size="sm" onClick={() => void savePng()}>
          <Download /> This slide (PNG)
        </Button>
        <Button size="sm" asChild>
          <a href={pptx} download title="For PowerPoint: formulas become plain text there">
            <Presentation /> Download .pptx
          </a>
        </Button>
      </div>
      <div ref={strip} className="flex gap-2 overflow-x-auto pb-1">
        {Array.from({ length: total }, (_, k) => (
          <button
            key={k}
            type="button"
            onClick={() => setI(k)}
            aria-label={`Go to slide ${k + 1}`}
            aria-current={k === i}
            className={cn('w-36 shrink-0 overflow-hidden rounded-md border-2', k === i ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100')}
          >
            {/* thumbnails take no clicks or focus inside: the button is the target */}
            <HtmlSlide deck={deck} n={k} className="pointer-events-none w-full" />
          </button>
        ))}
      </div>
      <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
        <p className="mb-1 text-xs font-medium text-muted-foreground">Speaker notes</p>
        <p className={cn('whitespace-pre-wrap', !notes && 'text-muted-foreground')}>{i === 0 ? 'The title slide has no notes.' : notes || 'No notes for this slide.'}</p>
      </div>
    </div>
  );
}
