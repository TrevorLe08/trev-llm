import { useEffect, useRef, useState } from 'react';
import { Captions, Download, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { HtmlSlide, type DeckView } from '@/components/notebooks/HtmlSlide.tsx';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { cn } from '@/lib/utils';
import { captionCues } from '@/lib/captions.ts';

// A Studio video (server chat/studio.ts: KINDS.video) as one MP4: the first time it opens, a picture of each slide
// (HtmlSlide, drawn off screen) goes to the server, whose ffmpeg shows each as long as its narration and keeps the file.
// Then it plays as a video (Player), the narration as subtitles, and downloads as that file.
export default function VideoPlayer({ base, deck, narration, marks }: { base: string; deck: DeckView; narration: number[]; marks?: Parameters<typeof captionCues>[2] }) {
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

  if (state === 'ready') return <Player src={src} cues={captionCues([deck.title, ...deck.slides.map((s) => s.notes)], narration, marks)} />;
  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col">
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
      {state === 'making' && (
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[20000px] w-[1920px]">
          {narration.map((_, n) => (
            <HtmlSlide key={n} ref={(el) => void (shots.current[n] = el)} deck={deck} n={n} className="w-[1920px]" brand />
          ))}
        </div>
      )}
    </div>
  );
}

const SPEEDS = [1, 1.25, 1.5, 2, 0.5, 0.75]; // the speed button steps through these
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const BAR = "size-11 text-white hover:bg-white/15 hover:text-white [&_svg:not([class*='size-'])]:size-6";

// The video with its own controls (the bar, ±10 s, speed, subtitles, download, full screen) and its subtitles drawn
// in the app's font. Keys while it has focus: Space/K play, ←/→ 10 s, F full screen, C subtitles.
function Player({ src, cues }: { src: string; cues: ReturnType<typeof captionCues> }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [subs, setSubs] = useState(true);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false); // the mouse rested while playing: controls and cursor hide
  const timer = useRef(0);

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', on);
    return () => (document.removeEventListener('fullscreenchange', on), clearTimeout(timer.current));
  }, []);

  // Poll video.currentTime every frame while playing so captions switch cleanly instead of lagging ~250ms behind onTimeUpdate.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (video.current) setT(video.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const v = () => video.current!;
  const toggle = () => (v().paused ? void v().play() : v().pause());
  const jump = (s: number) => (v().currentTime = Math.max(0, Math.min(dur, v().currentTime + s)));
  const fullscreen = () => void (full ? document.exitFullscreen() : box.current?.requestFullscreen());
  const wake = () => {
    setIdle(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setIdle(true), 2500);
  };
  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    v().currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
  };
  const keys: Record<string, () => void> = { ' ': toggle, k: toggle, ArrowLeft: () => jump(-10), ArrowRight: () => jump(10), f: fullscreen, c: () => setSubs(!subs) };

  const hidden = playing && idle;
  const cueMs = t * 1000 + 80;
  const caption = subs ? cues.find((c) => cueMs >= c.start && cueMs < c.end)?.text : undefined;
  const pct = `${dur ? (t / dur) * 100 : 0}%`;
  return (
    <div
      ref={box}
      tabIndex={0}
      className={cn('relative mx-auto h-full w-full max-w-5xl overflow-hidden rounded-xl bg-black outline-none select-none', full && 'max-w-none rounded-none', hidden && 'cursor-none')}
      style={{ containerType: 'inline-size' }}
      onPointerMove={wake}
      onKeyDown={(e) => keys[e.key] && (e.preventDefault(), wake(), keys[e.key]())}
    >
      <video
        ref={video}
        src={src}
        className="h-full w-full object-contain"
        onClick={toggle}
        onDoubleClick={fullscreen}
        onPlay={() => (setPlaying(true), wake())}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
        onRateChange={(e) => setSpeed(e.currentTarget.playbackRate)}
      />
      {caption && (
        <p
          className="absolute inset-x-0 mx-auto w-fit max-w-[82%] rounded-md bg-black/75 px-3 py-1 text-center leading-snug text-white transition-[bottom] select-text"
          style={{ bottom: hidden ? '4.4cqw' : 'max(88px, 9.5cqw)', fontSize: 'clamp(13px, 2.05cqw, 28px)' }}
        >
          {caption}
        </p>
      )}
      <div className={cn('absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pt-10 pb-1.5 text-white transition-opacity', hidden && 'pointer-events-none opacity-0')}>
        <div
          className="group/bar relative flex h-4 cursor-pointer items-center"
          role="slider"
          aria-label="Position in the video"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur)}
          aria-valuenow={Math.round(t)}
          aria-valuetext={`${fmt(t)} of ${fmt(dur)}`}
          onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), seek(e))}
          onPointerMove={(e) => e.buttons && seek(e)}
        >
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/30 transition-[height] group-hover/bar:h-1.5">
            <div className="h-full bg-primary" style={{ width: pct }} />
          </div>
          <div className="absolute size-3.5 -translate-x-1/2 rounded-full bg-primary shadow transition-transform group-hover/bar:scale-125" style={{ left: pct }} />
        </div>
        <div className="flex items-center gap-0.5">
          <Button variant="ghost" size="icon" className={BAR} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause /> : <Play />}
          </Button>
          {([-10, 10] as const).map((s) => (
            <Button key={s} variant="ghost" size="icon" className={cn(BAR, 'relative')} onClick={() => jump(s)} aria-label={s < 0 ? 'Back 10 seconds' : 'Forward 10 seconds'}>
              {s < 0 ? <RotateCcw /> : <RotateCw />}
              <span className="absolute text-[9px] font-bold">10</span>
            </Button>
          ))}
          <span className="ml-2 text-base tabular-nums">
            {fmt(t)} / {fmt(dur)}
          </span>
          <Button variant="ghost" size="sm" className={cn(BAR, 'ml-auto w-14 text-base font-semibold tabular-nums')} onClick={() => (v().playbackRate = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} aria-label="Speed" title="Speed">
            {speed}x
          </Button>
          <Button variant="ghost" size="icon" className={cn(BAR, subs && 'text-primary hover:text-primary')} onClick={() => setSubs(!subs)} aria-pressed={subs} aria-label="Subtitles" title="Subtitles">
            <Captions />
          </Button>
          <Button asChild variant="ghost" size="icon" className={BAR}>
            <a href={`${src}?download`} download aria-label="Download MP4" title="Download MP4">
              <Download />
            </a>
          </Button>
          <Button variant="ghost" size="icon" className={BAR} onClick={fullscreen} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'}>
            {full ? <Minimize /> : <Maximize />}
          </Button>
        </div>
      </div>
    </div>
  );
}
