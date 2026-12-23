import { useState } from 'react';
import { CornerDownLeft, Download, Film, ImageIcon, Trash2, UserRound, X } from 'lucide-react';
import { Elapsed } from '@/components/chat/Thinking.tsx';
import { ITEM_TYPE, topOf, type BoardFolder, type BoardItem } from '@/components/generation/boards.ts';
import { MoveMenu, type OnMove } from '@/components/generation/Folders.tsx';
import Made from '@/components/generation/Making.tsx';
import { cn } from '@/lib/utils';

const PILL = 'flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-black/65 px-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-black/90 [&_svg]:size-3.5';

// One picture or clip on a board, with its versions behind it. Its buttons show on hover or focus.
export default function Card({ versions, folders, onMove, onOpen, onReuse, onVideo, onRemove }: { versions: BoardItem[]; folders: BoardFolder[]; onMove: OnMove; onOpen: () => void; onReuse: (i: BoardItem) => void; onVideo: (i: BoardItem) => void; onRemove: (i: BoardItem) => void }) {
  const top = topOf(versions);
  const [w, h] = (top.options.aspect ?? '4:3').split(':').map(Number);
  const [ratio, setRatio] = useState<number | null>(null); // its own, once loaded: a model may draw another shape than asked
  const shape = ratio ?? w / h;
  const running = top.status === 'running';
  const done = top.status === 'done';
  const Kind = top.kind === 'video' ? Film : ImageIcon;
  const onHover = 'opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100';
  return (
    <li
      draggable={done}
      onDragStart={(e) => {
        e.dataTransfer.setData(ITEM_TYPE, top.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      style={{ flexGrow: shape, flexBasis: `${shape * 10}rem`, maxWidth: `${shape * 17}rem` }}
      className="@container min-w-0 animate-in duration-300 fade-in zoom-in-95">
      <div
        style={{ aspectRatio: shape }}
        onMouseEnter={(e) => void e.currentTarget.querySelector('video')?.play().catch(() => {})}
        onMouseLeave={(e) => e.currentTarget.querySelector('video')?.pause()}
        className="group relative overflow-hidden rounded-2xl bg-muted/50 text-white ring-foreground/70 transition-shadow focus-within:ring-2 hover:ring-2">
        {top.status !== 'error' && (
          <Made
            running={running}
            src={done ? `/api/uploads/${top.attachment_id}` : undefined}
            video={top.kind === 'video'}
            onRatio={setRatio}
            loop
          />
        )}
        <button type="button" onClick={onOpen} aria-label={`Open ${top.character ?? top.prompt}`} className="absolute inset-0 z-10 cursor-pointer rounded-[inherit] outline-none" />
        {top.status === 'error' && (
          <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-4 pb-10 text-center text-xs text-destructive">
            <span className="text-sm font-medium">Not made</span>
            <span className="line-clamp-4 break-words">{top.error}</span>
          </span>
        )}
        {running && (
          <span role="status" className="pointer-events-none absolute top-3 left-3 z-10 text-xs text-white/75 tabular-nums">
            {top.started_at ? <Elapsed start={top.started_at} className="text-inherit" /> : 'Waiting its turn'}
          </span>
        )}
        {done && (
          <div className={cn('pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap justify-between gap-2 bg-linear-to-b from-black/45 to-transparent p-2 pb-8 [&>*]:pointer-events-auto', onHover)}>
            <span className="flex gap-1">
              {top.model && (
                <button type="button" onClick={() => onReuse(top)} className={PILL} aria-label="Reuse the prompt" title="Reuse the prompt">
                  <CornerDownLeft />
                </button>
              )}
              <a href={`/api/uploads/${top.attachment_id}/download`} download className={PILL} aria-label="Download" title="Download">
                <Download />
              </a>
              <MoveMenu item={top} folders={folders} onMove={onMove} className={PILL} />
              <button type="button" onClick={() => onRemove(top)} className={PILL} aria-label="Delete" title="Delete">
                <Trash2 />
              </button>
            </span>
            {top.kind === 'image' && (
              <button type="button" onClick={() => onVideo(top)} className={PILL} aria-label="Make video" title="Make video">
                <Film /> <span className="whitespace-nowrap @max-[14rem]:hidden">Make video</span>
              </button>
            )}
          </div>
        )}
        <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end gap-1.5 p-2.5 text-xs [&_svg]:size-3.5 [&_svg]:shrink-0', done && 'bg-linear-to-t from-black/50 to-transparent pt-8', done && versions.length < 2 && !top.character && top.kind === 'image' && onHover, top.status === 'error' && 'text-muted-foreground')}>
          {versions.length > 1 && <span className="rounded-md bg-black/65 px-1.5 py-0.5 text-[0.6875rem] font-medium text-white">V{versions.indexOf(top) + 1}</span>}
          {top.character ? <UserRound /> : <Kind />}
          <span className={cn('min-w-0 flex-1 truncate', done && !top.character && onHover)}>{top.character ?? top.prompt}</span>
          {!done && (
            <span className="pointer-events-auto flex gap-1">
              <button type="button" onClick={() => onReuse(top)} className={PILL} aria-label="Reuse the prompt" title="Reuse the prompt">
                <CornerDownLeft />
              </button>
              <button type="button" onClick={() => onRemove(top)} className={PILL} aria-label={running ? 'Stop' : 'Delete'} title={running ? 'Stop' : 'Delete'}>
                <X />
              </button>
            </span>
          )}
        </div>
      </div>
    </li>
  );
}
