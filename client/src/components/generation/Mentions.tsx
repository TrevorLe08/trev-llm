import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { conversationQuery } from '@/api/queries.ts';
import { boardQuery, charactersOf, mentionAt, namedIn, shortId, stacks, topOf, type BoardItem } from '@/components/generation/boards.ts';
import { cn } from '@/lib/utils';

const SHOWN = 8;

// The list that comes up while @name (or #id, for the agent: any picture) is typed: arrows and Enter or Tab pick, Esc hides.
export function useMentions({ text, caret, items, pictures = false, area, onChange }: { text: string; caret: number; items?: BoardItem[]; pictures?: boolean; area: React.RefObject<HTMLTextAreaElement | null>; onChange: (text: string, caret: number) => void }) {
  const at = items ? mentionAt(text, caret, pictures ? '@#' : '@') : null;
  const key = at ? `${at.start}:${at.query}` : '';
  const [pos, setPos] = useState({ key: '', n: 0 }); // the lit row, back to the first with each letter
  const [shut, setShut] = useState(''); // Esc pressed on this word
  const characters = at ? charactersOf(items!) : [];
  const options = !at
    ? []
    : at.sign === '@'
      ? characters.filter((c) => c.character!.toLowerCase().startsWith(at.query)).map((item) => ({ item, word: `@${item.character}` }))
      : stacks(items!, 'image').map(topOf).filter((i) => i.status === 'done' && (i.id.startsWith(at.query) || `${i.character ?? ''} ${i.prompt}`.toLowerCase().includes(at.query))).map((item) => ({ item, word: shortId(item) }));
  const list = options.slice(0, SHOWN);
  const none = at?.sign === '@' && !at.query && !characters.length;
  const open = !!at && shut !== key && (list.length > 0 || none);
  const active = pos.key === key ? Math.min(pos.n, list.length - 1) : 0;

  const pick = (word: string) => {
    const before = `${text.slice(0, at!.start)}${word} `;
    onChange(before + text.slice(caret).replace(/^ /, ''), before.length);
    requestAnimationFrame(() => (area.current?.focus(), area.current?.setSelectionRange(before.length, before.length)));
  };
  // true: the key was for the list
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open || e.nativeEvent.isComposing) return false;
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (e.key === 'Escape') setShut(key);
    else if (step && list.length) setPos({ key, n: (active + step + list.length) % list.length });
    // Enter on a name already typed in full sends it; Tab always completes
    else if (list.length && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && list[active].word.slice(1).toLowerCase() !== at!.query))) pick(list[active].word);
    else return false;
    e.preventDefault();
    return true;
  };
  const menu = open && (
    <div role="listbox" aria-label={at.sign === '@' ? 'Characters' : 'Pictures'} className="absolute right-0 bottom-full left-0 z-30 mb-2 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg">
      <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{at.sign === '@' ? 'Characters' : 'Pictures'}</p>
      {none && <p className="px-2 pb-2 text-sm text-muted-foreground">None yet. {pictures ? 'Ask the agent to make one' : 'Make one with + → New character'}, then @name draws them again.</p>}
      {list.map(({ item, word }, i) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={i === active}
          onMouseDown={(e) => e.preventDefault()} // keep focus in the text
          onMouseEnter={() => setPos({ key, n: i })}
          onClick={() => pick(word)}
          className={cn('flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm', i === active && 'bg-accent text-accent-foreground')}
        >
          <img src={`/api/uploads/${item.attachment_id}`} alt="" className="h-9 w-12 shrink-0 rounded-md object-cover object-top" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{at.sign === '@' ? word : item.character ? `@${item.character}` : item.prompt}</span>
            {at.sign === '@' && <span className="block truncate text-xs text-muted-foreground">{item.prompt}</span>}
          </span>
        </button>
      ))}
    </div>
  );
  return { menu, onKeyDown };
}

// The pictures a message points at with #id, seen rather than read. `open`: the one open beside the chat, which goes along until it is closed.
export function NamedPictures({ text, items, open, onRemove, className }: { text: string; items: BoardItem[]; open?: string; onRemove?: (word: string) => void; className?: string }) {
  const named = namedIn(text, items);
  if (!named.length) return null;
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {named.map((i) => (
        <span key={i.id} className="relative shrink-0" title={i.id === open ? 'Open now: it goes with your message until you close it' : undefined}>
          {i.kind === 'video' ? <video src={`/api/uploads/${i.attachment_id}`} muted preload="metadata" className="h-12 w-16 rounded-md border object-cover" /> : <img src={`/api/uploads/${i.attachment_id}`} alt={i.character ?? i.prompt} title={i.id === open ? undefined : `${shortId(i)} ${i.prompt}`} className="h-12 w-16 rounded-md border object-cover object-top" />}
          {onRemove && i.id !== open && (
            <button type="button" onClick={() => onRemove(shortId(i))} className="absolute -top-1.5 -right-1.5 cursor-pointer rounded-full bg-foreground p-0.5 text-background" aria-label="Remove this picture">
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

// Those of a message already sent to a generation's agent.
export function PointedAt({ conversationId, text }: { conversationId: string; text: string }) {
  const boardId = useQuery({ ...conversationQuery(conversationId), enabled: false }).data?.conversation.board_id;
  const items = useQuery({ ...boardQuery(boardId ?? ''), enabled: !!boardId && text.includes('#') }).data?.items;
  return items ? <NamedPictures text={text} items={items} /> : null;
}
