import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { Podcast } from '@/types.ts';
import { cn, fmtDuration } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const RATES = [1, 1.25, 1.5, 0.75];
const COLORS = ['text-sky-600 dark:text-sky-400', 'text-rose-600 dark:text-rose-400', 'text-emerald-600 dark:text-emerald-400', 'text-amber-600 dark:text-amber-400'];

// The script as Markdown, to keep or print.
export const podcastMarkdown = (title: string, p: Podcast) =>
  [`# ${title}`, '', ...p.lines.map((l) => `**${p.speakers[l.speaker]?.name ?? '?'}:** ${l.text}`)].join('\n\n') + '\n';

// A podcast: one clip per line (server chat/studio.ts), played one after another, the line being said lit up in the
// script below. The bar covers the whole of it, from each line's length. `base`: the output's address.
export default function PodcastPlayer({ base, title, p }: { base: string; title: string; p: Podcast }) {
  const audio = useRef<HTMLAudioElement>(null);
  const next = useRef<HTMLAudioElement | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState(0); // the line playing
  const [offset, setOffset] = useState(0); // ms into it
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const recorded = !!p.audio;
  const starts = p.lines.reduce<number[]>((s, l, i) => [...s, i ? s[i - 1] + (p.lines[i - 1].ms ?? 0) : 0], []);
  const total = p.lines.reduce((n, l) => n + (l.ms ?? 0), 0);
  const clip = (i: number) => `${base}/audio/${i}`;

  // a new line: its clip, from `seek` ms in, and the one after it loaded meanwhile so there is no gap
  const go = (i: number, seek = 0, play = playing) => {
    const a = audio.current;
    if (!a || !p.lines[i]) return;
    setAt(i);
    setOffset(seek);
    a.src = clip(i);
    a.playbackRate = rate;
    a.currentTime = seek / 1000;
    if (play) void a.play().catch(() => setPlaying(false));
    if (p.lines[i + 1]) (next.current ??= new Audio()).src = clip(i + 1);
  };
  useEffect(() => {
    if (recorded && audio.current && !audio.current.src) audio.current.src = clip(0);
  });
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate;
  }, [rate]);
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
    go(i, ms - starts[i]);
  };
  const now = (starts[at] ?? 0) + offset;
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([podcastMarkdown(title, p)], { type: 'text/markdown' }));
    a.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'podcast'}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {recorded ? (
        <div className="shrink-0 space-y-2 rounded-xl border bg-muted/30 p-3">
          <audio
            ref={audio}
            preload="auto"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setOffset(e.currentTarget.currentTime * 1000)}
            onEnded={() => (p.lines[at + 1] ? go(at + 1, 0, true) : (setPlaying(false), go(0, 0, false)))}
          />
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" aria-label="Previous line" disabled={at === 0} onClick={() => go(at - 1)}>
              <SkipBack />
            </Button>
            <Button size="icon" className="rounded-full" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
              {playing ? <Pause /> : <Play />}
            </Button>
            <Button variant="ghost" size="icon" aria-label="Next line" disabled={at >= p.lines.length - 1} onClick={() => go(at + 1)}>
              <SkipForward />
            </Button>
            <span className="w-24 text-xs text-muted-foreground tabular-nums">
              {fmtDuration(now)} / {fmtDuration(total)}
            </span>
            <input type="range" min={0} max={Math.max(1, total)} step={100} value={now} onChange={(e) => seekTo(Number(e.target.value))} aria-label="Position" className="min-w-0 flex-1 accent-primary" />
            <Button variant="ghost" size="sm" className="w-14 tabular-nums" title="Speed" onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])}>
              {rate}×
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {p.speakers.map((s, i) => (
              <span key={i} className={cn('font-medium', COLORS[i % COLORS.length])} title={[s.role, s.voice].filter(Boolean).join(' · ')}>
                {s.name}
              </span>
            ))}
            <span className="ml-auto flex gap-1">
              <Button variant="outline" size="sm" asChild>
                <a href={`${base}/audio`} download>
                  <Download /> Audio ({p.audio})
                </a>
              </Button>
              <Button variant="outline" size="sm" onClick={download}>
                <FileText /> Script (.md)
              </Button>
            </span>
          </div>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          Not read aloud yet: only the script is here. Use Record again in its ⋮ menu once a voice model is picked (Models, Voice tab).
          <Button variant="outline" size="sm" className="ml-auto" onClick={download}>
            <FileText /> Script (.md)
          </Button>
        </div>
      )}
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
    </div>
  );
}
