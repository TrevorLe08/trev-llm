import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Presentation } from 'lucide-react';
import type { StudioSlide } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

// A slide deck made by Studio. The server draws each slide (the same layout as the .pptx) as an image: slide 1 is the
// title slide made from the deck's title, the others are the slides.
export function SlideDeck({ notebookId, outputId, title, slides }: { notebookId: string; outputId: string; title: string; slides: StudioSlide[] }) {
  const [i, setI] = useState(0);
  const total = slides.length + 1;
  const base = `/api/notebooks/${notebookId}/studio/${outputId}`;
  const image = (n: number) => `${base}/slides/${n}.png`;
  const go = (to: number) => setI(Math.min(total - 1, Math.max(0, to)));
  const strip = useRef<HTMLDivElement>(null);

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

  const notes = i ? slides[i - 1].notes : '';
  return (
    <div className="space-y-3">
      <img src={image(i + 1)} alt={`Slide ${i + 1} of ${total}: ${i ? slides[i - 1].title : title}`} className="aspect-video w-full rounded-lg border bg-white" />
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
        <Button variant="outline" size="sm" asChild>
          <a href={image(i + 1)} download={`${title} - slide ${i + 1}.png`}>
            <Download /> This slide (PNG)
          </a>
        </Button>
        <Button size="sm" asChild>
          <a href={`${base}/slides.pptx`} download>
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
            className={cn('w-28 shrink-0 overflow-hidden rounded-md border-2 bg-white', k === i ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100')}
          >
            <img src={image(k + 1)} alt="" loading="lazy" className="aspect-video w-full" />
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
