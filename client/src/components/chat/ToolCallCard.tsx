import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router';
import type { ToolCall } from '@/types.ts';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { Code } from '@/components/chat/Markdown.tsx';
import { useNow } from '@/lib/use-now';
import { cn, fmtDuration } from '@/lib/utils';
import { toolAction } from '@/lib/tool-label.ts';
import { searchHits, toolParts } from '@/lib/tool-view.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import ZoomImage from '@/components/chat/ZoomImage.tsx';

// Lines a change adds and removes, in green and red ("+14 −2"); nothing when both are 0.
export const LineCounts = ({ add = 0, del = 0 }: { add?: number; del?: number }) =>
  add + del > 0 && (
    <span className="shrink-0 tabular-nums">
      {add > 0 && <span className="text-green-600 dark:text-green-500">+{add}</span>}
      {add > 0 && del > 0 && ' '}
      {del > 0 && <span className="text-red-600 dark:text-red-400">−{del}</span>}
    </span>
  );

// A step's screenshot: a small picture at the end of its line; hover shows it larger, a click opens it full size.
export const ShotThumb = ({ id, alt }: { id: string; alt: string }) => (
  <span className="group/shot relative flex shrink-0">
    <ZoomImage src={`/api/uploads/${id}`} alt={alt} className="h-6 w-10 rounded border bg-muted object-cover object-top transition-colors group-hover/shot:border-primary" />
    <img src={`/api/uploads/${id}`} alt="" aria-hidden className="pointer-events-none absolute top-full right-0 z-50 mt-1.5 hidden w-96 max-w-[70vw] rounded-lg border bg-background shadow-xl pointer-fine:group-hover/shot:block" />
  </span>
);

// One tool call as a line of the reply's steps ("Edited notes.md +14 −14"), without a box: click it for what it read,
// ran, changed or found, as code blocks (lib/tool-view.ts). A call waiting for approval shows them; its Allow / Deny is on the card above the chat box (AskCard).
export default function ToolCallCard({ call, live }: { call: ToolCall; live: boolean }) {
  const act = toolAction(call);
  const waiting = live && call.status === 'pending';
  const [open, setOpen] = useState(false);
  const [, setParams] = useSearchParams();
  const running = call.status === 'running';
  const now = useNow(live && running && !!call.startedAt);
  const shown = open || waiting;
  const failed = call.status === 'error' || call.status === 'denied';
  const parts = useMemo(() => (shown ? toolParts(call) : []), [shown, call]);
  const found = searchHits(call); // "3 matches in 2 files", and where it looked

  return (
    <div className="w-full text-sm">
      <div className="flex items-center gap-2">
        <button
          className={cn('group/call flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 py-0.5 text-left text-muted-foreground transition-colors hover:text-foreground', failed && 'text-destructive/80 hover:text-destructive')}
          onClick={() => setOpen(!open)}
          aria-expanded={shown}
          title={call.name}
        >
          <span className="shrink-0">{act.verb}</span>
          {act.file && act.target && <FileIcon name={act.target} className="size-4" />}
          {act.target && <span className={cn('min-w-0 truncate', !failed && 'text-foreground/80')}>{act.target}</span>}
          {act.lines && <span className="shrink-0 tabular-nums">{act.lines}</span>}
          {found && <span className="shrink-0">· {found.note}</span>}
          {!failed && <LineCounts add={act.add} del={act.del} />}
          {running && (
            <span className="flex shrink-0 items-center gap-1 tabular-nums">
              <Spinner kind="tool" className="size-3.5" />
              {call.startedAt && fmtDuration(now - call.startedAt)}
            </span>
          )}
          {call.status === 'pending' && <span className="shrink-0 text-amber-600 dark:text-amber-400">· awaiting approval above the chat box</span>}
          {failed && <span className="shrink-0">· {call.status === 'denied' ? 'denied' : 'failed'}</span>}
          <ChevronRight className={cn('size-3.5 shrink-0 transition-[transform,opacity] pointer-fine:opacity-0 pointer-fine:group-hover/call:opacity-100', shown && 'rotate-90 pointer-fine:opacity-100')} />
        </button>
        {/* a browser step's picture opens the browser view beside the chat at that step (ChatPage, ?browser=) */}
        {call.shot &&
          (call.name.startsWith('browser_') ? (
            <button className="shrink-0 cursor-pointer" onClick={() => setParams((p) => (p.set('browser', call.id), p), { replace: true })} aria-label="See this step in the browser view" title="See this step in the browser view">
              <img src={`/api/uploads/${call.shot}`} alt="" className="h-6 w-10 rounded border bg-muted object-cover object-top transition-colors hover:border-primary" />
            </button>
          ) : (
            <ShotThumb id={call.shot} alt={`Screenshot of ${act.target || call.name}`} />
          ))}
      </div>
      {shown && (
        <div className="mt-1 mb-2 space-y-2">
          <div className="text-xs text-muted-foreground">
            {call.name}
            {call.ms !== undefined && ` · ${fmtDuration(call.ms)}`}
            {found?.where}
          </div>
          {parts.map(({ failed: bad, label, ...p }, i) => (
            <div key={i}>
              {label && <div className="mb-1 truncate font-mono text-xs text-muted-foreground">{label}</div>}
              <Code {...p} bare className={cn('my-0 text-xs [&_pre]:max-h-72 [&_pre]:overflow-y-auto [&_pre]:py-3', bad && 'border-destructive/50 dark:border-destructive/50')} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
