import { useEffect, useRef, useState } from 'react';
import { Captions, Download, Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { toast } from 'sonner';
import { toCanvas, toJpeg } from 'html-to-image';
import { HtmlSlide, type DeckView } from '@/components/notebooks/HtmlSlide.tsx';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { cn } from '@/lib/utils';
import { captionAt } from '@/lib/captions.ts';

// A Studio video (server chat/studio.ts: KINDS.video): each slide (HtmlSlide) while its narration plays, the cover first
// with the title. The clips play one after another; "Save video" records them in this browser into one video file.
const fmt = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;
// MP4 where the browser can record it (recent Chrome and Edge), else WebM, which every Chromium browser can
const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

export default function VideoPlayer({ base, deck, narration }: { base: string; deck: DeckView; narration: number[] }) {
  const { title, slides } = deck;
  const clip = (i: number) => `${base}/narration/${i}`;
  const texts = [title, ...slides.map((s) => s.notes)];
  const total = narration.reduce((a, b) => a + b, 0);
  const startOf = (i: number) => narration.slice(0, i).reduce((a, b) => a + b, 0);

  const audio = useRef<HTMLAudioElement>(null);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0); // ms into the current clip
  const [captions, setCaptions] = useState(true);
  const [saving, setSaving] = useState<{ at: number; stop: () => void } | null>(null);
  const shots = useRef<(HTMLDivElement | null)[]>([]); // the slides drawn full size off screen while saving

  // a new clip starts where it was asked to (playing on, or paused at its start)
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    setAt(0);
    if (playing) void a.play().catch(() => setPlaying(false));
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (playing) a.pause();
    else {
      if (i === narration.length - 1 && a.ended) return setI(0), setPlaying(true);
      void a.play();
    }
    setPlaying(!playing);
  };
  const go = (n: number) => setI(Math.max(0, Math.min(narration.length - 1, n)));
  // a click on the bar: the slide under it, from the place in its clip
  const seek = (fraction: number) => {
    const ms = fraction * total;
    let n = 0;
    while (n < narration.length - 1 && startOf(n + 1) <= ms) n++;
    const into = (ms - startOf(n)) / 1000;
    if (n === i && audio.current) audio.current.currentTime = into;
    else {
      setI(n);
      requestAnimationFrame(() => audio.current && (audio.current.currentTime = into));
    }
  };

  const fileName = (ext: string) => `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'video'}.${ext}`;
  const download = (blob: Blob, name: string) => {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };

  // An MP4 in seconds: a picture of each slide (drawn off screen), and the server's ffmpeg adds the narration. Without
  // ffmpeg there (501), recorded in real time instead.
  const save = async () => {
    audio.current?.pause();
    setPlaying(false);
    const ac = new AbortController();
    setSaving({ at: -1, stop: () => ac.abort() });
    try {
      await new Promise((ok) => setTimeout(ok, 50)); // the off-screen slides are drawn
      await document.fonts.ready;
      await new Promise((ok) => setTimeout(ok, 400)); // their icons and pictures load on their own
      const form = new FormData();
      for (const el of shots.current.slice(0, narration.length)) form.append('frames', await (await fetch(await toJpeg(el!, { pixelRatio: 1, quality: 0.9 }))).blob(), 'slide.jpg');
      const res = await fetch(`${base}/video.mp4`, { method: 'POST', body: form, signal: ac.signal });
      if (res.status === 501) return void (await record());
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? res.statusText);
      download(await res.blob(), fileName('mp4'));
    } catch (err) {
      if (!ac.signal.aborted) toast.error(`The video could not be made: ${(err as Error).message}`);
    } finally {
      setSaving(null);
    }
  };

  // Records the whole video in real time: each slide drawn on a canvas while its clip plays into the recording, not out loud.
  const record = async () => {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return toast.error('This browser cannot record video.');
    audio.current?.pause();
    setPlaying(false);
    let stopped = false;
    setSaving({ at: 0, stop: () => (stopped = true) });
    const ctx = new AudioContext();
    try {
      const sounds = await Promise.all(narration.map(async (_, n) => ctx.decodeAudioData(await (await fetch(clip(n))).arrayBuffer())));
      // the off-screen slides are drawn by now; their icons load on their own, so give them a moment
      await document.fonts.ready;
      await new Promise((ok) => setTimeout(ok, 400));
      const pictures: HTMLCanvasElement[] = [];
      for (const el of shots.current.slice(0, narration.length)) pictures.push(await toCanvas(el!, { pixelRatio: 1 }));
      const canvas = Object.assign(document.createElement('canvas'), { width: pictures[0].width, height: pictures[0].height });
      const g = canvas.getContext('2d')!;
      const out = ctx.createMediaStreamDestination();
      const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...out.stream.getAudioTracks()]);
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      const done = new Promise((ok) => (rec.onstop = ok));
      let current = pictures[0];
      // drawn again and again: a canvas that does not change sends no frames, and a still slide would freeze the file
      const draw = setInterval(() => g.drawImage(current, 0, 0, canvas.width, canvas.height), 1000 / 15);
      g.drawImage(current, 0, 0);
      rec.start(1000);
      const t0 = Date.now();
      const tick = setInterval(() => setSaving((s) => s && { ...s, at: Date.now() - t0 }), 250);
      for (const [n, sound] of sounds.entries()) {
        if (stopped) break;
        current = pictures[n];
        const src = ctx.createBufferSource();
        src.buffer = sound;
        src.connect(out);
        await new Promise((ok) => ((src.onended = ok), src.start()));
      }
      clearInterval(tick);
      clearInterval(draw);
      rec.stop();
      await done;
      if (stopped) return;
      download(new Blob(parts, { type: type.split(';')[0] }), fileName(type.startsWith('video/mp4') ? 'mp4' : 'webm'));
    } catch (err) {
      toast.error(`The video could not be made: ${(err as Error).message}`);
    } finally {
      void ctx.close();
      setSaving(null);
    }
  };

  const now = startOf(i) + at;
  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col gap-3 select-none">
      {/* the slide as big as the box lets it be, at 16:9 */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border bg-black" style={{ containerType: 'size' }}>
        <HtmlSlide deck={deck} n={i} style={{ width: 'min(100cqw, 177.78cqh)' }} />
        {captions && texts[i] && (
          <p className="absolute inset-x-6 bottom-4 z-20 mx-auto w-fit max-w-[min(90%,48rem)] rounded-md bg-black/75 px-3 py-1.5 text-center text-base leading-snug text-white select-text" aria-live="off">
            {captionAt(texts[i], at / (narration[i] || 1))}
          </p>
        )}
        {saving && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/75 text-sm text-white" role="status">
            <Spinner kind="make" className="h-5 w-8" />
            {saving.at < 0 ? (
              'Making the MP4…'
            ) : (
              <>
                Making the video: {fmt(saving.at)} / {fmt(total)}
                <span className="text-xs text-white/70">It records in real time; keep this window open.</span>
              </>
            )}
            <Button variant="secondary" size="sm" onClick={saving.stop}>
              <Square /> Stop
            </Button>
          </div>
        )}
      </div>
      {saving && (
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[20000px] w-[1920px]">
          {narration.map((_, n) => (
            <HtmlSlide key={n} ref={(el) => void (shots.current[n] = el)} deck={deck} n={n} className="w-[1920px]" />
          ))}
        </div>
      )}
      <audio
        ref={audio}
        src={clip(i)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime * 1000)}
        onEnded={() => (i < narration.length - 1 ? setI(i + 1) : setPlaying(false))}
        preload="auto"
      />
      {/* one segment per slide, as long as its narration */}
      <div
        className="flex h-2 cursor-pointer gap-0.5"
        role="slider"
        aria-label="Position in the video"
        aria-valuemin={0}
        aria-valuemax={Math.round(total / 1000)}
        aria-valuenow={Math.round(now / 1000)}
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'ArrowRight' ? go(i + 1) : e.key === 'ArrowLeft' ? go(i - 1) : undefined)}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek((e.clientX - r.left) / r.width);
        }}
      >
        {narration.map((ms, n) => (
          <span key={n} className="relative h-full overflow-hidden rounded-full bg-muted" style={{ flexGrow: ms || 1 }}>
            <span className="absolute inset-y-0 left-0 bg-primary" style={{ width: n < i ? '100%' : n > i ? '0%' : `${Math.min(100, (at / (ms || 1)) * 100)}%` }} />
          </span>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" onClick={() => go(i - 1)} disabled={i === 0 || !!saving} aria-label="Previous slide">
          <SkipBack />
        </Button>
        <Button size="icon" onClick={toggle} disabled={!!saving} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause /> : <Play />}
        </Button>
        <Button variant="ghost" size="icon" onClick={() => go(i + 1)} disabled={i === narration.length - 1 || !!saving} aria-label="Next slide">
          <SkipForward />
        </Button>
        <span className="ml-2 text-sm text-muted-foreground tabular-nums">
          {fmt(now)} / {fmt(total)} · slide {i + 1} of {narration.length}
        </span>
        <Button variant="ghost" size="icon" className={cn('ml-auto', captions && 'text-primary')} onClick={() => setCaptions(!captions)} aria-pressed={captions} aria-label="Subtitles" title="Subtitles">
          <Captions />
        </Button>
        <Button variant="outline" size="sm" onClick={() => void save()} disabled={!!saving} title="Records the video in this browser, in real time, then downloads it">
          <Download /> Save video
        </Button>
      </div>
    </div>
  );
}
