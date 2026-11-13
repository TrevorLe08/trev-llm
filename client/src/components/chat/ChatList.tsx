import { useState } from 'react';
import { Link } from 'react-router';
import { Pencil, Trash2, X } from 'lucide-react';
import type { ConvSummary } from '@/types.ts';
import { deleteConversations, renameConversation } from '@/state/chat.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ask } from '@/components/layout/AskDialog.tsx';

// The chats of a project or notebook: open one, rename or delete one, or tick several and delete them together.
// `where`: a word before the date saying where the chat is, for a list that mixes them (the All chats page).
export function ChatList({ chats, href, where }: { chats: ConvSummary[]; href: (c: ConvSummary) => string; where?: (c: ConvSummary) => string }) {
  const [picked, setPicked] = useState<string[]>([]);
  const ticked = picked.filter((id) => chats.some((c) => c.id === id)); // a chat deleted elsewhere drops out
  const remove = async (ids: string[]) => {
    const one = ids.length === 1 && chats.find((c) => c.id === ids[0]);
    const ok = await ask({
      title: one ? 'Delete chat?' : `Delete ${ids.length} chats?`,
      description: one ? `"${one.title}" will be deleted permanently.` : `These ${ids.length} chats will be deleted permanently.`,
      confirm: 'Delete',
      destructive: true,
    });
    if (ok === null) return;
    await deleteConversations(ids);
    setPicked((p) => p.filter((id) => !ids.includes(id)));
  };
  const rename = async (c: ConvSummary) => {
    const title = await ask({ title: 'Rename chat', input: c.title, confirm: 'Save' });
    if (title) void renameConversation(c.id, title);
  };
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));

  return (
    <div className="space-y-2">
      {ticked.length > 0 && (
        <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm">
          <Checkbox
            checked={ticked.length === chats.length ? true : 'indeterminate'}
            onCheckedChange={() => setPicked(ticked.length === chats.length ? [] : chats.map((c) => c.id))}
            aria-label={ticked.length === chats.length ? 'Unselect all chats' : 'Select all chats'}
          />
          <span className="flex-1">{ticked.length} selected</span>
          <Button variant="destructive" size="sm" onClick={() => void remove(ticked)}>
            <Trash2 /> Delete
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => setPicked([])} aria-label="Clear selection" title="Clear selection">
            <X />
          </Button>
        </div>
      )}
      <ul className="divide-y">
        {chats.map((c) => {
          const on = ticked.includes(c.id);
          // the tick box and the buttons show on hover or focus, and stay once a chat is ticked
          const reveal = cn('opacity-0 group-hover:opacity-100 focus-visible:opacity-100', ticked.length > 0 && 'opacity-100');
          return (
            <li key={c.id} className={cn('group flex items-center gap-1 pl-3 transition-colors hover:bg-accent/60', on && 'bg-accent/60')}>
              <Checkbox className={reveal} checked={on} onCheckedChange={(v) => toggle(c.id, v === true)} aria-label={`Select ${c.title}`} />
              <Link to={href(c)} className="flex min-w-0 flex-1 flex-col gap-0.5 px-3 py-2.5">
                <span className="truncate text-sm font-medium">{c.title}</span>
                <span className="text-xs text-muted-foreground">
                  {c.waiting && <span className="mr-1.5 font-medium text-amber-600 dark:text-amber-400">{c.waiting === 'approval' ? 'Waiting for your approval ·' : 'Asked you a question ·'}</span>}
                  {c.active && !c.waiting && <span className="mr-1.5 font-medium text-foreground">Running ·</span>}
                  {where && <span className="mr-1.5">{where(c)} ·</span>}
                  {new Date(c.updated_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </Link>
              <Button variant="ghost" size="icon-sm" className={cn('text-muted-foreground', reveal)} onClick={() => void rename(c)} aria-label={`Rename ${c.title}`} title="Rename chat">
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon-sm" className={cn('mr-2 text-muted-foreground hover:text-destructive', reveal)} onClick={() => void remove([c.id])} aria-label={`Delete ${c.title}`} title="Delete chat">
                <Trash2 />
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
