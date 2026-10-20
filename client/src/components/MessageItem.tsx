import { memo, useState } from 'react';
import { Bot, Loader2, Sparkles, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Minimize2, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { AUTO, deleteMessage, editAndSend, editInPlace, regenerate, switchBranch, useStore, roundsText } from '../store.ts';
import type { Message } from '../types.ts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn, fmtDuration } from '@/lib/utils';
import { ask } from './AskDialog.tsx';
import { FileChip } from './FileChip.tsx';
import Markdown from './Markdown.tsx';
import Thinking, { Elapsed } from './Thinking.tsx';
import { UserAvatar } from './Profile.tsx';
import StepsGroup from './StepsGroup.tsx';
import { fmtTokens } from './ContextUsage.tsx';

// memo: while a reply streams, only that message re-renders (it subscribes to the stream itself), not the whole history.
export default memo(function MessageItem({ m, isLast }: { m: Message; isLast: boolean }) {
  const live = useStore((s) => (s.streaming?.id === m.id ? s.streaming : null));
  const busy = useStore((s) => !!s.streaming);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const content = live ? roundsText(live.rounds) : m.content;
  const rounds = live?.rounds ?? m.steps;
  const usedTools = !!rounds?.some((r) => r.calls.length);
  const reasoning = live?.reasoning ?? m.reasoning;
  const model = live?.model ?? m.model;
  const isUser = m.role === 'user';
  const idx = m.siblings.indexOf(m.id);
  // Tool replies show each turn's thinking between its tool calls; older ones only have one block for all of it.
  const perRound = usedTools && !!rounds?.some((r) => r.reasoning);
  const first = live?.rounds[0];
  const thinking = !!live && !usedTools && first?.thinkMs === undefined;
  // Tool replies: the final turn's text is the answer, shown in full; everything before it folds into the steps group.
  const lastRound = rounds?.at(-1);
  const answer = usedTools && lastRound && !lastRound.calls.length ? lastRound.content : '';
  const steps = usedTools && rounds ? (answer ? [...rounds.slice(0, -1), { ...lastRound!, content: '' }] : rounds) : [];

  const saveEdit = () => {
    setEditing(false);
    if (isUser) void editAndSend(m.id, draft, m.attachments.map((a) => a.id));
    else void editInPlace(m.id, draft);
  };

  const copy = () => {
    void navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (m.role === 'summary') return <SummaryItem m={m} content={content} live={live} busy={busy} />;

  const stats = m.stats && [
    m.stats.tokensPerSec && `${m.stats.tokensPerSec.toFixed(1)} tok/s`,
    m.stats.completionTokens && `${m.stats.completionTokens} tokens`,
    m.stats.ttftMs !== undefined && `TTFT ${(m.stats.ttftMs / 1000).toFixed(2)}s`,
    m.stats.finishReason && `stop: ${m.stats.finishReason}`,
    m.stats.totalMs !== undefined && `total ${fmtDuration(m.stats.totalMs)}`,
  ].filter(Boolean);

  return (
    <div data-msg={m.id} className={cn('group flex scroll-mt-4 gap-3', isUser && 'flex-row-reverse')}>
      {isUser && <UserAvatar className="size-9 text-sm" />}
      {!isUser && (
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted">
          <Bot className="size-5 text-muted-foreground" />
        </div>
      )}
      <div className={cn('flex min-w-0 flex-1 flex-col gap-1.5', isUser && 'items-end')}>
        {!isUser && (
          <div className="flex items-center gap-2">
          {m.auto ? (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Sparkles className="size-3.5 text-primary" />
              {model && model !== AUTO ? (
                <span>
                  Used model <span className="font-medium text-foreground">{model}</span>
                </span>
              ) : (
                <span className="animate-pulse">Auto is picking a model…</span>
              )}
            </div>
          ) : (
            <div className="text-xs font-medium text-muted-foreground">{m.model ?? 'AI'}</div>
          )}
          {live && <Elapsed start={live.startedAt} />}
          </div>
        )}

        {m.attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2">
            {m.attachments.map((a) =>
              a.mime.startsWith('image/') ? (
                <img key={a.id} src={`/api/uploads/${a.id}`} alt={a.name} className="max-h-48 rounded-lg border" />
              ) : (
                <FileChip key={a.id} name={a.name} />
              ),
            )}
          </div>
        )}

        {reasoning && !perRound && <Thinking text={reasoning} ms={live ? first?.thinkMs : m.stats?.thinkMs} start={first?.thinkStart} active={thinking} />}

        {editing ? (
          <div className="w-full space-y-2">
            <Textarea className="min-h-32" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus aria-label="Edit message" />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={saveEdit}>
                {isUser ? 'Send (new branch)' : 'Save'}
              </Button>
            </div>
          </div>
        ) : isUser ? (
          content && <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2 whitespace-pre-wrap text-primary-foreground">{content}</div>
        ) : (
          <div className="w-full min-w-0">
            {usedTools ? (
              <div className="flex flex-col gap-2">
                <StepsGroup rounds={steps} messageId={m.id} live={!!live} perRound={perRound} />
                {answer && <Markdown text={answer} />}
              </div>
            ) : content ? (
              <Markdown text={content} />
            ) : (
              live &&
              !reasoning &&
              !live.phase && (
                <span className="flex gap-1 py-2" aria-label="Replying">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="size-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </span>
              )
            )}
            {live?.phase && (
              <div className="flex items-center gap-2 py-1 text-sm text-muted-foreground" role="status">
                <Loader2 className="size-3.5 shrink-0 animate-spin" />
                <span>{live.phase.label}</span>
                <Elapsed start={live.phase.at} />
              </div>
            )}
          </div>
        )}

        {!live && !editing && (
          <div className="flex flex-wrap items-center gap-0.5 text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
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
            <Button variant="ghost" size="icon-xs" onClick={copy} aria-label="Copy" title="Copy">
              {copied ? <Check /> : <Copy />}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={busy}
              onClick={() => {
                setDraft(content);
                setEditing(true);
              }}
              aria-label="Edit"
              title="Edit"
            >
              <Pencil />
            </Button>
            {(!isUser || isLast) && (
              <Button variant="ghost" size="icon-xs" disabled={busy} onClick={() => void regenerate(m.id)} aria-label={isUser ? 'Resend' : 'Regenerate'} title={isUser ? 'Resend' : 'Regenerate'}>
                <RefreshCw />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={busy}
              onClick={async () => {
                const ok = await ask({ title: 'Delete message?', description: 'This message and everything after it will be deleted.', confirm: 'Delete', destructive: true });
                if (ok !== null) void deleteMessage(m.id);
              }}
              aria-label="Delete"
              title="Delete"
            >
              <Trash2 />
            </Button>
            {stats && stats.length > 0 && <span className="ml-2 tabular-nums">{stats.join(' · ')}</span>}
          </div>
        )}
      </div>
    </div>
  );
});

// A /compact summary: a divider in the chat that opens to show the summary the model now gets instead of the
// messages above it.
function SummaryItem({ m, content, live, busy }: { m: Message; content: string; live: { startedAt: number; phase?: { label: string } } | null; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const from = m.stats?.promptTokens;
  const to = m.stats?.completionTokens;
  const label = live
    ? content ? 'Compacting…' : (live.phase?.label ?? 'Compacting…')
    : content ? `Conversation compacted${from && to ? ` · ${fmtTokens(from)} → ${fmtTokens(to)} tokens` : ''}` : 'Compaction failed';
  return (
    <div data-msg={m.id} className="group scroll-mt-4">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" />
        <button
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          disabled={!content}
          className="flex items-center gap-1.5 rounded-full border bg-background px-3 py-1 hover:bg-accent disabled:cursor-default disabled:hover:bg-background"
          title="The model now gets this summary instead of the messages above"
        >
          <Minimize2 className="size-3.5" /> {label}
          {live && <Elapsed start={live.startedAt} />}
          {content && <ChevronDown className={cn('size-3.5 transition-transform', (open || live) && 'rotate-180')} />}
        </button>
        <div className="flex flex-1 items-center gap-1">
          <div className="h-px flex-1 bg-border" />
          {!live && (
            <span className="flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <Button variant="ghost" size="icon-xs" disabled={busy} onClick={() => void regenerate(m.id)} aria-label="Write the summary again" title="Write the summary again">
                <RefreshCw />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                aria-label="Delete summary"
                title="Delete summary"
                onClick={async () => {
                  const ok = await ask({ title: 'Delete summary?', description: 'The summary and every message after it will be deleted.', confirm: 'Delete', destructive: true });
                  if (ok !== null) void deleteMessage(m.id);
                }}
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
    </div>
  );
}
