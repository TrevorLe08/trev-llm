import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from 'lucide-react';
import type { Podcast } from '@/types.ts';
import { cn, fmtDuration } from '@/lib/utils';
import { waveBars } from '@/lib/waveform.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';

const RATES = ['0.5', '0.75', '1', '1.25', '1.5', '1.75', '2'];
const COLORS = ['text-sky-600 dark:text-sky-400', 'text-rose-600 dark:text-rose-400', 'text-emerald-600 dark:text-emerald-400', 'text-amber-600 dark:text-amber-400'];
const RINGS = ['ring-sky-500', 'ring-rose-500', 'ring-emerald-500', 'ring-amber-500'];
const BARS = 96;

// The script as Markdown, to keep or print.
export const podcastMarkdown = (title: string, p: Podcast) =>
  [`# ${title}`, '', ...p.lines.map((l) => `**${p.speakers[l.speaker]?.name ?? '?'}:** ${l.text}`)].join('\n\n') + '\n';

// The waveform of the whole podcast, from its clips decoded in the browser once (kept while the page is open).
const waves = new Map<string, number[]>();
function useWaveform(base: string, p: Podcast, version?: number) {
  const suffix = version ? `?v=${version}` : '';
  const cacheKey = `${base}${suffix}`;
  const [bars, setBars] = useState(() => waves.get(cacheKey) ?? null);
  useEffect(() => {
    const cached = waves.get(cacheKey) ?? null;
    setBars(cached);
    if (!p.audio || cached) return;
    let gone = false;
    const ac = new AbortController(); // leaving the podcast stops the downloads of the clips not fetched yet
    void (async () => {
      const ctx = new OfflineAudioContext(1, 1, 44_100);
      const clips: { samples: Float32Array; ms: number }[] = [];
      for (const [i, l] of p.lines.entries()) {
        const sound = await ctx.decodeAudioData(await (await fetch(`${base}/audio/${i}${suffix}`, { signal: ac.signal })).arrayBuffer());
        if (gone) return;
        clips.push({ samples: sound.getChannelData(0), ms: l.ms ?? sound.duration * 1000 });
      }
      const b = waveBars(clips, BARS);
      waves.set(cacheKey, b);
      setBars(b);
    })().catch(() => {}); // no waveform: the bars stay as placeholders, the sound still plays
    return () => {
      gone = true;
      ac.abort();
    };
  }, [base, cacheKey, p, suffix]);
  return bars;
}

// Bars like a sound editor's, the part already heard in colour; click or drag on them to seek.
function Waveform({ bars, at, onSeek }: { bars: number[] | null; at: number; onSeek: (fraction: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const seek = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (x - r.left) / r.width)));
  };
  const shown = bars ?? Array.from({ length: BARS }, (_, i) => 0.25 + 0.2 * Math.abs(Math.sin(i * 0.7)) + 0.1 * Math.abs(Math.sin(i * 2.3)));
  return (
    <div
      ref={box}
      role="slider"
      aria-label="Position"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(at * 100)}
      tabIndex={0}
      onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), seek(e.clientX))}
      onPointerMove={(e) => e.buttons === 1 && seek(e.clientX)}
      onKeyDown={(e) => (e.key === 'ArrowRight' ? onSeek(Math.min(1, at + 0.02)) : e.key === 'ArrowLeft' && onSeek(Math.max(0, at - 0.02)))}
      className={cn('flex h-36 w-full cursor-pointer touch-none items-center gap-[2px] rounded-lg bg-slate-900 px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-slate-950', !bars && 'animate-pulse')}
    >
      {shown.map((v, i) => (
        <span key={i} className={cn('min-w-px flex-1 rounded-full transition-colors', (i + 0.5) / shown.length <= at ? 'bg-sky-400' : 'bg-white/80')} style={{ height: `${Math.max(4, v * 94)}%` }} />
      ))}
    </div>
  );
}

