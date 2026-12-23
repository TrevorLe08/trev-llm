import { useState } from 'react';
import { Folder, FolderInput, FolderMinus, FolderPlus, Trash2 } from 'lucide-react';
import { ITEM_TYPE, stacks, topOf, type BoardFolder, type BoardItem } from '@/components/generation/boards.ts';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

// Where a picture (all its versions) is kept: a folder, a new one ('new'), or straight on the board (null).
export type OnMove = (i: BoardItem, folder: string | null) => void;

export function MoveMenu({ item, folders, onMove, className }: { item: BoardItem; folders: BoardFolder[]; onMove: OnMove; className: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={className} aria-label="Move to a folder" title="Move to a folder">
        <FolderInput />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-56">
        {folders.map((f) => (
          <DropdownMenuItem key={f.id} disabled={f.id === item.folder_id} onSelect={() => onMove(item, f.id)}>
            <Folder /> <span className="truncate">{f.name}</span>
          </DropdownMenuItem>
        ))}
        {folders.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => onMove(item, 'new')}>
          <FolderPlus /> New folder…
        </DropdownMenuItem>
        {item.folder_id && (
          <DropdownMenuItem onSelect={() => onMove(item, null)}>
            <FolderMinus /> Take out of the folder
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The board's folders, above its cards: click one to open it, drop a card on it to put it in.
export function FolderRow({ folders, items, onOpen, onDropItem, onRemove }: { folders: BoardFolder[]; items: BoardItem[]; onOpen: (id: string) => void; onDropItem: (item: string, folder: string) => void; onRemove: (f: BoardFolder) => void }) {
  const [over, setOver] = useState('');
  return (
    <ul aria-label="Folders" className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
      {folders.map((f) => {
        const cards = stacks(items.filter((i) => i.folder_id === f.id));
        const cover = cards.map(topOf).find((i) => i.kind === 'image' && i.status === 'done');
        return (
          <li
            key={f.id}
            onDragOver={(e) => e.dataTransfer.types.includes(ITEM_TYPE) && (e.preventDefault(), setOver(f.id))}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver('')}
            onDrop={(e) => (e.preventDefault(), setOver(''), onDropItem(e.dataTransfer.getData(ITEM_TYPE), f.id))}
            className="group relative"
          >
            <button type="button" onClick={() => onOpen(f.id)} className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl border bg-muted/40 p-2 pr-10 text-left transition-colors hover:border-ring', over === f.id && 'border-primary bg-primary/10')}>
              {cover ? <img src={`/api/uploads/${cover.attachment_id}`} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg object-cover" /> : <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted"><Folder className="size-5 text-muted-foreground" /></span>}
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{f.name}</span>
                <span className="text-xs text-muted-foreground">
                  {cards.length} item{cards.length === 1 ? '' : 's'}
                </span>
              </span>
            </button>
            <button type="button" onClick={() => onRemove(f)} aria-label={`Delete the folder ${f.name}`} title="Delete the folder" className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100">
              <Trash2 className="size-4" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
