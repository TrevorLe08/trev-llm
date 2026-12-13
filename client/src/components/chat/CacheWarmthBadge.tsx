import { useEffect, useState } from 'react';
import { ANTHROPIC_CACHE_TTL_MS, cacheWarmth, IMPLICIT_COLD_MS } from '@/lib/cost.ts';
import { cn } from '@/lib/utils';
import type { Provider } from '@/types.ts';

const DOT: Record<'warm' | 'cooling' | 'cold', string> = {
  warm: 'bg-emerald-500',
  cooling: 'bg-amber-500',
  cold: 'bg-muted-foreground/50',
};

const PILL: Record<'warm' | 'cooling' | 'cold', string> = {
  warm: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  cooling: 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  cold: 'border-border bg-muted/60 text-muted-foreground',
};

/**
 * Isolated cache-warmth / TTL badge so per-second or periodic ticks only re-render the badge itself.
 * Anthropic direct shows an exact 5:00 -> 0:00 countdown; OpenAI/Gemini gateways show estimated warmth when cached > 0.
 */
export default function CacheWarmthBadge({
  providerKind,
  lastAt,
  hasCached,
  className,
}: {
  providerKind?: Provider['kind'];
  lastAt?: number;
  hasCached: boolean;
  className?: string;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const current = Date.now();
    setNow(current);
    if (!lastAt || !providerKind || providerKind === 'llamacpp') return;
    const isAnthropic = providerKind === 'anthropic';
    if (!isAnthropic && !hasCached) return;
    const coldAfter = isAnthropic ? ANTHROPIC_CACHE_TTL_MS : IMPLICIT_COLD_MS + 1;
    if (current - lastAt >= coldAfter) return;
    const step = isAnthropic ? 1000 : 15_000;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t - lastAt >= coldAfter) clearInterval(timer);
    }, step);
    return () => clearInterval(timer);
  }, [providerKind, lastAt, hasCached]);

  const warmth = cacheWarmth({ providerKind, lastAt, hasCached, now });
  if (!warmth) return null;

  return (
    <span
      title={warmth.title}
      className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums', PILL[warmth.state], className)}
    >
      <span className={cn('size-1.5 shrink-0 rounded-full', DOT[warmth.state])} aria-hidden="true" />
      {warmth.label}
    </span>
  );
}
