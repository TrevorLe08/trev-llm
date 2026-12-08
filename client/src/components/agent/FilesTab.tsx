import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronRight, FileDiff, Globe, ListTree, Maximize2, Minimize2, MoreHorizontal, Undo2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { openPage } from './BrowserView.tsx';
import { api } from '@/api/client.ts';
import { folderKey } from '@/state/chat.ts';
import { folderIconUrl } from '@/lib/file-icons.ts';
import { folderTree, patchView, type Changed, type Dir } from '@/lib/patch.ts';
import { langOf } from '@/lib/tool-view.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { Code, MarkdownFile } from '@/components/chat/Markdown.tsx';
import { LineCounts } from '@/components/chat/ToolCallCard.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { setFileView, setPanelWide, useStore, type FileView } from '@/state/store.ts';

interface Review {
  runs: string[]; // the replies that have a snapshot to compare with
  from: string | null;
  files: Changed[];
  patch?: string;
}

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const PICTURE = /\.(png|jpe?g|gif|webp|bmp|ico)$/i;
const PAGE = /\.(html?|svg)$/i; // opens in the run's browser
// git's letters as the editor shows them: U for a file that was not there before
const STATUS: Record<string, [letter: string, label: string, color: string]> = {
  A: ['U', 'New file', 'text-green-600 dark:text-green-500'],
  M: ['M', 'Changed', 'text-amber-600 dark:text-amber-400'],
  D: ['D', 'Deleted', 'text-red-600 dark:text-red-400'],
};
const statusOf = (c: Changed) => STATUS[c.status] ?? STATUS.M;
const Letter = ({ c }: { c: Changed }) => (
  <span className={cn('w-3 shrink-0 text-center text-xs font-semibold', statusOf(c)[2])} title={statusOf(c)[1]}>
    {statusOf(c)[0]}
  </span>
);
const ROW = 'group flex h-7 w-full items-center gap-1.5 rounded-md px-1 text-left hover:bg-accent/60';

