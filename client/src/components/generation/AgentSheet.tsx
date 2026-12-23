import { useState } from 'react';
import { Info, MessagesSquare, NotebookPen, X } from 'lucide-react';
import { api } from '@/api/client.ts';
import { ChatList } from '@/components/chat/ChatList.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { MAX_NOTES, refreshBoard, type BoardChat } from '@/components/generation/boards.ts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { ConvSummary } from '@/types.ts';
import { cn } from '@/lib/utils';
import { guard } from '@/state/store.ts';

const TABS = [
  ['info', 'Info', Info],
  ['chats', 'Chats', MessagesSquare],
  ['notes', 'Notes', NotebookPen],
] as const;
export type SheetTab = (typeof TABS)[number][0];

// Over the agent's chat, which goes on behind it: what fills the context, the generation's chats, and its notes.
export default function AgentSheet({ tab, onTab, boardId, notes, chats, chatId }: { tab: SheetTab; onTab: (t: SheetTab | null) => void; boardId: string; notes: string; chats: BoardChat[]; chatId?: string }) {
  return (
    <section
      aria-label="Chat details"
      onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && (e.preventDefault(), e.stopPropagation(), onTab(null))}
      className="absolute inset-x-2 top-14 z-30 flex max-h-[calc(100%-4.5rem)] animate-in flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl duration-200 fade-in slide-in-from-top-2"
    >
      <div className="flex items-center gap-1 border-b p-2">
        <div role="tablist" aria-label="Chat details" className="flex min-w-0 flex-1 gap-0.5">
          {TABS.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" autoFocus={id === tab} aria-selected={id === tab} onClick={() => onTab(id)} className={cn('flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50', id === tab && 'bg-muted font-medium text-foreground')}>
              <Icon className="size-4" /> {label}
              {id === 'chats' && chats.length > 0 && <span className="text-xs font-normal tabular-nums opacity-70">{chats.length}</span>}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={() => onTab(null)} aria-label="Close" title="Close">
          <X />
        </Button>
      </div>
      <div className="min-h-0 overflow-y-auto p-4">
        {tab === 'info' && <InfoPanel conversationId={chatId} notebook />}
        {tab === 'chats' &&
          (chats.length ? (
            <div className="-m-4" onClick={(e) => (e.target as Element).closest('a') && onTab(null)}>
              <ChatList chats={chats.map((c) => ({ ...c, model: null, project_id: null, notebook_id: null, agent_dir: null }) satisfies ConvSummary)} href={(c) => chatHref(c.id)} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No chats yet.</p>
          ))}
        {tab === 'notes' && <Notes key={notes} boardId={boardId} text={notes} />}
      </div>
    </section>
  );
}

// the open folder and picture stay
const chatHref = (id: string) => {
  const p = new URLSearchParams(location.search);
  p.set('chat', id);
  return `?${p}`;
};

const START = `## Style


## Characters


## Scenes
- [ ] 1. `;

// The generation's NOTES.md: the agent reads it before every reply and keeps it up to date.
function Notes({ boardId, text }: { boardId: string; text: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => guard(async () => (await api(`/boards/${boardId}`, 'PATCH', { notes: draft }), await refreshBoard(boardId), setDraft(null)));
  if (draft === null)
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">NOTES.md: what holds for every picture here, such as the style, the characters and the list of scenes. The agent reads it before each reply and adds to it as you decide things.</p>
        {text ? <MarkdownFile text={text} /> : <p className="text-sm text-muted-foreground">No notes yet.</p>}
        <Button variant="outline" size="sm" onClick={() => setDraft(text || START)}>
          {text ? 'Edit' : 'Write notes'}
        </Button>
      </div>
    );
  return (
    <div className="space-y-3">
      <Textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_NOTES} className="min-h-64 font-mono text-sm" aria-label="Notes, in Markdown" />
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
          Cancel
        </Button>
        <Button size="sm" disabled={draft === text} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}
