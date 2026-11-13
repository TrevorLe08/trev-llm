import { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useStore } from '@/state/store.ts';
import { conversationQuery } from '@/api/queries.ts';
import Composer from '@/components/chat/Composer.tsx';
import MessageItem from '@/components/chat/MessageItem.tsx';
import { askedIn } from '@/lib/ask.ts';
import ChatOutline from '@/components/chat/ChatOutline.tsx';
import RisingText from '@/components/layout/RisingText.tsx';

// The new chat's heading, one picked each time: a study app's opening line.
const GREETINGS = [
  'What are we learning today?',
  'Ask away, I am listening.',
  'Where shall we begin?',
  'A question, a draft or a doubt?',
  "Let's make sense of it together.",
  "What's on your mind today?",
  'Explain it, sum it up, or quiz me?',
  'Ready when you are.',
  'Stuck on something? Tell me.',
  'What would you like to understand better?',
];

const PAGE = 20;

export default function ChatView({ conversationId }: { conversationId?: string }) {
  const { data: current } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId });
  const name = useStore((s) => s.profile.name);
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // Follow new content only while the user is already at the bottom. Listening to the store directly (not
  // re-rendering this list on every streamed frame) keeps long chats smooth; rAF waits for the DOM update.
  useEffect(() => {
    const follow = () =>
      requestAnimationFrame(() => {
        const el = scroller.current;
        if (el && stick.current) el.scrollTop = el.scrollHeight;
      });
    follow();
    return useStore.subscribe((s, prev) => s.streaming !== prev.streaming && follow());
  }, [current]);

  const messages = conversationId ? (current?.messages ?? []) : [];
  const lastSummary = messages.findLastIndex((m) => m.role === 'summary' && m.content.trim());

  // Like a feed: only some messages are in the page, the latest PAGE at first; nearing the top adds the PAGE before
  // them, nearing the bottom the PAGE after (after a jump back with the outline). A long chat would otherwise lay out
  // every reply's markdown, code and math at once. The window holds until the chat gets a new last message (sent,
  // regenerated): then it is the latest PAGE again, at the bottom.
  const lastId = messages.at(-1)?.id;
  const [win, setWin] = useState<{ id?: string; last?: string; start: number; end: number | null }>({ start: 0, end: null });
  const mine = win.id === conversationId && win.last === lastId;
  const start = mine ? Math.min(win.start, Math.max(0, messages.length - PAGE)) : Math.max(0, messages.length - PAGE);
  const end = mine && win.end !== null && win.end < messages.length ? win.end : messages.length;
  const more = (s: number, e: number) => setWin({ id: conversationId, last: lastId, start: s, end: e >= messages.length ? null : e });
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  // How far the view is from the bottom, kept on every scroll: older messages added above leave it unchanged.
  const fromBottom = useRef(0);
  const adding = useRef(false);
  const [jump, setJump] = useState<string | null>(null);

  useLayoutEffect(() => {
    stick.current = true; // a new message: back to the bottom
  }, [lastId]);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    // made again after each page, so an end still in reach right after one loads the next
    const io = new IntersectionObserver(
      (entries) => {
        // a transition: React lays out the added messages in pieces, so scrolling does not stall while they appear
        if (entries.some((e) => e.isIntersecting && e.target === top.current)) {
          adding.current = true;
          startTransition(() => more(Math.max(0, start - PAGE), end));
        } else if (entries.some((e) => e.isIntersecting && e.target === bottom.current)) startTransition(() => more(start, end + PAGE));
      },
      { root: box, rootMargin: '1500px 0px' },
    );
    // after the first scroll to the bottom (its frame is queued first): at scrollTop 0 the top would count as reached
    const frame = requestAnimationFrame(() => {
      if (start > 0 && top.current) io.observe(top.current);
      if (end < messages.length && bottom.current) io.observe(bottom.current);
    });
    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
    };
  }, [conversationId, lastId, start, end]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && adding.current) box.scrollTop = box.scrollHeight - fromBottom.current;
    adding.current = false;
    if (jump) scroller.current?.querySelector(`[data-msg="${jump}"]`)?.scrollIntoView({ block: 'start' });
    setJump(null);
  }, [start, jump]);

  // The outline can point at a message not in the page: show the PAGE from there, then scroll to it.
  const reveal = (id: string) => {
    const i = messages.findIndex((m) => m.id === id);
    if (i < 0) return;
    stick.current = false;
    more(i, i + PAGE);
    setJump(id);
  };

  // New chat: greeting with the composer centred under it; it moves to the bottom once the chat starts.
  if (!conversationId)
    return (
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-7 pb-[14vh]">
        <div className="flex flex-col items-center gap-1.5 px-4 text-center">
          {name && (
            <p className="text-lg text-muted-foreground">
              <RisingText text={`Hi ${name}`} />
            </p>
          )}
          <h1 className="text-3xl font-semibold tracking-[-0.025em] text-balance sm:text-[2.5rem]">
            <RisingText text={greeting} delay={name ? 140 : 0} />
          </h1>
        </div>
        <div className="w-full max-w-3xl">
          <Composer />
        </div>
      </div>
    );

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        // relative: absolutely placed things in answers (KaTeX's screen-reader copy, sr-only labels) stay inside the scroller;
        // placed against the box around it, they were not clipped and made the whole page scroll
        className="relative h-full overflow-y-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          fromBottom.current = el.scrollHeight - el.scrollTop;
          stick.current = end === messages.length && fromBottom.current - el.clientHeight < 80;
        }}
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-8 px-6 py-8">
          <div ref={top} aria-hidden />
          {messages.map((m, i) =>
            i < start || i >= end ? null : // messages before the latest /compact summary are only shown, no longer sent to the model
            i < lastSummary ? (
              <div key={m.id} className="opacity-60 transition-opacity hover:opacity-100">
                <MessageItem m={m} isLast={false} asked={m.role === 'user' ? askedIn(messages[i - 1]) : undefined} />
              </div>
            ) : (
              <MessageItem key={m.id} m={m} isLast={i === messages.length - 1} asked={m.role === 'user' ? askedIn(messages[i - 1]) : undefined} />
            ),
          )}
          <div ref={bottom} aria-hidden />
        </div>
      </div>
      <ChatOutline messages={messages} scroller={scroller} reveal={reveal} />
      </div>
      <Composer conversationId={conversationId} />
    </div>
  );
}