// An agent run's Files tab, as a code editor's review of a session: the files that differ from how the folder was
// before a run (each opens as a diff, each can be undone), and the folder's tree with those files marked. What the
// list shows is what Undo takes back.
// show: a file to open now (named in the chat), then onShown
export default function FilesTab({ conversationId, replies, busy, touched, onUndo, show, onShown }: { conversationId: string; replies: string[]; busy: boolean; touched: string[]; onUndo: (replyId: string, paths?: string[], alone?: boolean) => void; show?: string | null; onShown?: () => void }) {
  const [picked, setPicked] = useState<string>(); // the reply to compare with; none: the first
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<string | null>(null); // the file shown
  useEffect(() => {
    if (!show) return;
    setOpen(show);
    onShown?.();
  }, [show]);
  // a file opens wide, to read; the panel goes back to its width with the file closed, or this tab left
  useEffect(() => {
    setPanelWide(!!open);
  }, [open]);
  useEffect(() => () => void setPanelWide(false), []);
  const view = useStore((s) => s.fileView);
  const side = useStore((s) => s.panelSide);
  const [shut, setShut] = useState(0); // Collapse all folders: the tree drawn again, every folder closed
  const filterRef = useRef<HTMLInputElement>(null);
  // Go to file: the filter of the folder's tree, shown beside an open file if it was hidden
  const goTo = () => {
    if (open && !view.tree) setFileView({ tree: true });
    setTimeout(() => (filterRef.current?.focus(), filterRef.current?.select())); // once the tree is drawn
  };
  // the editor's keys while this tab shows: Ctrl+P goes to a file, Ctrl+Shift+Y shows or hides the tree beside a file
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.code === 'KeyP' && !e.shiftKey) (e.preventDefault(), goTo());
      else if (e.code === 'KeyY' && e.shiftKey && open) (e.preventDefault(), setFileView({ tree: !view.tree }));
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const live = { refetchInterval: busy ? 5000 : (false as const), placeholderData: <T,>(p: T) => p }; // a run changes the folder as it goes
  const changes = useQuery({
    queryKey: [...folderKey(conversationId), 'changes', picked ?? '', replies.length, busy],
    queryFn: () => api<Review>(`/conversations/${conversationId}/changes${picked ? `?from=${picked}` : ''}`),
    ...live,
  });
  const tree = useQuery({
    queryKey: [...folderKey(conversationId), 'files', replies.length, busy],
    queryFn: () => api<{ files: string[]; more: boolean }>(`/conversations/${conversationId}/files`),
    ...live,
  });
  const review = changes.data;
  const files = review?.files ?? [];
  const byPath = new Map(files.map((c) => [c.path, c]));
  const from = review?.from;
  const add = files.reduce((n, c) => n + (c.add ?? 0), 0);
  const del = files.reduce((n, c) => n + (c.del ?? 0), 0);
  const q = filter.trim().toLowerCase();
  const found = q ? (tree.data?.files ?? []).filter((p) => !p.endsWith('/') && p.toLowerCase().includes(q)).slice(0, 200) : null;
  // the same text in the files' lines, once typing pauses
  const [grepQ, setGrepQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setGrepQ(filter.trim()), 300);
    return () => clearTimeout(t);
  }, [filter]);
  const grep = useQuery({
    queryKey: [...folderKey(conversationId), 'grep', grepQ, replies.length, busy],
    queryFn: () => api<{ hits: { path: string; line: number; text: string }[]; more: boolean }>(`/conversations/${conversationId}/grep?q=${encodeURIComponent(grepQ)}`),
    enabled: grepQ.length >= 2,
  });

  const [, setParams] = useSearchParams();
  const fileRow = (path: string, depth = 0, whole = false) => {
    const c = byPath.get(path);
    return (
      <li key={path} className="group/file relative">
        <button type="button" className={cn(ROW, open === path && 'bg-accent')} style={{ paddingLeft: `${0.25 + depth * 0.875}rem` }} onClick={() => setOpen(path)} title={path} aria-current={open === path || undefined}>
          <FileIcon name={path} className="size-4" />
          <span className={cn('min-w-0 truncate', c && statusOf(c)[2], c?.status === 'D' && 'line-through')}>{base(path)}</span>
          {whole && path.includes('/') && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{path.slice(0, path.lastIndexOf('/'))}</span>}
          <span className="flex-1" />
          {c && <Letter c={c} />}
          {PAGE.test(path) && c?.status !== 'D' && <span className="w-6 shrink-0" />}
        </button>
        {PAGE.test(path) && c?.status !== 'D' && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-0.5 right-0 size-6 pointer-fine:opacity-0 pointer-fine:group-hover/file:opacity-100 focus-visible:opacity-100"
            onClick={() => {
              setParams((p) => (p.set('browser', 'live'), p), { replace: true });
              void openPage(conversationId, path);
            }}
            aria-label={`Open ${path} in the browser`}
            title="Open in the browser"
          >
            <Globe />
          </Button>
        )}
      </li>
    );
  };

  // the folder's tree with its filter (Enter opens the first file found): under the changed files, or beside an open file
  const folder = (className?: string) => (
    <section className={cn('space-y-2', className)} aria-label="Folder">
      <Input
        ref={filterRef}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && found?.[0]) setOpen(found[0]);
          if (e.key === 'Escape' && filter) (e.stopPropagation(), setFilter(''));
        }}
        placeholder="Go to file or find in files… (Ctrl+P)"
        aria-label="Filter files and find in them"
        className="h-8 text-sm"
      />
      {tree.error ? (
        <p className="text-muted-foreground">{tree.error.message}</p>
      ) : !tree.data ? (
        <Spinner className="mx-auto size-5 text-muted-foreground" />
      ) : found ? (
        <>
          <ul>{found.length ? found.map((p) => fileRow(p, 0, true)) : <li className="px-1 text-muted-foreground">No file name matches.</li>}</ul>
          {q.length >= 2 && (
            <section aria-label="Found in files">
              <p className="px-1 pt-1 text-xs font-medium text-muted-foreground">In files</p>
              {grep.error ? (
                <p className="px-1 text-muted-foreground">{grep.error.message}</p>
              ) : !grep.data || grepQ !== filter.trim() ? (
                <Spinner className="mx-auto size-4 text-muted-foreground" />
              ) : grep.data.hits.length ? (
                <ul>
                  {grep.data.hits.map((h) => (
                    <li key={`${h.path}:${h.line}`}>
                      <button type="button" className={ROW} onClick={() => setOpen(h.path)} title={`${h.path}:${h.line}`}>
                        <FileIcon name={h.path} className="size-4" />
                        <span className="min-w-0 flex-1 truncate">
                          <span className="text-muted-foreground">
                            {base(h.path)}:{h.line}
                          </span>{' '}
                          {h.text}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-1 text-muted-foreground">No line contains it.</p>
              )}
              {grep.data?.more && <p className="px-1 text-xs text-muted-foreground">Only the first 100 lines: type something more specific.</p>}
            </section>
          )}
        </>
      ) : (
        <ul key={shut}>
          <Folder dir={folderTree(tree.data.files, files)} depth={0} fileRow={fileRow} />
        </ul>
      )}
      {tree.data?.more && <p className="text-xs text-muted-foreground">A big folder: only its first 5,000 entries are listed.</p>}
    </section>
  );

  // the open file takes the tab's place, beside the chat, as an editor's file pane (not a dialog over the chat), with the
  // tree beside it when asked: on the panel's outer edge by default, so the file sits next to the chat
  if (open) {
    const file = <FileReview key={open} conversationId={conversationId} path={open} change={byPath.get(open)} from={from ?? undefined} busy={busy} onUndo={onUndo} onClose={() => setOpen(null)} view={view} onGoTo={goTo} onCollapse={() => setShut((n) => n + 1)} />;
    if (!view.tree) return file;
    const treeLeft = view.treeAt === 'auto' ? side === 'left' : view.treeAt === 'left';
    return (
      <div className={cn('flex min-h-full gap-3', !treeLeft && 'flex-row-reverse')}>
        <aside className={cn('sticky top-0 max-h-[calc(100dvh-7rem)] w-56 shrink-0 self-start overflow-y-auto', treeLeft ? 'border-r pr-2' : 'border-l pl-2')}>{folder()}</aside>
        <div className="min-w-0 flex-1">{file}</div>
      </div>
    );
  }

  return (
    <>
      <section className="space-y-2" aria-label="Changed files">
        {review && review.runs.length > 0 && from ? (
          <>
            <div className="flex items-center gap-2">
              <Select value={from} onValueChange={setPicked}>
                <SelectTrigger size="sm" aria-label="Changes since" className="min-w-0 flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {review.runs.map((id, n) => (
                    <SelectItem key={id} value={id}>
                      {n === 0 ? 'All runs' : `Since run ${replies.indexOf(id) + 1}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="ghost" size="sm" className="h-8 text-xs" disabled={busy || !files.length} onClick={() => onUndo(from)} title="Put the folder back as it was then: every file in this list">
                <Undo2 /> Undo all
              </Button>
              {review.runs.indexOf(from) < review.runs.length - 1 && (
                <Button variant="ghost" size="sm" className="h-8 text-xs" disabled={busy} onClick={() => onUndo(from, undefined, true)} title="Undo what this run did, and keep what the later runs did">
                  Only run {replies.indexOf(from) + 1}
                </Button>
              )}
            </div>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              {files.length} file{files.length === 1 ? '' : 's'} changed <LineCounts add={add} del={del} />
            </p>
            <ul>
              {files.map((c) => (
                <li key={c.path} className="group flex items-center rounded-md hover:bg-accent/60">
                  <button type="button" className="flex h-7 min-w-0 flex-1 items-center gap-1.5 px-1 text-left" onClick={() => setOpen(c.path)} title={`${c.path} · ${statusOf(c)[1]}: open the diff`}>
                    <Letter c={c} />
                    <FileIcon name={c.path} className="size-4" />
                    <span className={cn('shrink-0', c.status === 'D' && 'line-through')}>{base(c.path)}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{c.path.includes('/') ? c.path.slice(0, c.path.lastIndexOf('/')) : ''}</span>
                    <span className="text-xs">
                      <LineCounts add={c.add} del={c.del} />
                    </span>
                  </button>
                  <Button variant="ghost" size="icon-sm" className="pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 focus-visible:opacity-100" disabled={busy} onClick={() => onUndo(from, [c.path])} aria-label={`Undo the changes to ${c.path}`} title="Undo this file">
                    <Undo2 />
                  </Button>
                </li>
              ))}
            </ul>
            {!files.length && <p className="text-muted-foreground">The folder is as it was then.</p>}
          </>
        ) : changes.isPending ? (
          <Spinner className="mx-auto size-5 text-muted-foreground" />
        ) : changes.error ? (
          <p className="text-muted-foreground">{changes.error.message}</p>
        ) : touched.length ? (
          // no snapshot (Git is missing, or the folder is too big): only what the agent's own steps say
          <>
            <p className="text-xs text-muted-foreground">No snapshot of the folder, so nothing to compare with or undo. Files the agent wrote:</p>
            <ul>{touched.map((p) => fileRow(p, 0, true))}</ul>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-muted-foreground">
            <FileDiff className="size-6" />
            No file changed yet. Files the run changes show here, each with its diff and its own Undo.
          </div>
        )}
      </section>

      {folder('border-t pt-3')}

    </>
  );
}

// A folder's contents: folders first (folded until opened; a dot marks one with changed files inside), then files.
function Folder({ dir, depth, fileRow }: { dir: Dir; depth: number; fileRow: (path: string, depth: number) => React.ReactNode }) {
  return (
    <>
      {dir.dirs.map((d) => (
        <FolderRow key={d.path} dir={d} depth={depth} fileRow={fileRow} />
      ))}
      {dir.files.map((p) => fileRow(p, depth))}
    </>
  );
}

function FolderRow({ dir, depth, fileRow }: { dir: Dir; depth: number; fileRow: (path: string, depth: number) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" className={ROW} style={{ paddingLeft: `${0.25 + depth * 0.875}rem` }} aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
        <img src={folderIconUrl(open)} alt="" draggable={false} className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{dir.name}</span>
        {dir.changed && <span className="mr-1 size-1.5 shrink-0 rounded-full bg-amber-500" title="Changed files inside" />}
      </button>
      {open && (
        <ul>
          <Folder dir={dir} depth={depth + 1} fileRow={fileRow} />
        </ul>
      )}
    </li>
  );
}

// One file of the folder: its path, what changed in it since `from` (red and green lines), and the file as it is now.
// view: how it is drawn (the store's, set from its ⋯ menu as an editor's view settings)
function FileReview({ conversationId, path, change, from, busy, onUndo, onClose, view, onGoTo, onCollapse }: { conversationId: string; path: string; change?: Changed; from?: string; busy: boolean; onUndo: (replyId: string, paths?: string[]) => void; onClose: () => void; view: FileView; onGoTo: () => void; onCollapse: () => void }) {
  const gone = change?.status === 'D';
  const [tab, setTab] = useState<'diff' | 'file'>(change ? 'diff' : 'file');
  const picture = PICTURE.test(path);
  const url = `/conversations/${conversationId}/file?path=${encodeURIComponent(path)}`;
  const diff = useQuery({
    queryKey: [...folderKey(conversationId), 'diff', from ?? '', path, change?.add, change?.del],
    queryFn: () => api<Review>(`/conversations/${conversationId}/changes?path=${encodeURIComponent(path)}${from ? `&from=${from}` : ''}`),
    enabled: !!change && tab === 'diff',
  });
  const file = useQuery({ queryKey: [...folderKey(conversationId), 'file', path, change?.add, change?.del], queryFn: () => api<{ text: string }>(url), enabled: tab === 'file' && !picture && !gone });
  const lines = diff.data?.patch !== undefined ? patchView(diff.data.patch) : undefined;
  const parts = path.split('/');
  const markdown = /\.(md|markdown)$/i.test(path);
  const wide = useStore((st) => st.panelWide);
  const codeView = { className: cn('my-0 text-xs', view.wrap && 'code-wrap', view.guides && 'code-guides', view.whitespace && 'show-ws'), show: { whitespace: view.whitespace, guides: view.guides, tabSize: view.tabSize } };
  const toggle = (k: 'wrap' | 'guides' | 'whitespace' | 'pastEnd' | 'tree') => setFileView({ [k]: !view[k] });
  const checked = (on: boolean) => <Check className={cn('ml-auto', !on && 'invisible')} />;
  const keys = (k: string) => <span className="ml-auto text-xs text-muted-foreground">{k}</span>;
  const tabBtn = (on: boolean, label: string, pick: () => void) => (
    <button key={label} role="tab" aria-selected={on} onClick={pick} className={cn('cursor-pointer rounded-md px-2.5 py-1 text-sm text-muted-foreground hover:text-foreground', on && 'bg-muted font-medium text-foreground')}>
      {label}
    </button>
  );
  return (
    // Esc goes back to the files, but not an Esc that closes its menu: a portal, whose keys still come up here
    <section className={cn('flex min-h-full flex-col gap-3', view.pastEnd && 'pb-[60vh]')} style={{ tabSize: view.tabSize }} aria-label={`File ${path}`} onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.contains(e.target as Node) && onClose()}>
      <div className="flex items-center gap-1.5">
        <Button variant="ghost" size="icon-sm" className="-ml-1.5 shrink-0" onClick={onClose} aria-label="Back to the files" title="Back to the files (Esc)" autoFocus>
          <ArrowLeft />
        </Button>
        <FileIcon name={path} className="size-4" />
        <h3 className="min-w-0 truncate text-base font-medium">{base(path)}</h3>
        {change && <span className={cn('shrink-0 text-xs font-medium', statusOf(change)[2])}>{statusOf(change)[1]}</span>}
        {change && (
          <span className="shrink-0 text-xs">
            <LineCounts add={change.add} del={change.del} />
          </span>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="icon-sm" className={cn('shrink-0', view.tree && 'bg-accent')} onClick={() => toggle('tree')} aria-label="Show file tree" aria-pressed={view.tree} title="Show file tree (Ctrl+Shift+Y)">
          <ListTree />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="View options" title="View options">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onSelect={onGoTo}>Go to file {keys('Ctrl+P')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => toggle('tree')}>Show file tree {view.tree ? checked(true) : keys('Ctrl+Shift+Y')}</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                File tree position <span className="ml-auto pl-3 text-xs text-muted-foreground capitalize">{view.treeAt === 'auto' ? 'Automatic' : view.treeAt}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {(['auto', 'left', 'right'] as const).map((at) => (
                  <DropdownMenuItem key={at} onSelect={() => setFileView({ treeAt: at, tree: true })} title={at === 'auto' ? 'On the panel’s outer edge, so the file sits next to the chat' : undefined}>
                    {at === 'auto' ? 'Automatic' : at === 'left' ? 'Left' : 'Right'} {checked(view.treeAt === at)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!view.tree} onSelect={onCollapse}>
              Collapse all folders
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={(e) => (e.preventDefault(), toggle('wrap'))}>Word wrap {checked(view.wrap)}</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                Tab size <span className="ml-auto pl-3 text-xs text-muted-foreground">{view.tabSize}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {[2, 4, 8].map((n) => (
                  <DropdownMenuItem key={n} onSelect={() => setFileView({ tabSize: n })}>
                    {n} {checked(view.tabSize === n)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>More settings</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-52">
                <DropdownMenuItem onSelect={(e) => (e.preventDefault(), toggle('guides'))}>Indent guides {checked(view.guides)}</DropdownMenuItem>
                <DropdownMenuItem onSelect={(e) => (e.preventDefault(), toggle('whitespace'))}>Show whitespace {checked(view.whitespace)}</DropdownMenuItem>
                <DropdownMenuItem onSelect={(e) => (e.preventDefault(), toggle('pastEnd'))}>Scroll past end {checked(view.pastEnd)}</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={() => setPanelWide(!wide)} aria-label={wide ? 'Narrow the panel' : 'Widen the panel to read'} title={wide ? 'Narrow the panel' : 'Widen the panel to read'} aria-pressed={wide}>
          {wide ? <Minimize2 /> : <Maximize2 />}
        </Button>
      </div>
      {/* the path, folder by folder */}
      <p className="-mt-2 truncate font-mono text-xs text-muted-foreground" title={path}>
        {parts.map((p, i) => (
          <span key={i}>
            {i > 0 && <span className="mx-1 opacity-60">›</span>}
            <span className={cn(i === parts.length - 1 && 'text-foreground')}>{p}</span>
          </span>
        ))}
      </p>
      {change && (
        <div className="flex flex-wrap items-center gap-1">
          <div className="flex flex-1 gap-1" role="tablist" aria-label="What to show">
            {tabBtn(tab === 'diff', 'Changes', () => setTab('diff'))}
            {!gone && tabBtn(tab === 'file', 'File', () => setTab('file'))}
          </div>
          {from && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => (onUndo(from, [path]), onClose())}>
              <Undo2 /> Undo this file
            </Button>
          )}
        </div>
      )}
      <div className="min-w-0">
        {tab === 'diff' ? (
          diff.error ? (
            <p className="text-sm text-muted-foreground">{diff.error.message}</p>
          ) : lines === undefined ? (
            <Spinner className="mx-auto size-5 text-muted-foreground" />
          ) : lines ? (
            <Code lang={langOf(path)} text={lines.text} gutter={lines.gutter} marks={lines.marks} bare {...codeView} />
          ) : (
            <p className="text-sm text-muted-foreground">{diff.data?.patch ? 'Not a text file: there are no lines to compare.' : 'Nothing differs in this file now.'}</p>
          )
        ) : picture ? (
          <img src={`/api${url}&raw=1`} alt={path} className="mx-auto max-h-[70vh] max-w-full rounded-lg border object-contain" />
        ) : file.error ? (
          <p className="text-sm text-muted-foreground">{file.error.message}</p>
        ) : !file.data ? (
          <Spinner className="mx-auto size-5 text-muted-foreground" />
        ) : markdown ? (
          <MarkdownFile text={file.data.text} />
        ) : (
          <Code lang={langOf(path)} text={file.data.text.replace(/\r\n/g, '\n').replace(/\n$/, '')} start={1} bare {...codeView} />
        )}
      </div>
    </section>
  );
}
