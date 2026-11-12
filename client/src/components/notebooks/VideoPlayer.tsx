import { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { HtmlSlide, type DeckView } from '@/components/notebooks/HtmlSlide.tsx';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { captionsVtt } from '@/lib/captions.ts';

// A Studio video (server chat/studio.ts: KINDS.video) as one MP4: the first time it opens, a picture of each slide
// (HtmlSlide, drawn off screen) goes to the server, whose ffmpeg shows each as long as its narration and keeps the file.
// Then it plays as a video, with the narration as subtitles, and downloads as that file.
export default function VideoPlayer({ base, deck, narration }: { base: string; deck: DeckView; narration: number[] }) {
  const src = `${base}/video.mp4`;
  const [state, setState] = useState<'checking' | 'making' | 'ready' | { error: string }>('checking');
  const [attempt, setAttempt] = useState(0);
  const shots = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const ac = new AbortController();
    void (async () => {
      try {
        if ((await fetch(src, { method: 'HEAD', signal: ac.signal })).ok) return setState('ready');
        setState('making');
        await new Promise((ok) => setTimeout(ok, 50)); // the off-screen slides are drawn
        await document.fonts.ready;
        await new Promise((ok) => setTimeout(ok, 400)); // their icons and pictures load on their own
        const form = new FormData();
        for (const el of shots.current.slice(0, narration.length)) form.append('frames', await (await fetch(await toJpeg(el!, { pixelRatio: 1, quality: 0.9 }))).blob(), 'slide.jpg');
        const res = await fetch(src, { method: 'POST', body: form, signal: ac.signal });
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? res.statusText);
        setState('ready');
      } catch (err) {
        if (!ac.signal.aborted) setState({ error: (err as Error).message });
      }
    })();
    return () => ac.abort();
  }, [src, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const captions = captionsVtt([deck.title, ...deck.slides.map((s) => s.notes)], narration); // by text: the deck prop is new each render
  const [vtt, setVtt] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([captions], { type: 'text/vtt' }));
    setVtt(url);
    return () => URL.revokeObjectURL(url);
  }, [captions]);

  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col gap-3">
      {state === 'ready' ? (
        <>
          <video controls src={src} className="min-h-0 w-full flex-1 rounded-xl border bg-black">
            {vtt && <track key={vtt} kind="subtitles" src={vtt} srcLang={document.documentElement.lang || 'en'} label="Subtitles" default />}
          </video>
          <Button asChild variant="outline" size="sm" className="self-end">
            <a href={`${src}?download`} download>
              <Download /> Download MP4
            </a>
          </Button>
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border bg-black p-6 text-center text-sm text-white" role="status">
          {typeof state === 'object' ? (
            <>
              The video could not be made: {state.error}
              <Button variant="secondary" size="sm" onClick={() => setAttempt(attempt + 1)}>
                <RotateCcw /> Try again
              </Button>
            </>
          ) : (
            <>
              <Spinner kind="make" className="h-5 w-8" />
              {state === 'making' ? 'Making the video…' : 'Loading…'}
            </>
          )}
        </div>
      )}
      {state === 'making' && (
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[20000px] w-[1920px]">
          {narration.map((_, n) => (
            <HtmlSlide key={n} ref={(el) => void (shots.current[n] = el)} deck={deck} n={n} className="w-[1920px]" />
          ))}
        </div>
      )}
    </div>
  );
}
