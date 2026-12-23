import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Globe } from 'lucide-react';
import type { ToolCall } from '@/types.ts';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { Code } from '@/components/chat/Markdown.tsx';
import { useNow } from '@/lib/use-now';
import { cn, fmtDuration } from '@/lib/utils';
import { argsOf, isMaking, toolAction } from '@/lib/tool-label.ts';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { boardQuery, sentAlong } from '@/components/generation/boards.ts';
import { searchHits, toolParts } from '@/lib/tool-view.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import { modelLabel } from '@/lib/model-name.ts';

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
// The larger one floats over the page (fixed, in <body>), below the picture or above it near the bottom: inside the
// chat it made the chat taller at its end, which the chat following a run scrolled to, moving the picture away from
// the mouse, hiding it, and so on, over and over.
export function ShotThumb({ id, alt }: { id: string; alt: string }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const shown = !!at;
  useEffect(() => {
    if (!shown) return;
    const hide = () => setAt(null);
    const follow = () => {
      if (!thumb.current || !thumb.current.matches(':hover')) return setAt(null);
      setAt(thumb.current.getBoundingClientRect()); // the chat scrolls (a run follows its end)
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAt(null);
    };
    addEventListener('scroll', follow, true);
    addEventListener('blur', hide);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('scroll', follow, true);
      removeEventListener('blur', hide);
      removeEventListener('keydown', onKey);
    };
  }, [shown]);
  return (
    <span
      ref={thumb}
      className="group/shot relative flex shrink-0"
      onPointerEnter={(e) => {
        // Radix Dialog portals inside ZoomImage bubble React pointer events up to this span: ignore them.
        if (e.pointerType === 'mouse' && e.currentTarget.contains(e.target as Node)) setAt(e.currentTarget.getBoundingClientRect());
      }}
      onPointerDown={() => setAt(null)}
      onClick={() => setAt(null)}
      onPointerLeave={() => setAt(null)}
    >
      <ZoomImage src={`/api/uploads/${id}`} alt={alt} className="h-6 w-10 rounded border bg-muted object-cover object-top transition-colors group-hover/shot:border-primary" onOpenChange={() => setAt(null)} />
      {at &&
        createPortal(
          <img
            src={`/api/uploads/${id}`}
            alt=""
            aria-hidden
            className="pointer-events-none fixed z-50 max-h-[40vh] rounded-lg border bg-background object-contain object-top shadow-xl"
            style={(() => {
              // beside the picture toward the middle of the window: from its left edge rightward in the left half, from its
              // right edge leftward in the right half, kept 8 px inside the window either way
              const w = Math.min(288, innerWidth * 0.6);
              const left = at.left + at.width / 2 < innerWidth / 2 ? at.left : at.right - w;
              return { width: w, left: Math.min(innerWidth - w - 8, Math.max(8, left)), ...(at.top > innerHeight / 2 ? { bottom: innerHeight - at.top + 6 } : { top: at.bottom + 6 }) };
            })()}
          />,
          document.body,
        )}
    </span>
  );
}

// On the Generation page: which pictures went to the model with one the agent makes.
function SentAlong({ call }: { call: ToolCall }) {
  const { boardId } = useParams();
  const items = useQuery({ ...boardQuery(boardId ?? ''), enabled: !!boardId }).data?.items;
  if (!items) return null;
  const sent = sentAlong(call, items);
  return (
    <div className="flex flex-wrap items-center gap-1.5 py-1 text-xs text-muted-foreground">
      {sent.length ? `Sent along: ${sent.length} picture${sent.length > 1 ? 's' : ''}` : 'From words only, no picture sent along'}
      {sent.map((i) => i.attachment_id && <ShotThumb key={i.id} id={i.attachment_id} alt={i.character ?? i.prompt} />)}
    </div>
  );
}

