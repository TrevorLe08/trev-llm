import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Minimize2, RefreshCw, Trash2 } from 'lucide-react';
import { deleteMessage, regenerate, switchBranch } from '@/state/chat.ts';
import type { Message } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import Markdown from '@/components/chat/Markdown.tsx';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { ReplyFiles } from '@/components/projects/CreatedFiles.tsx';

// A /compact summary: a divider in the chat that opens to show the summary the model now gets instead of the
// messages above it.
export default function SummaryItem({ m, content, live, busy }: { m: Message; content: string; live: { startedAt: number; phase?: { label: string } } | null; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const idx = m.siblings.indexOf(m.id);
  const from = m.stats?.promptTokens;
  const to = m.stats?.completionTokens;
  const label = live
    ? content ? 'Compacting…' : (live.phase?.label ?? 'Compacting…')
    : content ? `${m.stats?.auto ? 'Auto-compacted the conversation' : 'Conversation compacted'}${from && to ? ` · ${fmtTokens(from)} → ${fmtTokens(to)} tokens` : ''}` : 'Compaction failed';
  return (
    <div data-msg={m.id} className="group scroll-mt-4">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" />
        <button
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          disabled={!content}
          className="flex items-center gap-1.5 rounded-full border bg-background px-3 py-1 hover:bg-accent disabled:cursor-default disabled:hover:bg-background"
          title={m.stats?.auto ? 'Auto-compacted because context filled up: the model now gets this summary instead of the messages above (kept here for reading).' : 'The model now gets this summary instead of the earlier messages, which were deleted'}
        >
          <Minimize2 className="size-3.5" /> {label}
          {live && <Elapsed start={live.startedAt} />}
          {content && <ChevronDown className={cn('size-3.5 transition-transform', (open || live) && 'rotate-180')} />}
        </button>
        <div className="flex flex-1 items-center gap-1">
          <div className="h-px flex-1 bg-border" />
          {!live && (
            <span className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              {m.siblings.length > 1 && (
                <span className="mr-1 flex items-center tabular-nums">
                  <Button variant="ghost" size="icon-xs" disabled={busy || idx === 0} onClick={() => void switchBranch(m.conversation_id, m.siblings[idx - 1])} aria-label="Previous branch">
                    <ChevronLeft />
                  </Button>
                  {idx + 1}/{m.siblings.length}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    disabled={busy || idx === m.siblings.length - 1}
                    onClick={() => void switchBranch(m.conversation_id, m.siblings[idx + 1])}
                    aria-label="Next branch"
                  >
                    <ChevronRight />
                  </Button>
                </span>
              )}
              {m.parent_id && !m.stats?.auto && ( // deleted messages: nothing to summarize again; an agent's summary sits between runs that a rewrite would delete
                <Button variant="ghost" size="icon-xs" disabled={busy} onClick={() => void regenerate(m.id)} aria-label="Write the summary again" title="Write the summary again">
                  <RefreshCw />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                aria-label="Delete summary"
                title="Delete summary"
                onClick={() => void deleteMessage(m, 'summary')}
              >
                <Trash2 />
              </Button>
            </span>
          )}
        </div>
      </div>
      {(open || live) && content && (
        <div className="mt-3 rounded-lg border bg-muted/30 px-4 py-3">
          <Markdown text={content} />
        </div>
      )}
      {m.attachments.length > 0 && ( // files the AI made in the deleted messages
        <div className="mt-3">
          <ReplyFiles files={m.attachments} />
        </div>
      )}
    </div>
  );
}
