import { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useStore } from '@/state/store.ts';
import { conversationQuery } from '@/api/queries.ts';
import Composer from '@/components/chat/Composer.tsx';
import MessageItem from '@/components/chat/MessageItem.tsx';
import { askedIn } from '@/lib/ask.ts';
import ChatOutline from '@/components/chat/ChatOutline.tsx';

const GREETINGS = [
  'Where should we start?',
  'What would you like to do today?',
  'How can I help?',
  "What's on your mind?",
  'What shall we work on?',
  'Ask me anything.',
  'What will we learn today?',
  'Code, writing or research?',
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
      <div className="relative isolate flex min-w-0 flex-1 flex-col items-center justify-center gap-6 overflow-hidden pb-[12vh]">
        {/* Soft blurred glow behind the greeting. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute top-[42%] left-1/2 h-[38%] w-[55%] max-w-2xl -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/20 blur-[80px] dark:bg-primary/25" />
        </div>
        <div className="flex animate-in flex-col items-center gap-2 px-4 text-center duration-700 fade-in slide-in-from-bottom-2">
          {name && <p className="bg-linear-to-r from-primary to-violet-500 bg-clip-text text-xl font-medium text-transparent">Hi {name}</p>}
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">{greeting}</h1>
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
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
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
