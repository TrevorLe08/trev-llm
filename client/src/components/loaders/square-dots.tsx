import { cn } from '@/lib/utils';

// Four dots arranged in a 2x2 square with a circular clockwise head-to-tail fade.
export function SquareDots({ className, ...props }: React.ComponentProps<'svg'>) {
  const dots = [
    { cx: 7.5, cy: 7.5, delay: '0s', opacity: 1 },
    { cx: 16.5, cy: 7.5, delay: '-0.825s', opacity: 0.14 },
    { cx: 16.5, cy: 16.5, delay: '-0.55s', opacity: 0.34 },
    { cx: 7.5, cy: 16.5, delay: '-0.275s', opacity: 0.65 },
  ];
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" role="status" aria-label="Loading" className={cn('size-full', className)} {...props}>
      {dots.map((d, i) => (
        <circle
          key={i}
          cx={d.cx}
          cy={d.cy}
          r={2.35}
          className="loading-square-dot"
          style={{
            transformOrigin: `${d.cx}px ${d.cy}px`,
            animationDelay: d.delay,
            ['--static-opacity' as string]: d.opacity,
          }}
        />
      ))}
    </svg>
  );
}
