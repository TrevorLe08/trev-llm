import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { BobbingDots } from './bobbing-dots.tsx';
import { BouncingDots } from './bouncing-dots.tsx';
import { Dots } from './dots.tsx';
import { PulsatingDots } from './pulsating-dots.tsx';
import { TripleDotSpinner } from './triple-dot-spinner.tsx';
import { TwinOrbit } from './twin-orbit.tsx';
import { Typing } from './typing.tsx';

// loading-ui loaders (npx shadcn add @loading-ui/<name>), each fitted into the icon-sized box the Spinner takes:
// a row of dots fills its width; the orbiting ones reach about 4x their middle dot, so that dot is a quarter of it.
const LOADERS = [
  <Dots className="w-full" />,
  <BobbingDots className="w-full" />,
  <BouncingDots className="w-full" />,
  <Typing className="w-full" />,
  <PulsatingDots className="w-[80%]" />, // its dots grow by half
  <TwinOrbit className="size-[24%]" />,
  <TripleDotSpinner className="size-[24%]" />,
];
const SWITCH_MS = 2400; // how long one style runs before the next takes over

// A working indicator the size of an icon (size-4 unless the class says otherwise): it starts on a random style of
// dots and moves on to another every few seconds, for as long as the work lasts.
export function Spinner({ className }: { className?: string }) {
  const [pick, setPick] = useState(() => Math.floor(Math.random() * LOADERS.length));
  useEffect(() => {
    const t = setInterval(() => setPick((i) => (i + 1 + Math.floor(Math.random() * (LOADERS.length - 1))) % LOADERS.length), SWITCH_MS); // never the same one twice
    return () => clearInterval(t);
  }, []);
  return (
    <span key={pick} className={cn('relative inline-flex size-4 shrink-0 items-center justify-center animate-in fade-in-0 duration-300', className)}>
      {LOADERS[pick]}
    </span>
  );
}
