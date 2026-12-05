import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Code2, Eye, History, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { removeSource, saveNote } from '@/state/notebooks.ts';
import { guard } from '@/state/store.ts';
import type { NotebookView } from '@/types.ts';
import { cn } from '@/lib/utils';
import { enter, inline, link, type Edit } from '@/lib/note-format.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ask } from '@/components/layout/AskDialog.tsx';
import NoteDraft from '@/components/notebooks/NoteDraft.tsx';

const textKey = (notebookId: string, noteId: string) => ['notebook-source-text', notebookId, noteId];
// the note's older texts (server chat/notebooks.ts noteVersions): kept before the agent changed it, or before a restore
const historyKey = (noteId: string) => ['note-history', noteId];
type Version = { id: string; at: number; text: string };
const SAVE_MS = 700; // after the last keystroke

// A note is a Markdown text source of the notebook: the chats read it like any other source. By default it edits live
// like a rich-Markdown draft (NoteDraft), with an optional Source toggle for raw Markdown editing. Saved as you type.
export default function NoteEditor({
  notebookId,
  noteId,
  sources = [],
  onClose,
}: {
  notebookId: string;
  noteId: string;
  sources?: NotebookView['sources'];
  onClose: () => void;
}) {
  const { data, error } = useQuery({
    queryKey: textKey(notebookId, noteId),
    queryFn: () => api<{ name: string; text: string | null }>(`/notebooks/${notebookId}/sources/${noteId}/text`),
    staleTime: Infinity,
  });
  const [rev, setRev] = useState(0); // a restore loads the editor again with the old text
  return (
    <div className="flex h-full min-h-0 flex-col">
      {error ? (
        <>
          <nav className="flex items-center gap-1 pb-3 text-sm">
            <button type="button" onClick={onClose} className="font-medium hover:underline">
              Studio
            </button>
            <ChevronRight className="size-4 text-muted-foreground" />
            <span className="text-muted-foreground">Note</span>
          </nav>
          <p className="text-sm text-muted-foreground">This note no longer exists.</p>
        </>
      ) : data ? (
        <Editor key={`${noteId}:${rev}`} notebookId={notebookId} noteId={noteId} sources={sources} first={{ title: data.name, text: data.text ?? '' }} onClose={onClose} onRestored={() => setRev((r) => r + 1)} />
      ) : (
        <Spinner className="m-auto size-5 text-muted-foreground" />
      )}
    </div>
  );
}

