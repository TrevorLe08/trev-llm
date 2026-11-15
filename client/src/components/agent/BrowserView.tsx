import { ArrowLeft, ArrowRight, Globe, RotateCw, Square, X } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { stop } from '@/state/chat.ts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { argsOf, browserBusy, toolAction } from '@/lib/tool-label.ts';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import type { ConvView, ToolCall } from '@/types.ts';

// The page an agent run works on (server agent/browser.ts), as a browser both the user and the agent use: its address,
// the page live, and what the agent is doing.

// Every browser step of a run, the ones of the reply being written too.
export function useBrowserSteps(conversationId: string, data?: ConvView) {
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const rounds = (data?.messages ?? []).filter((m) => m.role === 'assistant').flatMap((m) => (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])));
  if (streaming && !data?.messages.some((m) => m.id === streaming.id)) rounds.push(...streaming.rounds);
  return rounds.flatMap((r) => r.calls).filter((c) => c.name.startsWith('browser_'));
}

// What a step's result says about the page: its title and address ("Title · http://…", its first or second line).
export function pageOf(c: ToolCall | undefined) {
  const line = (c?.result ?? '').split('\n').find((l) => / · (https?|file|about):/.test(l));
  const at = line?.lastIndexOf(' · ') ?? -1;
  return line && at >= 0 ? { title: line.slice(0, at), url: line.slice(at + 3) } : null;
}

const label = (c: ToolCall) => {
  const a = toolAction(c);
  return a.verb.endsWith('·') ? a.target : `${a.verb} ${a.target}`.trim();
};

type PageState = { open: false } | { open: true; n: number; url: string; title: string; refused?: string };
type Input =
  | { kind: 'open'; url: string }
  | { kind: 'back' | 'forward' | 'reload' }
  | { kind: 'mouse'; type: 'down' | 'up' | 'move'; x: number; y: number; button?: string; count?: number }
  | { kind: 'wheel'; x: number; y: number; dx: number; dy: number }
  | { kind: 'key'; type: 'down' | 'up'; key: string }
  | { kind: 'text'; text: string }
  | { kind: 'size'; width: number; height: number; scale: number };
const BUTTONS = ['left', 'middle', 'right'];
const pageKey = (id: string) => ['browser', id];

// One after another, as the user did them: a click's down and up never cross. Moves and wheel turns that come while
// one is on its way wait as one (the latest place, the turns added up), so a fast hand never builds a backlog.
let queue = Promise.resolve();
let sending = 0;
let held: { conversationId: string; i: Input } | null = null;
const merges = (i: Input) => (i.kind === 'mouse' && i.type === 'move') || i.kind === 'wheel';
function sendInput(conversationId: string, i: Input) {
  if (merges(i) && sending) {
    const h = held?.conversationId === conversationId && held.i.kind === i.kind ? held.i : null;
    if (held && !h) post(held.conversationId, held.i); // another kind waiting: it goes first
    held = { conversationId, i: h?.kind === 'wheel' && i.kind === 'wheel' ? { ...i, dx: h.dx + i.dx, dy: h.dy + i.dy } : i };
    return queue;
  }
  if (held) post(held.conversationId, held.i);
  return post(conversationId, i);
}
function post(conversationId: string, i: Input) {
  if (held?.i === i) held = null;
  sending++;
  queue = queue
    .then(async () => void (await api(`/conversations/${conversationId}/browser/input`, 'POST', i)))
    .catch((e: Error) => void toast.error(e.message))
    .finally(() => {
      sending--;
      if (!sending && held) post(held.conversationId, held.i);
      if (!['mouse', 'key', 'size', 'wheel'].includes(i.kind)) void queryClient.invalidateQueries({ queryKey: pageKey(conversationId) });
    });
  return queue;
}

// Open an address or a file of the folder in the run's browser (the address bar, the Files tab).
export const openPage = (conversationId: string, url: string) => sendInput(conversationId, { kind: 'open', url });

