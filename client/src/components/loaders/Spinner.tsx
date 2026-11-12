import { useState } from 'react';
import { cn } from '@/lib/utils';
import { DotsRing } from './dots-ring.tsx';
import { DualArc } from './dual-arc.tsx';
import { InfinityLoop } from './infinity.tsx';
import { OrbitRing } from './orbit-ring.tsx';
import { Ring } from './ring.tsx';
import { Spokes } from './spokes.tsx';

// loading-ui loaders (npx shadcn add @loading-ui/<name>) that read well at icon size
const LOADERS = [
  (c: string) => <Ring className={c} />,
  (c: string) => <DualArc className={cn(c, 'border-2')} />, // its 5px border fills a 16px circle
  (c: string) => <OrbitRing className={c} />,
  (c: string) => <DotsRing className={c} />,
  (c: string) => <Spokes className={c} />,
  (c: string) => <InfinityLoop className={c} />,
];

// A working indicator that picks one of the loaders when it appears, so runs don't all spin the same way.
export function Spinner({ className }: { className?: string }) {
  const [pick] = useState(() => Math.floor(Math.random() * LOADERS.length));
  return LOADERS[pick](cn('size-4 shrink-0', className));
}
