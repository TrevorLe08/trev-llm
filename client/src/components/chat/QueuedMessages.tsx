import { useState } from 'react';
import { ArrowRight, ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { sendQueuedNow, unqueue } from '@/state/chat.ts';
import { useStore } from '@/state/store.ts';
import { cn } from '@/lib/utils';

const EMPTY: string[] = [];

// Messages typed with Enter while the chat's run works: they go out one by one, as new messages, once it ends.
// → tells the run now (or sends it, the run over), the pencil takes it back into the box, the bin drops it.
export default function QueuedMessages({ conversationId, onEdit }: { conversationId: string; onEdit: (text: string) => void }) {
  const list = useStore((s) => s.queued[conversationId] ?? EMPTY);
  const [open, setOpen] = useState(true);
  if (!list.length) return null;
  return (
    <section className="mx-auto mb-2 max-w-4xl rounded-2xl border bg-card px-4 py-2.5 text-sm" aria-label="Queued messages">
      <button type="button" className="flex w-full cursor-pointer items-center gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="font-medium text-foreground/80">Queued messages</span>
        <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{list.length}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">Sends after the agent finishes working</span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
      </button>
      {open && (
        <ul className="mt-1.5 space-y-0.5">
          {list.map((text, i) => (
            <li key={`${i}-${text}`} className="group flex items-center gap-2 rounded-lg py-1">
              <span className="min-w-0 flex-1 truncate" title={text}>
                {text}
              </span>
              <QueueButton label="Send it now: the agent reads it before its next step" onClick={() => sendQueuedNow(conversationId, i)}>
                <ArrowRight />
              </QueueButton>
              <QueueButton label="Edit: back into the message box" onClick={() => (unqueue(conversationId, i), onEdit(text))}>
                <Pencil />
              </QueueButton>
              <QueueButton label="Remove from the queue" onClick={() => unqueue(conversationId, i)}>
                <Trash2 />
              </QueueButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const QueueButton = ({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-4" aria-label={label} title={label} onClick={onClick}>
    {children}
  </button>
);