// The page the run's browser shows, live, its window as big as the view: the user clicks, types, scrolls and opens
// addresses in it as in a browser, on the same page the agent works on (its pointer drawn in it), but not while a run
// goes on: then the page is the agent's. With no page open, the last picture a step left.
export default function BrowserView({ conversationId, steps, busy, onClose }: { conversationId: string; steps: ToolCall[]; busy: boolean; onClose: () => void }) {
  const step = steps.at(-1);
  const pictured = steps.findLast((c) => c.shot);
  const stepPage = pageOf(steps.findLast((c) => pageOf(c)));
  const working = !!step && browserBusy(step);
  // the run goes on after its last browser step: the model is thinking about what it saw (or doing something else)
  const thinking = busy && !!step && !working;
  const thought = useThought(thinking);
  // where the page is now, whoever moved it; a new browser (n) is a new stream
  const state = useQuery({ queryKey: pageKey(conversationId), queryFn: () => api<PageState>(`/conversations/${conversationId}/browser/page`), refetchInterval: 1000 }).data;
  const live = state?.open ? state : null;
  const refused = live?.refused;
  useEffect(() => void (refused && toast(refused)), [refused]); // a link the user clicked that leaves this computer
  const page = live ? { title: live.title, url: live.url } : stepPage;
  const url = page?.url ?? (step ? String(argsOf(step).url ?? '') : '');
  const [draft, setDraft] = useState<string | null>(null); // the address being typed
  const alt = page ? `The page ${page.title}` : 'The page';
  const send = (i: Input) => void sendInput(conversationId, i);
  const mine = !!live && !busy; // the user's hands on the page

  // the page's window takes the view's size, as a browser's does (the server keeps it for a browser not open yet)
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(([e]) => {
      clearTimeout(timer);
      const { width, height } = e.contentRect;
      if (width >= 320 && height >= 240) timer = setTimeout(() => send({ kind: 'size', width: Math.round(width), height: Math.round(Math.min(2000, height)), scale: devicePixelRatio }), 200);
    });
    ro.observe(box.current!);
    return () => (clearTimeout(timer), ro.disconnect());
    // a new browser (n) gets the size again: one the agent opened before the view did
  }, [conversationId, live?.n]);

  const img = useRef<HTMLImageElement>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    // the picture inside the box (object-contain), which has bands beside it until the window has the view's size
    const el = img.current!;
    const r = el.getBoundingClientRect();
    const k = Math.min(r.width / (el.naturalWidth || r.width), r.height / (el.naturalHeight || r.height));
    const [w, h] = [(el.naturalWidth || r.width) * k, (el.naturalHeight || r.height) * k];
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - r.left - (r.width - w) / 2) / w), y: clamp((e.clientY - r.top - (r.height - h) / 2) / h) };
  };
  // pointer events carry no click count: a second press soon after and near the first is a double click
  const last = useRef({ t: 0, x: 0, y: 0, count: 1 });
  const held = useRef(new Map<string, string>()); // keys down (by code) with the name sent, to let go of the same one
  const nav = 'flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent [&_svg]:size-4';

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-background">
      {/* the tab strip, as a browser's */}
      <div className="flex h-10 shrink-0 items-end gap-1 border-b bg-muted/60 px-2">
        <div className="flex h-8 max-w-72 min-w-0 items-center gap-2 rounded-t-lg border border-b-0 bg-background px-3 text-xs">
          {working ? <Spinner kind="tool" className="size-3.5 shrink-0" /> : <Globe className="size-3.5 shrink-0 text-muted-foreground" />}
          <span className="truncate font-medium">{page?.title || 'New tab'}</span>
        </div>
        {busy && (
          <span className="mb-2 ml-2 flex shrink-0 items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
            <span className="size-1.5 animate-pulse rounded-full bg-current" /> Live
          </span>
        )}
        <button className="mb-1 ml-auto flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground" onClick={onClose} aria-label="Close the browser view" title="Close the browser view">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
        <button className={nav} disabled={!mine} onClick={() => send({ kind: 'back' })} aria-label="Back" title="Back">
          <ArrowLeft />
        </button>
        <button className={nav} disabled={!mine} onClick={() => send({ kind: 'forward' })} aria-label="Forward" title="Forward">
          <ArrowRight />
        </button>
        <button className={nav} disabled={!mine} onClick={() => send({ kind: 'reload' })} aria-label="Reload" title="Reload">
          <RotateCw />
        </button>
        <form
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3 text-sm focus-within:ring-2 focus-within:ring-ring"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft?.trim()) send({ kind: 'open', url: draft.trim() });
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <Globe className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-default"
            value={draft ?? url}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => (setDraft(url), e.target.select())}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
            placeholder="localhost:5173, or a file of the folder (index.html)"
            aria-label="Address"
            title={url}
            spellCheck={false}
          />
        </form>
      </div>

      <div ref={box} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted/30">
        {live && !mine ? (
          <img src={`/api/conversations/${conversationId}/browser?n=${live.n}`} alt={alt} draggable={false} className="block size-full object-contain select-none" title="The agent is using the page: press Stop to take over" />
        ) : live ? (
          <img
            ref={img}
            src={`/api/conversations/${conversationId}/browser?n=${live.n}`}
            alt={alt}
            tabIndex={0}
            draggable={false}
            className="block size-full cursor-default object-contain outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onPointerDown={(e) => {
              e.preventDefault(); // no picture drag, no text selected around it
              e.currentTarget.focus();
              e.currentTarget.setPointerCapture(e.pointerId);
              const l = last.current;
              const count = performance.now() - l.t < 500 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 6 ? Math.min(3, l.count + 1) : 1;
              last.current = { t: performance.now(), x: e.clientX, y: e.clientY, count };
              send({ kind: 'mouse', type: 'down', ...at(e), button: BUTTONS[e.button] ?? 'left', count });
            }}
            onPointerUp={(e) => send({ kind: 'mouse', type: 'up', ...at(e), button: BUTTONS[e.button] ?? 'left', count: last.current.count })}
            onPointerMove={(e) => send({ kind: 'mouse', type: 'move', ...at(e) })}
            onWheel={(e) => send({ kind: 'wheel', ...at(e), dx: e.deltaX, dy: e.deltaY })}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return; // the paste event brings the text
              e.preventDefault();
              e.stopPropagation(); // the app's own shortcuts do not run while the page has the keys
              if (e.nativeEvent.isComposing) return;
              held.current.set(e.code || e.key, e.key);
              send({ kind: 'key', type: 'down', key: e.key });
            }}
            onKeyUp={(e) => {
              e.preventDefault();
              const key = held.current.get(e.code || e.key);
              if (!key) return;
              held.current.delete(e.code || e.key);
              send({ kind: 'key', type: 'up', key });
            }}
            // keys still down when the view loses focus (Alt+Tab) are let go of, or the page would keep them held
            onBlur={() => {
              held.current.forEach((key) => send({ kind: 'key', type: 'up', key }));
              held.current.clear();
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              if (text) send({ kind: 'text', text });
            }}
          />
        ) : pictured?.shot ? (
          <img src={`/api/uploads/${pictured.shot}`} alt={alt} className="block size-full object-contain" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">
            {working ? <Spinner kind="tool" className="size-6" /> : <Globe className="size-6" />}
            {working ? 'Opening the page…' : 'Type an address on this computer, or a file of the folder, above.'}
          </div>
        )}
        {/* what it does now, or thinks: at the top, wrapped, never cut by the edge */}
        {(working || thinking) && (
          <div className="pointer-events-none absolute inset-x-4 top-3 z-10 flex justify-center">
            {thinking ? <Thinking thought={thought || (step ? `Done: ${label(step)}` : '')} /> : <Pill>{step && label(step)}</Pill>}
          </div>
        )}
        {busy && (
          <button
            className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-red-700"
            onClick={() => void stop()}
            title="Stop the agent run"
          >
            <Square className="size-3.5 fill-current" /> Stop
          </button>
        )}
      </div>
    </div>
  );
}

