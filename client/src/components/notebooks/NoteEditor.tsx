import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bold, ChevronRight, Code, Code2, Eye, Italic, Link2, List, ListOrdered, Minus, Pencil, Quote, Redo2, RemoveFormatting, Trash2, Type, Undo2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { removeSource, saveNote } from '@/state/notebooks.ts';
import { cn } from '@/lib/utils';
import { clearMarks, codeBlock, divider, enter, inline, lineStyle, link, type Edit } from '@/lib/note-format.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import Markdown from '@/components/chat/Markdown.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';

const textKey = (notebookId: string, noteId: string) => ['notebook-source-text', notebookId, noteId];
const SAVE_MS = 700; // after the last keystroke

// A note is a Markdown text source of the notebook: the chats read it like any other source. The toolbar writes the
// Markdown marks for you (the text stays plain Markdown); Preview shows it as it will read. Saved as you type.
export default function NoteEditor({ notebookId, noteId, onClose }: { notebookId: string; noteId: string; onClose: () => void }) {
  const { data, error } = useQuery({
    queryKey: textKey(notebookId, noteId),
    queryFn: () => api<{ name: string; text: string | null }>(`/notebooks/${notebookId}/sources/${noteId}/text`),
    staleTime: Infinity,
  });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <nav className="flex items-center gap-1 pb-3 text-sm">
        <button type="button" onClick={onClose} className="font-medium hover:underline">
          Studio
        </button>
        <ChevronRight className="size-4 text-muted-foreground" />
        <span className="text-muted-foreground">Note</span>
      </nav>
      {error ? (
        <p className="text-sm text-muted-foreground">This note no longer exists.</p>
      ) : data ? (
        <Editor key={noteId} notebookId={notebookId} noteId={noteId} first={{ title: data.name, text: data.text ?? '' }} onClose={onClose} />
      ) : (
        <Spinner className="m-auto size-5 text-muted-foreground" />
      )}
    </div>
  );
}

function Editor({ notebookId, noteId, first, onClose }: { notebookId: string; noteId: string; first: { title: string; text: string }; onClose: () => void }) {
  const [title, setTitle] = useState(first.title);
  const [text, setText] = useState(first.text);
  const [preview, setPreview] = useState(false);
  const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const area = useRef<HTMLTextAreaElement>(null);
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

  // Edits go through execCommand so the browser's own undo keeps working across toolbar actions.
  const put = (from: number, to: number, s: string, select?: [number, number]) => {
    const a = area.current!;
    a.focus();
    a.setSelectionRange(from, to);
    document.execCommand('insertText', false, s);
    if (select) a.setSelectionRange(select[0], select[1]);
  };
  // A toolbar action (lib/note-format.ts) on the text and selection; false: it had nothing to do.
  const edit = (fn: (v: string, s: number, e: number) => Edit | null) => {
    const a = area.current!;
    const x = fn(a.value, a.selectionStart, a.selectionEnd);
    if (x) put(x.from, x.to, x.insert, x.select);
    return !!x;
  };
  const bold = () => edit((v, s, e) => inline(v, s, e, '**'));
  const italic = () => edit((v, s, e) => inline(v, s, e, '*'));
  // Ctrl+B / I / K, and Enter going on with a list or a quote
  const keys = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // typing with an IME (Vietnamese Telex…): its keys are the IME's
    const key = e.key.toLowerCase();
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    const done = mod ? (key === 'b' ? bold() : key === 'i' ? italic() : key === 'k' ? edit(link) : false) : key === 'enter' && !e.shiftKey && !e.altKey && edit(enter);
    if (done) e.preventDefault();
  };
  const undo = (what: 'undo' | 'redo') => {
    area.current?.focus();
    document.execCommand(what);
  };

  const tools: ({ icon: typeof Bold; label: string; run: () => void } | null)[] = [
    { icon: Bold, label: 'Bold (Ctrl+B)', run: bold },
    { icon: Italic, label: 'Italic (Ctrl+I)', run: italic },
    { icon: Link2, label: 'Link (Ctrl+K)', run: () => edit(link) },
    { icon: Code, label: 'Code', run: () => edit((v, s, e) => inline(v, s, e, '`', 'code')) },
    { icon: Code2, label: 'Code block', run: () => edit(codeBlock) },
    null,
    { icon: List, label: 'Bulleted list', run: () => edit((v, s, e) => lineStyle(v, s, e, 'bullet')) },
    { icon: ListOrdered, label: 'Numbered list', run: () => edit((v, s, e) => lineStyle(v, s, e, 'number')) },
    { icon: Quote, label: 'Quote', run: () => edit((v, s, e) => lineStyle(v, s, e, 'quote')) },
    { icon: Minus, label: 'Divider', run: () => edit((v, _s, e) => divider(v, e)) },
    { icon: RemoveFormatting, label: 'Clear formatting (the selection, or the line)', run: () => edit(clearMarks) },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <Input className="h-auto flex-1 border-0 bg-transparent px-0 text-xl font-medium shadow-none focus-visible:ring-0 dark:bg-transparent" value={title} onChange={(e) => change({ title: e.target.value })} aria-label="Note title" placeholder="Untitled note" maxLength={100} />
        {state === 'failed' ? (
          <button type="button" className="text-xs text-destructive hover:underline" onClick={() => void flush()}>
            Not saved · Retry
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">{state === 'saving' ? 'Saving…' : 'Saved'}</span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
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
      <div className="flex flex-wrap items-center gap-0.5 border-b pb-2">
        <Button variant="ghost" size="icon-sm" aria-label="Undo" title="Undo" onClick={() => undo('undo')} disabled={preview}>
          <Undo2 />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Redo" title="Redo" onClick={() => undo('redo')} disabled={preview}>
          <Redo2 />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" disabled={preview} aria-label="Text style">
              <Type /> Style
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent onCloseAutoFocus={(e) => e.preventDefault()}>
            {[
              ['Normal text', 0],
              ['Heading 1', 1],
              ['Heading 2', 2],
              ['Heading 3', 3],
            ].map(([label, level]) => (
              <DropdownMenuItem key={label} onSelect={() => edit((v, s, e) => lineStyle(v, s, e, 'heading', level as number))}>
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {tools.map((t, i) =>
          t ? (
            <Button key={t.label} variant="ghost" size="icon-sm" aria-label={t.label} title={t.label} onClick={t.run} disabled={preview}>
              <t.icon />
            </Button>
          ) : (
            <span key={i} className="mx-1 h-5 w-px bg-border" />
          ),
        )}
        <Button variant={preview ? 'secondary' : 'ghost'} size="sm" className="ml-auto" onClick={() => setPreview(!preview)} aria-pressed={preview}>
          {preview ? <Pencil /> : <Eye />} {preview ? 'Edit' : 'Preview'}
        </Button>
      </div>
      {preview ? (
        <div className="min-h-0 flex-1 overflow-y-auto text-sm">{text.trim() ? <Markdown text={text} /> : <p className="text-muted-foreground">Nothing written yet.</p>}</div>
      ) : (
        <textarea
          ref={area}
          value={text}
          onChange={(e) => change({ text: e.target.value })}
          onKeyDown={keys}
          placeholder="Write here. The chats of this notebook read this note like a source; untick it on the left to leave it out."
          className={cn('min-h-0 flex-1 resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground')}
          aria-label="Note text"
          autoFocus
        />
      )}
    </div>
  );
}
