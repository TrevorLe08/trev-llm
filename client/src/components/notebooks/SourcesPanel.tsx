import { useRef, useState } from 'react';
import { Loader2, NotebookPen, Plus, StickyNote, X } from 'lucide-react';
import { addSources, createNote, removeSource, selectSource } from '@/state/notebooks.ts';
import type { NotebookView } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ask } from '@/components/layout/AskDialog.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { SOURCE_ACCEPT, sourceFilesOnly } from '@/components/notebooks/sources.ts';

// Left panel of a notebook: its sources and notes (tick what the chats read), and, in a chat, how full the context is
// and which skills and tools it used. Documents can be dropped anywhere on it.
export default function SourcesPanel({ v, conversationId, openNote, onOpenNote }: { v: NotebookView; conversationId?: string; openNote: string | null; onOpenNote: (id: string) => void }) {
  const { notebook, sources } = v;
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState(''); // "3/8" while uploading
  const picked = sources.filter((s) => s.selected);
  const all = sources.length > 0 && picked.length === sources.length;

  const add = async (list: File[]) => {
    const ok = sourceFilesOnly(list);
    if (!ok.length) return;
    setProgress(`0/${ok.length}`);
    await addSources(notebook.id, ok, (done) => setProgress(`${done}/${ok.length}`));
    setProgress('');
  };
  const { dragging, dropProps } = useFileDrop((list) => void add(list));

  return (
    <div className={cn('relative flex min-h-full flex-col gap-4 rounded-xl border border-transparent p-4 transition-[box-shadow,border-color]', dragging && DROP_RING)} {...dropProps}>
      {dragging && <DropOverlay label="Drop documents to add them as sources" className="rounded-xl" />}
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-medium">Sources</h2>
        <span className="text-xs text-muted-foreground">
          {picked.length}/{sources.length} used · {fmtTokens(picked.reduce((n, s) => n + s.tokens, 0))} tokens
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => input.current?.click()} disabled={!!progress}>
          {progress ? <Loader2 className="animate-spin" /> : <Plus />} {progress || 'Add sources'}
        </Button>
        <Button variant="outline" onClick={async () => { const id = await createNote(notebook.id); if (id) onOpenNote(id); }}>
          <NotebookPen /> Create note
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={SOURCE_ACCEPT}
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      {sources.length ? (
        <div>
          <label className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
            <span className="flex-1">Select all sources</span>
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary"
              checked={all}
              onChange={async () => {
                for (const s of sources) if (s.selected === all) await selectSource(notebook.id, s.id, !all);
              }}
              aria-label="Select all sources"
            />
          </label>
          <ul className="space-y-0.5">
            {sources.map((s) => (
              <li key={s.id} className={cn('group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50', s.id === openNote && 'bg-accent')}>
                {s.note ? <StickyNote className="size-4 shrink-0 text-amber-500" /> : <FileIcon name={s.name} className="size-4" />}
                {s.note ? (
                  <button type="button" onClick={() => onOpenNote(s.id)} className={cn('min-w-0 flex-1 truncate text-left text-sm hover:underline', !s.selected && 'text-muted-foreground')} title={`Open note "${s.name}"`}>
                    {s.name}
                  </button>
                ) : (
                  <span className={cn('min-w-0 flex-1 truncate text-sm', !s.selected && 'text-muted-foreground')} title={s.name}>
                    {s.name}
                  </span>
                )}
                <span className="text-xs text-muted-foreground">{fmtTokens(s.tokens)}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Remove ${s.name}`}
                  title={s.note ? 'Delete note' : 'Remove source'}
                  onClick={async () => {
                    const ok = await ask({ title: s.note ? 'Delete note?' : 'Remove source?', description: s.note ? `"${s.name}" will be deleted permanently.` : `"${s.name}" leaves this notebook.`, confirm: s.note ? 'Delete' : 'Remove', destructive: true });
                    if (ok !== null) void removeSource(notebook.id, s.id);
                  }}
                >
                  <X />
                </Button>
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={s.selected} onChange={(e) => void selectSource(notebook.id, s.id, e.target.checked)} aria-label={`Use ${s.name} in chats`} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">Ticked sources and notes are what this notebook's chats read. Each question gets only the passages that match it; the AI can still search the rest.</p>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Add PDF, Word, PowerPoint, Excel or text files, or drop them here. Or write a note.</p>
      )}
      {conversationId && (
        <div className="mt-2 border-t pt-4">
          <InfoPanel conversationId={conversationId} notebook />
        </div>
      )}
    </div>
  );
}