// A podcast: the sound on one side (waveform, play, speed, volume), the script on the other with the line being said lit
// up. One clip per line (server chat/studio.ts), played one after another. `base`: the output's address.
export default function PodcastPlayer({ base, title, p, version }: { base: string; title: string; p: Podcast; version?: number }) {
  const audio = useRef<HTMLAudioElement>(null);
  const next = useRef<HTMLAudioElement | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState(0); // the line playing
  const [offset, setOffset] = useState(0); // ms into it
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState('1');
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const bars = useWaveform(base, p, version);
  const recorded = !!p.audio;
  const starts = p.lines.reduce<number[]>((s, _l, i) => [...s, i ? s[i - 1] + (p.lines[i - 1].ms ?? 0) : 0], []);
  const total = p.lines.reduce((n, l) => n + (l.ms ?? 0), 0);
  const suffix = version ? `?v=${version}` : '';
  const clip = (i: number) => `${base}/audio/${i}${suffix}`;
  const speaker = p.lines[at]?.speaker;

  // a new line: its clip, from `seek` ms in, and the one after it loaded meanwhile so there is no gap
  const go = (i: number, seek = 0, play = playing) => {
    const a = audio.current;
    if (!a || !p.lines[i]) return;
    setAt(i);
    setOffset(seek);
    a.src = clip(i);
    a.playbackRate = Number(rate);
    a.currentTime = seek / 1000;
    if (play) void a.play().catch(() => setPlaying(false));
    if (p.lines[i + 1]) (next.current ??= new Audio()).src = clip(i + 1);
  };
  useEffect(() => {
    if (!recorded || !audio.current) return;
    audio.current.pause();
    audio.current.src = `${base}/audio/0${suffix}`;
    next.current = null;
    setAt(0);
    setOffset(0);
    setPlaying(false);
  }, [base, recorded, suffix]);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = Number(rate);
  }, [rate]);
  useEffect(() => {
    if (!audio.current) return;
    audio.current.volume = volume;
    audio.current.muted = muted;
  }, [volume, muted]);
  useEffect(() => {
    list.current?.querySelector(`[data-line="${at}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [at]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (playing) a.pause();
    else void a.play().catch(() => setPlaying(false));
  };
  const seekTo = (ms: number) => {
    const i = Math.max(0, starts.findLastIndex((s) => s <= ms));
    go(i, Math.min(ms - starts[i], p.lines[i].ms ?? 0));
  };
  const now = (starts[at] ?? 0) + offset;
  const download = () => downloadBlob(`${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'podcast'}.md`, new Blob([podcastMarkdown(title, p)], { type: 'text/markdown' }));
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="grid h-full min-h-0 gap-4 md:grid-cols-2">
      <section aria-label="Audio" className="flex min-h-0 flex-col gap-4 overflow-y-auto rounded-xl border bg-muted/30 p-4">
        <div className="flex flex-wrap gap-2">
          {p.speakers.map((s, i) => (
            <span
              key={i}
              className={cn('rounded-full border bg-background px-3 py-1 text-sm font-medium transition-shadow', COLORS[i % COLORS.length], recorded && playing && speaker === i && cn('ring-2', RINGS[i % RINGS.length]))}
              title={[s.role, s.voice].filter(Boolean).join(' · ')}
            >
              {s.name}
              {s.role && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{s.role}</span>}
            </span>
          ))}
        </div>
        {recorded ? (
          <>
            <audio
              ref={audio}
              preload="auto"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => setOffset(e.currentTarget.currentTime * 1000)}
              onEnded={() => (p.lines[at + 1] ? go(at + 1, 0, true) : (setPlaying(false), go(0, 0, false)))}
            />
            <div className="space-y-1.5">
              <Waveform bars={bars} at={total ? now / total : 0} onSeek={(f) => seekTo(f * total)} />
              <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                <span>{fmtDuration(now)}</span>
                <span>{fmtDuration(total)}</span>
              </div>
            </div>
            <div className="flex items-center justify-center gap-3">
              <Button variant="ghost" size="icon" aria-label="Previous line" disabled={at === 0} onClick={() => go(at - 1)}>
                <SkipBack />
              </Button>
              <Button className="size-12 rounded-full [&_svg]:size-5" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
                {playing ? <Pause /> : <Play />}
              </Button>
              <Button variant="ghost" size="icon" aria-label="Next line" disabled={at >= p.lines.length - 1} onClick={() => go(at + 1)}>
                <SkipForward />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Speed
                <Select value={rate} onValueChange={setRate}>
                  <SelectTrigger size="sm" className="w-24" aria-label="Speed">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RATES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}×
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="flex min-w-40 flex-1 items-center gap-2">
                <Button variant="ghost" size="icon-sm" aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted(!muted)}>
                  <VolumeIcon />
                </Button>
                <Slider aria-label="Volume" min={0} max={100} step={1} value={[muted ? 0 : Math.round(volume * 100)]} onValueChange={([v]) => (setVolume(v / 100), setMuted(v === 0))} />
              </div>
            </div>
            <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">
              <Button variant="outline" size="sm" asChild>
                <a href={`${base}/audio`} download={`${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'podcast'}.${p.audio || 'mp3'}`}>
                  <Download /> Audio ({p.audio})
                </a>
              </Button>
              <Button variant="outline" size="sm" onClick={download}>
                <FileText /> Script (.md)
              </Button>
            </div>
          </>
        ) : (
          <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
            <p>Not read aloud yet: only the script is here. Use Record again in its ⋮ menu once a voice model is picked (Models, Voice tab).</p>
            <Button variant="outline" size="sm" onClick={download}>
              <FileText /> Script (.md)
            </Button>
          </div>
        )}
      </section>
      <section aria-label="Script" className="flex min-h-0 flex-col">
        <ol ref={list} className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {p.lines.map((l, i) => (
            <li key={i} data-line={i}>
              <button
                type="button"
                disabled={!recorded}
                onClick={() => go(i, 0, true)}
                className={cn('w-full rounded-lg px-3 py-2 text-left text-sm leading-relaxed transition-colors enabled:cursor-pointer enabled:hover:bg-accent', recorded && i === at && 'bg-primary/10')}
              >
                <span className={cn('mr-2 font-semibold', COLORS[l.speaker % COLORS.length])}>{p.speakers[l.speaker]?.name}</span>
                {l.text}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
