import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bold, ChevronRight, Code, Code2, Eye, Italic, Link2, List, ListOrdered, Loader2, Minus, Pencil, Quote, Redo2, RemoveFormatting, Trash2, Type, Undo2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { removeSource, saveNote } from '@/state/notebooks.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import Markdown from '@/components/chat/Markdown.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';

const textKey = (notebookId: string, noteId: string) => ['notebook-source-text', notebookId, noteId];
const SAVE_MS = 700; // after the last keystroke

// Markdown marks removed from a selection ("clear formatting").
const plain = (s: string) =>
  s
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '');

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
        <Loader2 className="m-auto size-5 animate-spin text-muted-foreground" />
      )}
    </div>
  );
}

function Editor({ notebookId, noteId, first, onClose }: { notebookId: string; noteId: string; first: { title: string; text: string }; onClose: () => void }) {
  const [title, setTitle] = useState(first.title);
  const [text, setText] = useState(first.text);
  const [preview, setPreview] = useState(false);
  const [state, setState] = useState<'saved' | 'saving'>('saved');
  const area = useRef<HTMLTextAreaElement>(null);
  const latest = useRef({ title, text });
  const dirty = useRef(false);
  latest.current = { title, text };

  const flush = async () => {
    if (!dirty.current) return;
    dirty.current = false;
    const { title, text } = latest.current;
    queryClient.setQueryData(textKey(notebookId, noteId), { name: title, text });
    await saveNote(notebookId, noteId, { title: title.trim() || undefined, text });
    if (!dirty.current) setState('saved');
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
  const wrap = (l: string, r = l, placeholder = 'text') => {
    const a = area.current!;
    const [s, e] = [a.selectionStart, a.selectionEnd];
    const inner = a.value.slice(s, e) || placeholder;
    put(s, e, l + inner + r, [s + l.length, s + l.length + inner.length]);
  };
  // Applies to every line the selection touches.
  const lines = (fn: (line: string, i: number) => string) => {
    const a = area.current!;
    const from = a.value.lastIndexOf('\n', a.selectionStart - 1) + 1;
    const nl = a.value.indexOf('\n', a.selectionEnd);
    const to = nl < 0 ? a.value.length : nl;
    const out = a.value.slice(from, to).split('\n').map(fn).join('\n');
    put(from, to, out, [from, from + out.length]);
  };
  const toggle = (mark: string) => lines((l) => (l.startsWith(mark) ? l.slice(mark.length) : mark + l));
  const style = (level: number) => lines((l) => (level ? '#'.repeat(level) + ' ' : '') + l.replace(/^#{1,6}\s+/, ''));
  const link = () => {
    const a = area.current!;
    const [s, e] = [a.selectionStart, a.selectionEnd];
    const label = a.value.slice(s, e) || 'link text';
    put(s, e, `[${label}](https://)`, [s + label.length + 3, s + label.length + 11]);
  };
  const clear = () => {
    const a = area.current!;
    const [s, e] = [a.selectionStart, a.selectionEnd];
    if (s !== e) put(s, e, plain(a.value.slice(s, e)));
  };
  const undo = (what: 'undo' | 'redo') => {
    area.current?.focus();
    document.execCommand(what);
  };

  const tools: ({ icon: typeof Bold; label: string; run: () => void } | null)[] = [
    { icon: Bold, label: 'Bold', run: () => wrap('**') },
    { icon: Italic, label: 'Italic', run: () => wrap('_') },
    { icon: Link2, label: 'Link', run: link },
    { icon: Code, label: 'Code', run: () => wrap('`', '`', 'code') },
    { icon: Code2, label: 'Code block', run: () => wrap('\n```\n', '\n```\n', 'code') },
    null,
    { icon: List, label: 'Bulleted list', run: () => toggle('- ') },
    { icon: ListOrdered, label: 'Numbered list', run: () => lines((l, i) => (/^\d+\.\s/.test(l) ? l.replace(/^\d+\.\s/, '') : `${i + 1}. ${l}`)) },
    { icon: Quote, label: 'Quote', run: () => toggle('> ') },
    { icon: Minus, label: 'Divider', run: () => put(area.current!.selectionEnd, area.current!.selectionEnd, '\n\n---\n\n') },
    { icon: RemoveFormatting, label: 'Clear formatting of the selection', run: clear },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <Input className="h-auto flex-1 border-0 bg-transparent px-0 text-xl font-medium shadow-none focus-visible:ring-0 dark:bg-transparent" value={title} onChange={(e) => change({ title: e.target.value })} aria-label="Note title" placeholder="Untitled note" maxLength={100} />
        <span className="text-xs text-muted-foreground">{state === 'saving' ? 'Saving…' : 'Saved'}</span>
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
              <DropdownMenuItem key={label} onSelect={() => style(level as number)}>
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
          placeholder="Write here. The chats of this notebook read this note like a source; untick it on the left to leave it out."
          className={cn('min-h-0 flex-1 resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground')}
          aria-label="Note text"
          autoFocus
        />
      )}
    </div>
  );
}
