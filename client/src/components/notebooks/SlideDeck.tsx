import { useEffect, useRef, useState } from 'react';
import { toJpeg, toPng } from 'html-to-image';
import { zipSync } from 'fflate';
import { ChevronDown, ChevronLeft, ChevronRight, Download, FileDown, Images, Maximize2, Undo2, WandSparkles } from 'lucide-react';
import { ask } from '@/components/layout/AskDialog.tsx';
import { dataUrlBytes, imagePdf } from '@/lib/image-pdf.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { cn } from '@/lib/utils';
import { guard } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { HtmlSlide, LOOKS, lookName, type DeckView } from '@/components/notebooks/HtmlSlide.tsx';

const WIDTH = 1920; // pixels of a saved slide
const saveAs = (blob: Blob, name: string) => downloadBlob(name, blob);

// A slide deck made by Studio or by the AI in a project, drawn as HTML (HtmlSlide: maths by KaTeX): slide 1 is the
// title slide made from the deck's title, the others are the slides. Saved as it is drawn: a PDF, or PNG pictures.
// onStyle: the deck can take another look (Studio), drawn anew here; its pictures stay as they were drawn.
// onRevise: one slide can be written again as asked (Studio: slide 0 is the first after the cover); onUndo: puts back
// the one the last revise replaced.
export function SlideDeck({ deck, onStyle, onRevise, onUndo }: { deck: DeckView; onStyle?: (style: string) => void; onRevise?: (slide: number, instruction: string) => Promise<void>; onUndo?: () => void }) {
  const [pick, setI] = useState(0);
  const total = deck.slides.length + 1;
  const i = Math.min(pick, total - 1); // a new version of the deck may have fewer slides
  const go = (to: number) => setI(Math.min(total - 1, Math.max(0, to)));
  const [revising, setRevising] = useState(false);
  const reviseThis = async () => {
    const instruction = (await ask({ title: `Revise slide ${i + 1}`, description: 'What should change? For example: shorter, a table comparing A and B, an example from the sources. The other slides stay as they are.', input: '', confirm: 'Revise' }))?.trim();
    if (!instruction || !onRevise) return;
    setRevising(true);
    try {
      await onRevise(i - 1, instruction);
    } finally {
      setRevising(false);
    }
  };
  const strip = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLDivElement>(null);

  // Present: the slide alone, full screen (Esc leaves it); a click there goes on to the next one
  const stage = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const present = () => void (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen());

  // arrow keys turn the pages (the dialog has nothing else to type in), F presents; presenting, also Space and a clicker's Page keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return; // typing elsewhere
      if (e.key === 'f' || e.key === 'F') return void (e.preventDefault(), present());
      const step = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[e.key] ?? (document.fullscreenElement ? ({ ' ': 1, PageDown: 1, PageUp: -1 } as Record<string, number>)[e.key] : undefined);
      if (!step) return;
      e.preventDefault();
      setI((v) => Math.min(total - 1, Math.max(0, v + step)));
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
      saveAs(await (await fetch(await toPng(el, { pixelRatio: WIDTH / el.offsetWidth }))).blob(), `${deck.title} - slide ${i + 1}.png`);
    });

  // every slide drawn full size off screen, then each taken as a picture: one PDF, or a .zip of PNGs
  const [saving, setSaving] = useState<'pdf' | 'png' | null>(null);
  const shots = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    if (!saving) return;
    void guard(async () => {
      try {
        await document.fonts.ready;
        await new Promise((ok) => setTimeout(ok, 400)); // icons and pictures load on their own
        const els = shots.current.slice(0, total);
        if (saving === 'pdf') {
          const pages = [];
          for (const el of els) pages.push({ jpeg: dataUrlBytes(await toJpeg(el!, { pixelRatio: 1, quality: 0.92 })), width: el!.offsetWidth, height: el!.offsetHeight });
          saveAs(new Blob([imagePdf(pages)], { type: 'application/pdf' }), `${deck.title}.pdf`);
        } else {
          const files: Record<string, Uint8Array> = {};
          for (const [k, el] of els.entries()) files[`${String(k + 1).padStart(2, '0')}.png`] = dataUrlBytes(await toPng(el!, { pixelRatio: 1 }));
          saveAs(new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${deck.title} - slides.zip`);
        }
      } finally {
        setSaving(null);
      }
    });
  }, [saving]); // eslint-disable-line react-hooks/exhaustive-deps

  const notes = i ? deck.slides[i - 1].notes : '';
  return (
    <div className="mx-auto w-full max-w-5xl space-y-3">
      <div ref={stage} className={cn(full && 'flex items-center justify-center bg-black')} onClick={full ? () => go(i + 1) : undefined}>
        <HtmlSlide ref={shown} deck={deck} n={i} className={cn('w-full', full ? 'cursor-pointer' : 'rounded-lg border')} style={full ? { width: 'min(100vw, calc(100vh * 16 / 9))' } : undefined} />
      </div>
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
        {onRevise && (
          <Button variant="outline" size="sm" onClick={() => void reviseThis()} disabled={!i || revising} title={i ? 'Ask for a change to this slide only; the others stay as they are' : 'The cover is made from the title: rename the deck instead'}>
            {revising ? <Spinner kind="busy" className="h-4 w-6" /> : <WandSparkles />} Revise slide
          </Button>
        )}
        {onUndo && (
          <Button variant="ghost" size="sm" onClick={onUndo} disabled={revising} title="Put back the slide as it was before the last revise">
            <Undo2 /> Undo
          </Button>
        )}
        <span className="flex-1" />
        {onStyle && (
          <Select value={lookName(deck.style, deck.title)} onValueChange={onStyle} disabled={!!saving}>
            <SelectTrigger size="sm" aria-label="Style" title={deck.slides.some((s) => s.picture) ? 'Pictures keep the style they were drawn in' : undefined}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(LOOKS).map(([k, l]) => (
                <SelectItem key={k} value={k}>
                  {l.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button variant="outline" size="sm" onClick={present} title="Full screen, slide by slide (F); Esc to leave">
          <Maximize2 /> Present
        </Button>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={!!saving}>
              {saving ? <Spinner kind="busy" className="h-4 w-5" /> : <Download />} Download <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void savePng()}>
              <Download /> This slide (PNG)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSaving('png')}>
              <Images /> All slides (PNG zip)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSaving('pdf')}>
              <FileDown /> PDF (all slides)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
      {saving && (
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[20000px]" style={{ width: WIDTH }}>
          {Array.from({ length: total }, (_, k) => (
            <HtmlSlide key={k} ref={(el) => void (shots.current[k] = el)} deck={deck} n={k} style={{ width: WIDTH }} />
          ))}
        </div>
      )}
      <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
        <p className="mb-1 text-xs font-medium text-muted-foreground">Speaker notes</p>
        <p className={cn('whitespace-pre-wrap', !notes && 'text-muted-foreground')}>{i === 0 ? 'The title slide has no notes.' : notes || 'No notes for this slide.'}</p>
      </div>
    </div>
  );
}
