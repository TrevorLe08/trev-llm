import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { useStore, type Streaming } from '@/state/store.ts';

export type MascotState = 'idle' | 'blink' | 'thinking' | 'typing' | 'happy' | 'sleepy';

export const MASCOT_SPRITES: Record<MascotState, { src: string; frames: number; label: string }> = {
  idle: { src: '/mascot/idle.png', frames: 8, label: 'Idle' },
  blink: { src: '/mascot/blink.png', frames: 8, label: 'Blink' },
  thinking: { src: '/mascot/thinking.png', frames: 8, label: 'Thinking' },
  typing: { src: '/mascot/typing.png', frames: 8, label: 'Working' },
  happy: { src: '/mascot/happy.png', frames: 8, label: 'Happy' },
  sleepy: { src: '/mascot/sleepy.png', frames: 16, label: 'Sleepy' },
};

let preloaded = false;
function preloadSprites() {
  if (preloaded || typeof Image === 'undefined') return;
  preloaded = true;
  for (const spec of Object.values(MASCOT_SPRITES)) {
    const img = new Image();
    img.src = spec.src;
  }
}

/** Derives the mascot animation state from live stream, celebration, typing, and idle timers. */
export function derivePetState(opts: {
  streaming: Streaming | null;
  conversationId?: string;
  celebrating: boolean;
  blinking: boolean;
  sleepy: boolean;
  userTyping: boolean;
}): MascotState {
  if (opts.streaming && (!opts.conversationId || opts.streaming.conversationId === opts.conversationId)) {
    const lastRound = opts.streaming.rounds.at(-1);
    if (!opts.streaming.phase && (!!lastRound?.content || !!lastRound?.calls.some((c) => c.status === 'running'))) {
      return 'typing';
    }
    return 'thinking';
  }
  if (opts.celebrating) return 'happy';
  if (opts.userTyping) return 'typing';
  if (opts.sleepy) return 'sleepy';
  if (opts.blinking) return 'blink';
  return 'idle';
}

/** Renders the animated banana cat sprite sheet for a given state at `fps`. */
export function Mascot({
  state = 'idle',
  fps = 8,
  className,
  title = 'Trev, the banana cat',
}: {
  state?: MascotState;
  fps?: number;
  className?: string;
  title?: string;
}) {
  useEffect(() => {
    preloadSprites();
  }, []);

  const spec = MASCOT_SPRITES[state];
  return (
    <span role="img" aria-label={title} className={cn('relative inline-block size-[68px] shrink-0 overflow-hidden select-none', className)}>
      <img
        key={state}
        src={spec.src}
        alt=""
        draggable={false}
        className="mascot-strip block h-full max-w-none"
        style={{
          width: `${spec.frames * 100}%`,
          animation: `mascot-strip ${spec.frames / fps}s steps(${spec.frames}, end) infinite`,
        }}
      />
    </span>
  );
}

/** Interactive mascot perched on the chat bar, reacting to AI streaming, user typing, and idle time. */
export function ComposerPet({ conversationId, typing = false }: { conversationId?: string; typing?: boolean }) {
  const showPet = useStore((s) => s.showPet);
  const streaming = useStore((s) => (s.streaming && (!conversationId || s.streaming.conversationId === conversationId) ? s.streaming : null));

  const [celebrating, setCelebrating] = useState(false);
  const [sleepy, setSleepy] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [activity, setActivity] = useState(0);

  const wasStreaming = useRef(false);
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const celebrate = useCallback((ms: number) => {
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    setCelebrating(true);
    celebrateTimer.current = setTimeout(() => {
      setCelebrating(false);
      celebrateTimer.current = null;
    }, ms);
  }, []);

  useEffect(
    () => () => {
      if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (streaming) {
      wasStreaming.current = true;
      setSleepy(false);
      setCelebrating(false);
      if (celebrateTimer.current) {
        clearTimeout(celebrateTimer.current);
        celebrateTimer.current = null;
      }
    } else if (wasStreaming.current) {
      wasStreaming.current = false;
      celebrate(3000);
    }
  }, [streaming, celebrate]);

  useEffect(() => {
    if (!showPet || streaming || typing || celebrating) {
      setSleepy(false);
      return;
    }
    const timer = setTimeout(() => setSleepy(true), 45_000);
    return () => clearTimeout(timer);
  }, [showPet, streaming, typing, celebrating, activity]);

  useEffect(() => {
    if (!showPet || streaming || celebrating || typing || sleepy) {
      setBlinking(false);
      return;
    }
    let offTimer: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setBlinking(true);
      offTimer = setTimeout(() => setBlinking(false), 1000);
    }, 8000);
    return () => {
      clearInterval(interval);
      if (offTimer) clearTimeout(offTimer);
    };
  }, [showPet, streaming, celebrating, typing, sleepy]);

  if (!showPet) return null;

  const state = derivePetState({ streaming, conversationId, celebrating, blinking, sleepy, userTyping: typing });
  const pet = () => {
    setSleepy(false);
    setActivity((n) => n + 1);
    celebrate(2500);
  };

  return (
    <button
      type="button"
      onClick={pet}
      className="pointer-events-auto absolute right-5 bottom-[calc(100%-6px)] z-10 cursor-pointer rounded-full transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`Trev (${MASCOT_SPRITES[state].label}) — click to pet`}
      title={`Trev · ${MASCOT_SPRITES[state].label} (click to pet)`}
    >
      <Mascot state={state} fps={8} className="size-14 sm:size-[68px]" />
    </button>
  );
}
