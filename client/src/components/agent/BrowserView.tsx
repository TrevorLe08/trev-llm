import { ArrowLeft, ArrowRight, Globe, RotateCw, Square, X } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { stop } from '@/state/chat.ts';
import { useState, type ReactNode } from 'react';
import { argsOf, browserBusy, toolAction } from '@/lib/tool-label.ts';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import type { ConvView, ToolCall } from '@/types.ts';

// The page an agent run works on (server agent/browser.ts), drawn as a browser: its address, the page live, and what
// the agent is doing.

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

// The page live while the browser is open (a stream of pictures from the server, the agent's pointer drawn in it), else
// the last picture a step left. What each step did is in the reply's steps; over the page only what it does now.
export default function BrowserView({ conversationId, steps, busy, onClose }: { conversationId: string; steps: ToolCall[]; busy: boolean; onClose: () => void }) {
  const step = steps.at(-1);
  const pictured = steps.findLast((c) => c.shot);
  const page = pageOf(steps.findLast((c) => pageOf(c)));
  const working = !!step && browserBusy(step);
  // the run goes on after its last browser step: the model is thinking about what it saw (or doing something else)
  const thinking = busy && !!step && !working;
  const thought = useThought(thinking);
  // the stream of the page the latest browser_open opened; a new one connects again, and a closed page (404) falls back to the picture
  const opened = steps.findLast((c) => c.name === 'browser_open' && c.status === 'done')?.id;
  const [failed, setFailed] = useState<string>();
  const live = !!opened && failed !== opened;
  const alt = page ? `The page ${page.title}` : 'The page the agent opened';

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
      {/* the address bar: only a picture of one, the user does not browse here */}
      <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
        <span aria-hidden className="flex text-muted-foreground/50 [&_svg]:m-1.5 [&_svg]:size-4">
          <ArrowLeft />
          <ArrowRight />
          <RotateCw />
        </span>
        <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3 text-sm" title={page?.url}>
          <Globe className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{page?.url ?? (step ? String(argsOf(step).url ?? '') : '')}</span>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-auto bg-muted/30">
        {live ? (
          <img key={opened} src={`/api/conversations/${conversationId}/browser?open=${opened}`} alt={alt} className="block h-auto w-full" onError={() => setFailed(opened)} />
        ) : pictured?.shot ? (
          <img src={`/api/uploads/${pictured.shot}`} alt={alt} className="block h-auto w-full" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">
            {working ? <Spinner kind="tool" className="size-6" /> : <Globe className="size-6" />}
            {working ? 'Opening the page…' : 'No page opened yet.'}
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
