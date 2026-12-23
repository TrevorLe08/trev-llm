import { useEffect, useState } from 'react';
import { ArrowLeft, CornerDownLeft, Download, ImagePlus, RefreshCw, Trash2, UserRound } from 'lucide-react';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import { EMPTY, topOf, type BoardFolder, type BoardItem, type Draft, type Options } from '@/components/generation/boards.ts';
import { MoveMenu, type OnMove } from '@/components/generation/Folders.tsx';
import MakeBox from '@/components/generation/MakeBox.tsx';
import Made from '@/components/generation/Making.tsx';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const Thumb = ({ item, className }: { item: BoardItem; className?: string }) =>
  item.status !== 'done' ? (
    <span className={cn('block bg-muted', item.status === 'running' && 'animate-pulse', className)} />
  ) : item.kind === 'video' ? (
    <video src={`/api/uploads/${item.attachment_id}`} muted preload="metadata" className={cn('object-cover', className)} />
  ) : (
    <img src={`/api/uploads/${item.attachment_id}`} alt="" className={cn('object-cover', className)} />
  );

// A card opened over the whole board: the picture large on its own colours, its versions at the side, and a box to
// change it with. Going to another version or card swaps what is in it: the view itself stays, so the board behind never shows.
export default function ItemView({ item, items, folders, onMove, cards, options: board, onAgent, onOpen, onAdd, onMake, onReuse, onReference, onAgain, onCharacter, onRemove }: {
  item: BoardItem;
  items: BoardItem[];
  folders: BoardFolder[];
  onMove: OnMove;
  cards: BoardItem[][];
  options: Options;
  onAgent?: (text: string) => void; // none while the agent is open: it changes the picture then
  onOpen: (id: string | null) => void;
  onAdd: (pictures: File[]) => Promise<string[]>;
  onMake: (o: Options, d: Draft) => Promise<void>;
  onReuse: (i: BoardItem) => void;
  onReference?: (i: BoardItem) => void; // none while the agent is open: what is open goes with the message already
  onAgain: (i: BoardItem) => void;
  onCharacter: (i: BoardItem) => void;
  onRemove: (i: BoardItem) => void;
}) {
  const done = item.status === 'done';
  const picture = done && item.kind === 'image';
  const versions = items.filter((i) => i.root_id === item.root_id);
  const at = cards.findIndex((v) => v[0].root_id === item.root_id);
  const near = at < 0 ? [] : cards.slice(Math.max(0, Math.min(at - 2, cards.length - 5)), Math.max(5, at + 3));
  const [w, h] = (item.options.aspect ?? '4:3').split(':').map(Number);
  const [real, setReal] = useState({ id: '', ratio: 0 }); // its own shape, once loaded
  const ratio = real.id === item.id ? real.ratio : w / h;
  const src = `/api/uploads/${item.attachment_id}`;

  useEffect(() => {
    // a menu or dialog open above takes Escape first and marks it handled
    const close = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog],[role=alertdialog],[role=menu]') && onOpen(null);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onOpen]);

  const act = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <Button variant="ghost" size="icon-sm" onClick={onClick} aria-label={label} title={label}>
      {icon}
    </Button>
  );
  return (
    <section aria-label={item.character ?? item.prompt} className="absolute inset-0 z-30 flex animate-in flex-col overflow-hidden bg-background duration-200 fade-in">
      {done && (
        <span aria-hidden className="pointer-events-none absolute -inset-24 opacity-35 blur-3xl saturate-150">
          <Thumb item={item} className="size-full" />
        </span>
      )}
      <header className="relative flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3">
        <div className="flex min-w-0 flex-1 basis-40 items-center gap-2">
          {act('Back to the generation', <ArrowLeft />, () => onOpen(null))}
          <h2 className="truncate font-medium" title={item.prompt}>{item.character ? `@${item.character}` : item.prompt}</h2>
          {(item.options.resolution ?? item.options.aspect) && <span className="shrink-0 rounded-md border border-foreground/25 px-1.5 text-xs text-muted-foreground">{item.options.resolution ?? item.options.aspect}</span>}
        </div>
        {near.length > 1 && (
          <nav aria-label="Others in this generation" className="flex gap-1 max-lg:hidden">
            {near.map((v) => (
              <button key={v[0].root_id} type="button" onClick={() => onOpen(topOf(v).id)} aria-label={`Open ${topOf(v).prompt}`} aria-current={v[0].root_id === item.root_id || undefined} className="cursor-pointer overflow-hidden rounded-lg opacity-60 transition-opacity hover:opacity-100 aria-[current]:opacity-100 aria-[current]:ring-2 aria-[current]:ring-foreground">
                <Thumb item={topOf(v)} className="h-8 w-9" />
              </button>
            ))}
          </nav>
        )}
        <div className="flex flex-1 items-center justify-end gap-1">
          {picture && onReference && act('Use as reference', <ImagePlus />, () => onReference(item))}
          {picture && act(item.character ? 'Not a character any more' : 'Keep as a character', <UserRound className={cn(item.character && 'fill-current')} />, () => onCharacter(item))}
          {item.model && item.status !== 'running' && act('Reuse the prompt', <CornerDownLeft />, () => onReuse(item))}
          {item.model && item.status !== 'running' && act('Make again', <RefreshCw />, () => onAgain(item))}
          {done && (
            <Button asChild variant="ghost" size="icon-sm">
              <a href={`${src}/download`} download aria-label="Download" title="Download">
                <Download />
              </a>
            </Button>
          )}
          <MoveMenu item={item} folders={folders} onMove={onMove} className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })} />
          {act(item.status === 'running' ? 'Stop' : 'Delete', <Trash2 />, () => onRemove(item))}
          <Button size="sm" className="ml-1 bg-foreground text-background hover:bg-foreground/85" onClick={() => onOpen(null)}>
            Done
          </Button>
        </div>
      </header>
      <div className="relative flex min-h-0 flex-1 gap-4 px-4 max-md:flex-col">
        <div className="[container-type:size] flex min-h-0 min-w-0 flex-1 items-center justify-center">
          {item.status === 'error' ? (
            <p role="alert" className="max-w-md text-center text-sm text-balance break-words text-destructive">{item.error}</p>
          ) : (
            <div style={{ aspectRatio: ratio, width: `min(100cqw, ${100 * ratio}cqh)` }} className="relative overflow-hidden rounded-2xl shadow-2xl">
              <Made key={item.id} running={item.status === 'running'} src={done ? src : undefined} video={item.kind === 'video'} alt={item.prompt} fit="contain" controls autoPlay loop onRatio={(ratio) => setReal({ id: item.id, ratio })} />
              {item.status === 'running' && (
                <span role="status" className="absolute top-4 left-4 z-10 text-sm text-white/80 tabular-nums">
                  {item.started_at ? <Elapsed start={item.started_at} className="text-sm text-inherit" /> : 'Waiting its turn'}
                </span>
              )}
            </div>
          )}
        </div>
        {versions.length > 1 && (
          <ul aria-label="Versions" className="flex shrink-0 gap-3 overflow-auto p-1 max-md:h-24 md:w-40 md:flex-col md:justify-end-safe">
            {versions.map((v, n) => (
              <li key={v.id} className="shrink-0 max-md:w-28">
                <button type="button" onClick={() => onOpen(v.id)} aria-current={v.id === item.id || undefined} className="w-full cursor-pointer text-left text-xs opacity-70 transition-opacity hover:opacity-100 aria-[current]:opacity-100 aria-[current]:[&>*:first-child]:ring-2">
                  <Thumb item={v} className="aspect-video w-full rounded-xl ring-foreground" />
                  <span className="mt-1 block truncate" title={v.prompt}>
                    V{n + 1} · {v.prompt}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={cn('relative mx-auto w-full max-w-2xl p-4', item.kind === 'image' && onAgent && 'min-h-52')}>{picture && onAgent && <ChangeBox key={item.id} item={item} items={items} board={board} onAdd={onAdd} onMake={onMake} onAgent={onAgent} />}</div>
    </section>
  );
}

// Keyed by the item, so each starts with an empty box.
function ChangeBox({ item, items, board, onAdd, onMake, onAgent }: { item: BoardItem; items: BoardItem[]; board: Options; onAdd: (pictures: File[]) => Promise<string[]>; onMake: (o: Options, d: Draft) => Promise<void>; onAgent: (text: string) => void }) {
  const [draft, setDraft] = useState<Draft>({ ...EMPTY, edit: item.id });
  const [options, setOptions] = useState<Options>({ ...board, kind: 'image', aspect: item.options.aspect ?? board.aspect, count: 1 });
  return <MakeBox items={items} draft={draft} setDraft={setDraft} options={options} setOptions={setOptions} onAdd={onAdd} onMake={(o) => onMake(o, draft)} onAgent={onAgent} />;
}
