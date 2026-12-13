import { cn } from '@/lib/utils';
import { PulsatingDots } from './pulsating-dots.tsx';
import { SquareDots } from './square-dots.tsx';

// What is going on, so the same thing always looks the same:
//   reply  the AI is writing its answer           pulsating dots
//   think  the model is thinking or getting ready  pulsating dots
//   tool   the AI is using its tools              square dots (travelling fade)
//   helper helpers (sub-agents) are working       square dots (travelling fade)
//   make   the AI makes something: Studio items, pictures, voices, summaries, embeddings   pulsating dots
//   busy   an action you started: saving, uploading, testing, adding       pulsating dots
//   load   the app is loading a page or a list    pulsating dots
export type SpinnerKind = 'reply' | 'think' | 'tool' | 'helper' | 'make' | 'busy' | 'load';

const LOADERS: Record<SpinnerKind, React.ReactNode> = {
  reply: <PulsatingDots className="w-[80%]" />,
  think: <PulsatingDots className="w-[80%]" />,
  tool: <SquareDots className="size-full" />,
  helper: <SquareDots className="size-full" />,
  make: <PulsatingDots className="w-[80%]" />,
  busy: <PulsatingDots className="w-[80%]" />,
  load: <PulsatingDots className="w-[80%]" />,
};

// A working indicator the size of an icon (size-4 unless the class says otherwise), in the theme's accent color
// (Settings → Appearance). Not "busy": it mostly sits in a button whose background is that accent, so it takes the
// button's text color instead.
export function Spinner({ kind = 'load', className }: { kind?: SpinnerKind; className?: string }) {
  return <span className={cn('relative inline-flex size-4 shrink-0 items-center justify-center', className, kind !== 'busy' && 'text-primary')}>{LOADERS[kind]}</span>;
}
