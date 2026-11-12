import { cn } from '@/lib/utils';
import { BobbingDots } from './bobbing-dots.tsx';
import { BouncingDots } from './bouncing-dots.tsx';
import { Dots } from './dots.tsx';
import { PulsatingDots } from './pulsating-dots.tsx';
import { TripleDotSpinner } from './triple-dot-spinner.tsx';
import { TwinOrbit } from './twin-orbit.tsx';
import { Typing } from './typing.tsx';

// What is going on, so the same thing always looks the same:
//   reply  the AI is writing its answer           typing
//   think  the model is thinking or getting ready  pulsating dots
//   tool   the AI is using its tools              twin orbit
//   helper helpers (sub-agents) are working       triple dot spinner
//   make   the AI makes something: Studio items, pictures, voices, summaries, embeddings   bouncing dots
//   busy   an action you started: saving, uploading, testing, adding       bobbing dots
//   load   the app is loading a page or a list    dots
export type SpinnerKind = 'reply' | 'think' | 'tool' | 'helper' | 'make' | 'busy' | 'load';

// loading-ui loaders (npx shadcn add @loading-ui/<name>), each fitted into the icon-sized box the Spinner takes:
// a row of dots fills its width; the orbiting ones reach about 4x their middle dot, so that dot is a quarter of it.
const LOADERS: Record<SpinnerKind, React.ReactNode> = {
  reply: <Typing className="w-full" />,
  think: <PulsatingDots className="w-[80%]" />, // its dots grow by half
  tool: <TwinOrbit className="size-[24%]" />,
  helper: <TripleDotSpinner className="size-[24%]" />,
  make: <BouncingDots className="w-full" />,
  busy: <BobbingDots className="w-full" />,
  load: <Dots className="w-full" />,
};

// A working indicator the size of an icon (size-4 unless the class says otherwise), in the theme's accent color
// (Settings → Appearance). Not "busy": it mostly sits in a button whose background is that accent, so it takes the
// button's text color instead.
export function Spinner({ kind = 'load', className }: { kind?: SpinnerKind; className?: string }) {
  return <span className={cn('relative inline-flex size-4 shrink-0 items-center justify-center', className, kind !== 'busy' && 'text-primary')}>{LOADERS[kind]}</span>;
}