// What the model is thinking now, while the run goes on after its last browser step: the last line of its reasoning
// (or of the text it writes before its next call) as it streams in, else what it waits on ("Loading the model…").
function useThought(on: boolean) {
  return useStore((s) => {
    if (!on || !s.streaming) return '';
    const r = s.streaming.rounds.at(-1);
    const line = ((r?.reasoning || r?.content) ?? '')
      .split(/\n+/)
      .map((l) => l.replace(/[#*_`>]+/g, '').trim())
      .findLast(Boolean);
    return line ? (line.length > 160 ? `…${line.slice(-160)}` : line) : (s.streaming.phase?.label ?? '');
  });
}

// "Thinking" with its animation, and the thought beside it as it comes.
const Thinking = ({ thought, className }: { thought: string; className?: string }) => (
  <span className={cn('flex max-w-96 items-start gap-2 rounded-lg bg-neutral-900/90 px-2.5 py-1.5 text-xs text-white shadow-lg ring-1 ring-white/10', className)} role="status">
    <Spinner kind="think" className="mt-px size-4 text-sky-300" />
    <span className="min-w-0">
      <span className="thinking-shimmer font-medium">Thinking</span>
      {thought && <span className="mt-0.5 line-clamp-2 text-white/70 italic">{thought}</span>}
    </span>
  </span>
);

// The dark label of the step being done.
const Pill = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={cn('flex max-w-96 items-center gap-1.5 rounded-md bg-neutral-900/90 px-2 py-1 text-xs font-medium text-white shadow-lg ring-1 ring-white/10', className)}>
    <Spinner kind="tool" className="size-3 shrink-0" />
    <span className="line-clamp-2 min-w-0">{children}</span>
  </span>
);
