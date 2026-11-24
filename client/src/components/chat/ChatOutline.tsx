import { useEffect, useState, type RefObject } from 'react';
import type { Message } from '@/types.ts';
import { cn } from '@/lib/utils';

const el = (scroller: HTMLElement, id: string) => scroller.querySelector<HTMLElement>(`[data-msg="${id}"]`);

// Outline of a chat at the left edge: one dot per message you sent. The dot of the part you are reading is the
// brightest; /compact points get a coloured dot. Hovering (or focusing) one highlights it and previews that message; clicking scrolls to it.
// reveal: shows a message the chat has not put in the page yet (ChatView adds older messages as you scroll up).
export default function ChatOutline({ messages, scroller, reveal }: { messages: Message[]; scroller: RefObject<HTMLDivElement | null>; reveal: (id: string) => void }) {
  const mine = messages.filter((m) => m.role === 'user' || m.role === 'summary');
  const users = mine.filter((m) => m.role === 'user');
  const [current, setCurrent] = useState<string | null>(null);
  // The previewed tick and where it is on screen; the preview is fixed-positioned so the scrolling list can't clip it.
  const [hover, setHover] = useState<{ id: string; y: number; left: number } | null>(null);
  const show = (id: string, e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    setHover({ id, y: r.top + r.height / 2, left: r.right + 8 });
  };

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    let frame = 0;
    // The message you are reading: the last one of yours whose top has passed a third of the way down the view.
    const update = () => {
      frame = 0;
      const line = box.getBoundingClientRect().top + box.clientHeight / 3;
      let at = mine[0]?.id ?? null;
      for (const m of mine) {
        const e = el(box, m.id);
        if (e && e.getBoundingClientRect().top <= line) at = m.id;
      }
      setCurrent(at);
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    update();
    box.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      box.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [scroller, mine.map((m) => m.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  if (users.length < 2) return null;

  return (
    // centred with flex, not a transform: a transformed ancestor would anchor the fixed preview to itself
    <div className="pointer-events-none absolute inset-y-0 left-2.5 z-10 flex items-center">
    <nav aria-label="Chat outline" className="pointer-events-auto flex max-h-[70%] flex-col items-center overflow-y-auto py-1 [scrollbar-width:none]">
      {mine.map((m) => {
        const isSummary = m.role === 'summary';
        const text = isSummary ? 'The model gets a summary instead of the messages above this point.' : m.content.trim() || m.attachments.map((a) => a.name).join(', ') || '(empty)';
        const isCurrent = m.id === current;
        const isHover = m.id === hover?.id;
        return (
          <div key={m.id} className="flex items-center justify-center" onMouseEnter={(e) => show(m.id, e.currentTarget)} onMouseLeave={() => setHover(null)}>
            <button
              type="button"
              className="group flex h-3.5 w-5 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none"
              onClick={() => {
                const e = scroller.current && el(scroller.current, m.id);
                if (e) e.scrollIntoView({ behavior: 'smooth', block: 'start' });
                else reveal(m.id);
              }}
              onFocus={(e) => show(m.id, e.currentTarget)}
              onBlur={() => setHover(null)}
              aria-label={isSummary ? 'Go to where the chat was compacted' : `Go to message ${users.indexOf(m) + 1}: ${text.slice(0, 80)}`}
              aria-current={isCurrent ? 'location' : undefined}
            >
              <span
                className={cn(
                  'size-2 rounded-full transition-all duration-150 group-focus-visible:ring-2 group-focus-visible:ring-ring',
                  isHover && 'scale-110',
                  isSummary
                    ? isCurrent
                      ? 'bg-teal-500'
                      : isHover
                        ? 'bg-teal-500/80'
                        : 'bg-teal-500/45'
                    : isCurrent
                      ? 'bg-foreground/85'
                      : isHover
                        ? 'bg-foreground/60'
                        : 'bg-muted-foreground/30',
                )}
              />
            </button>
            {isHover && (
              <div
                role="tooltip"
                className="pointer-events-none fixed z-50 w-80 max-w-[calc(100vw-5rem)] -translate-y-1/2 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
                style={{ top: hover!.y, left: hover!.left }}
              >
                <div className="mb-1 text-xs text-muted-foreground">
                  {isSummary ? 'Compacted' : `Message ${users.indexOf(m) + 1}/${users.length}`}
                </div>
                <p className="line-clamp-6 break-words whitespace-pre-wrap">{text}</p>
              </div>
            )}
          </div>
        );
      })}
    </nav>
    </div>
  );
}
