import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { FileText, Loader2, MessagesSquare, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { conversationsQuery, notebookQuery } from '@/api/queries.ts';
import { addSources, deleteNotebook, removeSource, renameNotebook, selectSource, setNotebookMode } from '@/state/notebooks.ts';
import { chatPath } from '@/lib/paths.ts';
import { cn } from '@/lib/utils';
import type { ConvSummary, NotebookMode, NotebookView } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ask } from '@/components/layout/AskDialog.tsx';
import TopBar from '@/components/layout/TopBar.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import { SOURCE_ACCEPT, sourceFilesOnly } from '@/components/notebooks/sources.ts';

const MODES: { value: NotebookMode; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto', hint: 'Whole sources while they are small; for bigger ones, only the passages that match each question.' },
  { value: 'full', label: 'Full text', hint: 'The whole sources, as many as fit the model: the most complete, and the most tokens.' },
  { value: 'selective', label: 'Selective', hint: 'Only the passages that match each question: far fewer tokens. The AI can still search the sources for more.' },
];

export default function NotebookPage() {
  const { notebookId = '' } = useParams();
  const { data, error } = useQuery(notebookQuery(notebookId));
  const { data: chats = [] } = useQuery(conversationsQuery(''));
  if (error) return <p className="m-auto text-sm text-muted-foreground">{error.message}</p>;
  if (!data) return <Loader2 className="m-auto size-5 animate-spin text-muted-foreground" />;
  return (
    <>
      <TopBar />
      <div className="flex-1 overflow-y-auto p-6 sm:p-10">
        <Notebook key={data.notebook.id} v={data} chats={chats.filter((c) => c.notebook_id === data.notebook.id)} />
      </div>
    </>
  );
}

function Notebook({ v, chats }: { v: NotebookView; chats: ConvSummary[] }) {
  const { notebook, sources } = v;
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState(''); // "3/8" while uploading
  const picked = sources.filter((s) => s.selected);

  const add = async (list: File[]) => {
    const ok = sourceFilesOnly(list);
    if (!ok.length) return;
    setProgress(`0/${ok.length}`);
    await addSources(notebook.id, ok, (done) => setProgress(`${done}/${ok.length}`));
    setProgress('');
  };
  const { dragging, dropProps } = useFileDrop((list) => void add(list));

  return (
    <div className="mx-auto grid max-w-6xl gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-6">
        <div className="flex items-start gap-2">
          <h1 className="min-w-0 flex-1 truncate text-3xl font-semibold tracking-tight">{notebook.name}</h1>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Notebook options">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
              <DropdownMenuItem
                onSelect={async () => {
                  const name = await ask({ title: 'Rename notebook', input: notebook.name, confirm: 'Rename' });
                  if (name?.trim()) void renameNotebook(notebook.id, name.trim());
                }}
              >
                <Pencil /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={async () => {
                  const n = chats.length;
                  const ok = await ask({
                    title: 'Delete notebook?',
                    description: `"${notebook.name}"${n ? ` and its ${n} chat${n > 1 ? 's' : ''}` : ''} will be deleted permanently. Files a project or another notebook also uses are kept.`,
                    confirm: 'Delete',
                    destructive: true,
                  });
                  if (ok === null) return;
                  navigate('/notebooks'); // leave first: the page would otherwise refetch the deleted notebook
                  void deleteNotebook(notebook.id);
                }}
              >
                <Trash2 /> Delete notebook
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <Composer notebookId={notebook.id} placeholder={picked.length ? `Ask about ${picked.length === 1 ? picked[0].name : `${picked.length} sources`}` : `New chat in ${notebook.name}`} />

        {chats.length ? (
          <ul className="divide-y">
            {chats.map((c) => (
              <li key={c.id} className="rounded-md hover:bg-accent/50">
                <Link to={chatPath(c.id, null, notebook.id)} className="flex min-w-0 flex-col gap-0.5 px-3 py-3">
                  <span className="truncate text-sm font-medium">{c.title}</span>
                  <span className="text-xs text-muted-foreground">Last message {new Date(c.updated_at).toLocaleString()}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
            <MessagesSquare className="size-6" />
            Chats here answer from the sources that are ticked.
          </div>
        )}
      </div>

      {/* drop documents anywhere on this column to add them as sources */}
      <aside className={cn('relative -m-3 h-fit rounded-xl border border-transparent p-3 transition-[box-shadow,border-color] xl:pt-5', dragging && DROP_RING)} {...dropProps}>
        {dragging && <DropOverlay label="Drop documents to add them as sources" className="rounded-xl" />}
        <div className="flex items-center gap-2">
          <h2 className="flex-1 font-medium">Sources</h2>
          <span className="text-xs text-muted-foreground">
            {picked.length}/{sources.length} used · {fmtTokens(picked.reduce((n, s) => n + s.tokens, 0))} tokens
          </span>
          <Button variant="ghost" size="sm" onClick={() => input.current?.click()} disabled={!!progress}>
            {progress ? <Loader2 className="animate-spin" /> : <Plus />} {progress || 'Add'}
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
          <ul className="mt-3 space-y-0.5">
            {sources.map((s) => (
              <li key={s.id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50">
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={s.selected} onChange={(e) => void selectSource(notebook.id, s.id, e.target.checked)} aria-label={`Use ${s.name} in chats`} />
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <span className={cn('min-w-0 flex-1 truncate text-sm', !s.selected && 'text-muted-foreground')} title={s.name}>
                  {s.name}
                </span>
                <span className="text-xs text-muted-foreground">{fmtTokens(s.tokens)}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Remove ${s.name}`}
                  title="Remove source"
                  onClick={async () => {
                    const ok = await ask({ title: 'Remove source?', description: `"${s.name}" leaves this notebook.`, confirm: 'Remove', destructive: true });
                    if (ok !== null) void removeSource(notebook.id, s.id);
                  }}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Add PDF, Word, PowerPoint, Excel or text files, or drop them here.</p>
        )}
        {sources.length > 0 && (
          <>
            <p className="mt-3 text-xs text-muted-foreground">Ticked sources are what this notebook's chats read; untick one to leave it out.</p>
            <div className="mt-4 flex items-center gap-2">
              <span className="flex-1 text-sm">Chats read</span>
              <Select value={notebook.mode} onValueChange={(m) => void setNotebookMode(notebook.id, m as NotebookMode)}>
                <SelectTrigger size="sm" className="w-36" aria-label="How chats read the sources">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MODES.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">{MODES.find((m) => m.value === notebook.mode)?.hint}</p>
          </>
        )}
      </aside>
    </div>
  );
}
