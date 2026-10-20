import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useStore } from '@/state/store.ts';
import { conversationQuery } from '@/api/queries.ts';
import Composer from '@/components/chat/Composer.tsx';
import MessageItem from '@/components/chat/MessageItem.tsx';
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
        className="h-full overflow-y-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
          {messages.map((m, i) =>
            // messages before the latest /compact summary are only shown, no longer sent to the model
            i < lastSummary ? (
              <div key={m.id} className="opacity-60 transition-opacity hover:opacity-100">
                <MessageItem m={m} isLast={false} />
              </div>
            ) : (
              <MessageItem key={m.id} m={m} isLast={i === messages.length - 1} />
            ),
          )}
        </div>
      </div>
      <ChatOutline messages={messages} scroller={scroller} />
      </div>
      <Composer conversationId={conversationId} />
    </div>
  );
}