// One tool call as a line of the reply's steps ("Edited notes.md +14 −14"), without a box: click it for what it read,
// ran, changed or found, as code blocks (lib/tool-view.ts). A call waiting for approval shows them; its Allow / Deny is on the card above the chat box (AskCard).
export default function ToolCallCard({ call, live }: { call: ToolCall; live: boolean }) {
  const act = toolAction(call);
  const waiting = live && call.status === 'pending';
  const [userOpen, setOpen] = useState<boolean | null>(null);
  const running = call.status === 'running';
  const now = useNow(live && running && !!call.startedAt);
  const failed = call.status === 'error' || call.status === 'denied';
  const compactPlanHandoff = call.name === 'exit_plan_mode' && !failed && !waiting;
  const isBrowserSub = call.name === 'sub_agent' && call.sub?.mode === 'browser';
  const [subOpen, setSubOpen] = useState<boolean | null>(null);
  const shown = !compactPlanHandoff && !isBrowserSub && (waiting || (userOpen ?? (live && running && isMaking(call))));
  const parts = useMemo(() => (shown ? toolParts(call) : []), [shown, call]);
  const found = searchHits(call); // "3 matches in 2 files", and where it looked
  // an agent's file: its name opens it in the run panel's Files tab (?file=, RunPanel)
  const [, setParams] = useSearchParams();
  const filePath = /^ws_(read|write|edit)$/.test(call.name) ? String(argsOf(call).path ?? '').replace(/\\/g, '/') : '';
  const openFile = () => setParams((p) => (p.set('file', filePath), p));

  if (isBrowserSub) {
    const steps = call.sub?.steps ?? [];
    const subShown = live ? (subOpen ?? true) : (subOpen ?? false);
    const latestShot = steps.findLast((s) => s.shot)?.shot ?? call.shot;
    const subHasPending = steps.some((s) => s.status === 'pending');
    const expanded = subShown || (live && subHasPending);
    const openBrowser = () => setParams((p) => (p.set('browser', 'live'), p), { replace: true });
    const metaItems = [
      steps.length > 0 ? `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}` : null,
      running && call.startedAt ? fmtDuration(now - call.startedAt) : !running && call.ms !== undefined ? fmtDuration(call.ms) : null,
      failed ? (call.status === 'denied' ? 'denied' : 'failed') : null,
    ].filter((x): x is string => x !== null);
    return (
      <div className="w-full min-w-0 text-sm">
        <div className="flex min-w-0 items-start gap-2">
          <button
            type="button"
            className={cn(
              'group/call flex min-w-0 flex-1 cursor-pointer flex-col gap-1 overflow-hidden py-0.5 text-left text-muted-foreground transition-colors hover:text-foreground',
              failed && 'text-destructive/80 hover:text-destructive',
            )}
            onClick={() => setSubOpen(!expanded)}
            aria-expanded={expanded}
            title={call.name}
          >
            <div className="flex w-full min-w-0 items-center gap-1.5">
              {running && <Spinner kind="helper" className="size-3.5 shrink-0" />}
              <span className="min-w-0 truncate" title={[act.verb, act.target].filter(Boolean).join(' ')}>
                <span>{act.verb}</span>
                {act.target && (
                  <>
                    {' '}
                    <span className={cn('font-medium', !failed && 'text-foreground/85')}>{act.target}</span>
                  </>
                )}
              </span>
              <ChevronRight className={cn('size-3.5 shrink-0 transition-[transform,opacity] pointer-fine:opacity-0 pointer-fine:group-hover/call:opacity-100', expanded && 'rotate-90 pointer-fine:opacity-100')} />
            </div>
            {(call.sub?.model || metaItems.length > 0) && (
              <div className="flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                {call.sub?.model && (
                  <span className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80" title={call.sub.model}>
                    {modelLabel(call.sub.model)}
                  </span>
                )}
                {metaItems.map((item, idx) => (
                  <span key={idx} className="shrink-0 tabular-nums">
                    {call.sub?.model || idx > 0 ? `· ${item}` : item}
                  </span>
                ))}
              </div>
            )}
          </button>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={openBrowser}
              className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Watch live in the Browser view"
            >
              <Globe className="size-3 shrink-0" />
              <span>{running ? 'Watch live' : 'Browser'}</span>
            </button>
            {!expanded && latestShot && <ShotThumb id={latestShot} alt={`Screenshot of ${act.target || 'browser subagent'}`} />}
          </div>
        </div>
        {expanded && (
          <div className="mt-1 mb-2 min-w-0 space-y-1.5 overflow-hidden rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
            {steps.length === 0 && running && <div className="text-xs text-muted-foreground">Starting browser check…</div>}
            {steps.map((s) => (
              <div key={s.id} className="space-y-1">
                {s.note && <p className="text-sm text-foreground/90">{s.note}</p>}
                <ToolCallCard call={s} live={live && (s.status === 'running' || s.status === 'pending')} />
              </div>
            ))}
            {failed && call.result && <p className="text-xs text-destructive">{call.result}</p>}
          </div>
        )}
      </div>
    );
  }

  if (compactPlanHandoff) {
    return (
      <div className="w-full min-w-0 text-sm">
        <div className="flex items-center gap-1.5 py-0.5 text-muted-foreground" title={call.name}>
          <span className="shrink-0">{act.verb}</span>
          {running && (
            <span className="flex shrink-0 items-center gap-1 tabular-nums">
              <Spinner kind="tool" className="size-3.5" />
              {call.startedAt && fmtDuration(now - call.startedAt)}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <button
          className={cn('group/call flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 overflow-hidden py-0.5 text-left text-muted-foreground transition-colors hover:text-foreground', failed && 'text-destructive/80 hover:text-destructive')}
          onClick={() => setOpen(!shown)}
          aria-expanded={shown}
          title={call.name}
        >
          <span className="shrink-0">{act.verb}</span>
          {act.file && act.target && <FileIcon name={act.target} className="size-4" />}
          {act.target &&
            (filePath ? (
              // a mouse shortcut inside the row's button; the open card below has the same as a button of its own
              <span
                className={cn('min-w-0 truncate underline-offset-2 hover:underline', !failed && 'text-foreground/80')}
                title={`${filePath}: open in the Files tab`}
                onClick={(e) => (e.stopPropagation(), openFile())}
              >
                {act.target}
              </span>
            ) : (
              <span className={cn('min-w-0 truncate', !failed && 'text-foreground/80')}>{act.target}</span>
            ))}
          {act.lines && <span className="shrink-0 tabular-nums">{act.lines}</span>}
          {found && <span className="shrink-0">· {found.note}</span>}
          {!failed && <LineCounts add={act.add} del={act.del} />}
          {running && (
            <span className="flex shrink-0 items-center gap-1 tabular-nums">
              <Spinner kind="tool" className="size-3.5" />
              {call.startedAt && fmtDuration(now - call.startedAt)}
            </span>
          )}
          {waiting && <span className="shrink-0 text-amber-600 dark:text-amber-400">· awaiting approval above the chat box</span>}
          {!failed && !waiting && call.autoApproved && (
            <span className="shrink-0 text-[10px] text-muted-foreground" title="A low-risk command, so Auto edits ran it without asking">
              auto-approved
            </span>
          )}
          {failed && <span className="shrink-0">· {call.status === 'denied' ? 'denied' : 'failed'}</span>}
          <ChevronRight className={cn('size-3.5 shrink-0 transition-[transform,opacity] pointer-fine:opacity-0 pointer-fine:group-hover/call:opacity-100', shown && 'rotate-90 pointer-fine:opacity-100')} />
        </button>
        {call.shot && <ShotThumb id={call.shot} alt={`Screenshot of ${act.target || call.name}`} />}
      </div>
      {isMaking(call) && <SentAlong call={call} />}
      {shown && (
        <div className="mt-1 mb-2 space-y-2">
          <div className={cn('text-xs text-muted-foreground', isMaking(call) && 'hidden')}>
            {call.name}
            {call.ms !== undefined && ` · ${fmtDuration(call.ms)}`}
            {found?.where}
            {filePath && (
              <button type="button" className="ml-2 cursor-pointer text-primary hover:underline" onClick={openFile}>
                Open in Files
              </button>
            )}
          </div>
          {parts.map(({ failed: bad, label, plain, ...p }, i) => {
            if (plain)
              return (
                <pre key={i} tabIndex={0} aria-label={isMaking(call) && !bad ? 'Prompt' : 'Output'} className={cn('max-h-72 overflow-y-auto px-1 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground', bad && 'text-destructive')}>
                  {p.text}
                </pre>
              );
            // a change that failed: its diff is what it tried, not what the file now holds
            const tried = failed && !bad && /^ws_(write|edit)$/.test(call.name);
            return (
              <div key={i} className={cn(tried && 'opacity-50', (act.kind === 'run' || p.lang === 'json') && 'code-wrap')}>
                {(label || tried) && <div className="mb-1 truncate font-mono text-xs text-muted-foreground">{tried ? 'Not applied: what it tried' : label}</div>}
                <Code {...p} bare className={cn('my-0 text-xs [&_pre]:max-h-72 [&_pre]:overflow-y-auto [&_pre]:py-3', bad && 'border-destructive/50 dark:border-destructive/50')} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
