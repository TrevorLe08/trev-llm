import { useState } from 'react';
import { cn } from '@/lib/utils';

// Light drifting under a grid of dots while a picture is made (index.css, .making). Three colours a moment apart: white
// where they overlap, tinted at the edges.
export function Waves({ leaving }: { leaving?: boolean }) {
  const [at] = useState(() => Math.random() * -20); // cards next to each other do not move in step
  return (
    <span aria-hidden className={cn('making', leaving && 'making-leave')} style={{ '--at': `${at}s` } as React.CSSProperties}>
      <span className="making-dots">
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

// A picture or clip that may still be on its way: the waves, then it spreads out from the middle, blurred at first.
// One that was there already just shows.
export default function Made({ running, src, video, alt = '', fit = 'cover', onRatio, ...player }: { running: boolean; src?: string; video?: boolean; alt?: string; fit?: 'cover' | 'contain'; onRatio?: (r: number) => void } & Pick<React.ComponentProps<'video'>, 'controls' | 'autoPlay' | 'loop'>) {
  const [phase, setPhase] = useState<'making' | 'reveal' | 'shown'>(running ? 'making' : 'shown');
  if (running && phase !== 'making') setPhase('making');
  const ready = (w: number, h: number) => {
    if (w && h) onRatio?.(w / h);
    if (phase === 'making') setPhase('reveal');
  };
  const look = cn('size-full', fit === 'cover' ? 'object-cover' : 'object-contain', phase === 'making' && 'opacity-0', phase === 'reveal' && 'made-in');
  const show = !running && src;
  return (
    <span className={cn('absolute inset-0 isolate block overflow-hidden rounded-[inherit]', phase === 'reveal' && 'made')} onAnimationEnd={(e) => e.target === e.currentTarget && setPhase('shown')}>
      {show && !video && <img key={src} src={src} alt={alt} onLoad={(e) => ready(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} onError={() => setPhase('shown')} className={look} />}
      {show && video && <video key={src} src={src} aria-label={alt} muted={!player.controls} playsInline preload="metadata" {...player} onLoadedData={(e) => ready(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} onError={() => setPhase('shown')} className={look} />}
      {phase !== 'shown' && <Waves leaving={phase === 'reveal'} />}
      {phase === 'reveal' && <span aria-hidden className="made-sparks" />}
    </span>
  );
}