function Editor({
  notebookId,
  noteId,
  sources,
  first,
  onClose,
  onRestored,
}: {
  notebookId: string;
  noteId: string;
  sources: NotebookView['sources'];
  first: { title: string; text: string };
  onClose: () => void;
  onRestored: () => void;
}) {
  const [title, setTitle] = useState(first.title);
  const [text, setText] = useState(first.text);
  const [sourceMode, setSourceMode] = useState(false);
  const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const area = useRef<HTMLTextAreaElement>(null);
  const draftFocus = useRef<(() => void) | null>(null);
  const latest = useRef({ title, text });
  const dirty = useRef(false);
  latest.current = { title, text };

  const flush = async () => {
    if (!dirty.current) return;
    dirty.current = false;
    const { title, text } = latest.current;
    queryClient.setQueryData(textKey(notebookId, noteId), { name: title, text });
    const v = await saveNote(notebookId, noteId, { title: title.trim() || undefined, text });
    if (dirty.current) return; // typed on meanwhile: that saves next
    if (!v) {
      dirty.current = true; // the next keystroke, or Retry, saves it again
      return setState('failed');
    }
    setState('saved');
    // the name the server kept: made unique among the sources ("Notes (2)"), or the old one for an empty title
    const name = v.sources.find((x) => x.id === noteId)?.name;
    if (name && name !== title) {
      setTitle(name);
      queryClient.setQueryData(textKey(notebookId, noteId), { name, text });
    }
  };
  const change = (patch: Partial<typeof first>) => {
    if (patch.title !== undefined) setTitle(patch.title);
    if (patch.text !== undefined) setText(patch.text);
    dirty.current = true;
    setState('saving');
  };
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => void flush(), SAVE_MS);
    return () => clearTimeout(t);
  }, [title, text]);
  useEffect(() => () => void flush(), []); // closing or switching notes saves what is pending

  const history = useQuery({ queryKey: historyKey(noteId), queryFn: () => api<Version[]>(`/notebooks/${notebookId}/notes/${noteId}/history`) });
  const restore = async (v: Version) => {
    await flush();
    const r = await guard(() => api<{ text: string }>(`/notebooks/${notebookId}/notes/${noteId}/history/${v.id}/restore`, 'POST'));
    if (!r) return;
    queryClient.setQueryData(textKey(notebookId, noteId), { name: latest.current.title, text: r.text });
    for (const key of [historyKey(noteId), ['notebook', notebookId]]) void queryClient.invalidateQueries({ queryKey: key });
    toast.success('Restored. The text it replaced is in History.');
    onRestored();
  };

  // Raw Markdown textarea shortcuts (Ctrl+B/I/K, Enter list continuation)
  const put = (from: number, to: number, s: string, select?: [number, number]) => {
    const a = area.current!;
    a.focus();
    a.setSelectionRange(from, to);
    document.execCommand('insertText', false, s);
    if (select) a.setSelectionRange(select[0], select[1]);
  };
  const edit = (fn: (v: string, s: number, e: number) => Edit | null) => {
    const a = area.current!;
    const x = fn(a.value, a.selectionStart, a.selectionEnd);
    if (x) put(x.from, x.to, x.insert, x.select);
    return !!x;
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // typing with an IME (Vietnamese Telex…): its keys are the IME's
    const key = e.key.toLowerCase();
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    const done = mod
      ? (key === 'b' ? edit((v, s, end) => inline(v, s, end, '**')) : key === 'i' ? edit((v, s, end) => inline(v, s, end, '*')) : key === 'k' ? edit(link) : false)
      : key === 'enter' && !e.shiftKey && !e.altKey && edit(enter);
    if (done) e.preventDefault();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-1.5 border-b pb-2.5 text-sm">
        <nav className="flex min-w-0 flex-1 items-center gap-1">
          <button type="button" onClick={onClose} className="cursor-pointer font-medium hover:underline">
            Studio
          </button>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-muted-foreground">Note</span>
        </nav>
        {state === 'failed' ? (
          <button type="button" className="cursor-pointer text-xs text-destructive hover:underline" onClick={() => void flush()}>
            Not saved · Retry
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">{state === 'saving' ? 'Saving…' : 'Saved'}</span>
        )}
        <Button
          type="button"
          variant={sourceMode ? 'secondary' : 'ghost'}
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => setSourceMode(!sourceMode)}
          aria-pressed={sourceMode}
          title={sourceMode ? 'Back to visual draft' : 'Edit raw Markdown'}
        >
          {sourceMode ? <Eye /> : <Code2 />}
          {sourceMode ? 'Draft' : 'Source'}
        </Button>
        {!!history.data?.length && (
          <DropdownMenu onOpenChange={(open) => open && void history.refetch()}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon-xs" aria-label="History" title="History: older texts of this note">
                <History />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80">
              <p className="px-2 py-1.5 text-xs text-muted-foreground">Kept before the agent changed this note, or before a restore. Click one to bring it back.</p>
              {history.data.map((v) => (
                <DropdownMenuItem key={v.id} className="flex-col items-start gap-0.5" onSelect={() => void restore(v)}>
                  <span className="text-xs font-medium">{new Date(v.at).toLocaleString()}</span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">{v.text.replace(/\s+/g, ' ').trim().slice(0, 160) || 'Empty'}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Delete note"
          title="Delete note"
          onClick={async () => {
            if ((await ask({ title: 'Delete note?', description: `"${title}" will be deleted permanently.`, confirm: 'Delete', destructive: true })) === null) return;
            dirty.current = false;
            onClose();
            void removeSource(notebookId, noteId);
          }}
        >
          <Trash2 />
        </Button>
      </div>

      <Input
        className="h-auto border-0 bg-transparent px-0 text-xl font-semibold shadow-none focus-visible:ring-0 dark:bg-transparent"
        value={title}
        onChange={(e) => change({ title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (sourceMode) area.current?.focus();
            else draftFocus.current?.();
          }
        }}
        aria-label="Note title"
        placeholder="Untitled note"
        maxLength={100}
      />

      {sourceMode ? (
        <textarea
          ref={area}
          value={text}
          onChange={(e) => change({ text: e.target.value })}
          onKeyDown={keys}
          placeholder="Write Markdown here. The chats of this notebook read this note like a source; untick it on the left to leave it out."
          className={cn('min-h-0 flex-1 resize-none bg-transparent font-mono text-xs leading-relaxed outline-none placeholder:text-muted-foreground')}
          aria-label="Note Markdown source"
          autoFocus
        />
      ) : (
        <NoteDraft
          notebookId={notebookId}
          value={text}
          sources={sources}
          onChange={(md) => change({ text: md })}
          focusRef={draftFocus}
        />
      )}
    </div>
  );
}
