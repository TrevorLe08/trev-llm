import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useMatch, useNavigate, useParams } from 'react-router';
import { ArrowLeft, BookOpen, MoreHorizontal, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Trash2 } from 'lucide-react';
import { conversationsQuery, notebookQuery } from '@/api/queries.ts';
import { deleteNotebook, renameNotebook, setNotebookIcon } from '@/state/notebooks.ts';
import { closeDrawer, setNotebookPanels, toggleNotebookPanel, useStore } from '@/state/store.ts';
import Drawer from '@/components/layout/Drawer.tsx';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ask } from '@/components/layout/AskDialog.tsx';
import { EmojiButton } from '@/components/layout/EmojiPicker.tsx';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import NoteEditor from '@/components/notebooks/NoteEditor.tsx';
import SourcesPanel from '@/components/notebooks/SourcesPanel.tsx';
import Studio from '@/components/notebooks/Studio.tsx';

const WIDE = 640; // the sources panel's width while a source or the web research is read in it

// A notebook's own screen, in place of the app sidebar: sources and notes on the left (and, in a chat, its context),
// the chat in the middle, Studio on the right (or the note being written). /notebooks/:id and /notebooks/:id/chat/:id.
export function NotebookWorkspace() {
  const { notebookId = '' } = useParams();
  const conversationId = useMatch('/notebooks/:notebookId/chat/:conversationId')?.params.conversationId;
  const { data, error } = useQuery(notebookQuery(notebookId));
  const { data: chats = [] } = useQuery(conversationsQuery(''));
  const [note, setNote] = useState<string | null>(null);
  const { left, right, showLeft, showRight } = useStore((s) => s.notebookPanels);
  // Showing or hiding a panel slides it (its width animates for a moment); resizing does not, so it follows the mouse.
  // wide: a source or the web research's sources are open in the sources panel, which grows to read them
  const [wide, setWide] = useState(false);
  const [seen, setSeen] = useState([showLeft, showRight, wide]);
  const [sliding, setSliding] = useState(false);
  if (seen[0] !== showLeft || seen[1] !== showRight || seen[2] !== wide) {
    setSeen([showLeft, showRight, wide]);
    setSliding(true);
  }
  useEffect(() => {
    if (!sliding) return;
    const t = setTimeout(() => setSliding(false), 260);
    return () => clearTimeout(t);
  }, [sliding, showLeft, showRight, wide]);
  // narrow: a panel opens over the chat, one at a time; showLeft/showRight stay the wide layout's choice
  const narrow = useStore((s) => s.narrow);
  const drawer = useStore((s) => s.drawer);
  const openLeft = narrow ? drawer === 'sources' : showLeft;
  const openRight = narrow ? drawer === 'studio' : showRight;
  const navigate = useNavigate();
  if (error) return <p className="m-auto text-sm text-muted-foreground">{error.message}</p>;
  if (!data) return <Spinner className="m-auto size-5 text-muted-foreground" />;
  const { notebook, sources } = data;
  const openNote = sources.some((s) => s.id === note) ? note : null; // a deleted note closes
  const sourcesBody = <SourcesPanel v={data} conversationId={conversationId} openNote={openNote} onOpenNote={setNote} onHide={narrow ? closeDrawer : undefined} onWide={setWide} />;
  // at least WIDE, but never more than about half the window
  const leftWidth = wide ? `max(${left}px, min(${WIDE}px, 48vw))` : left;
  const studioBody = openNote ? <NoteEditor notebookId={notebook.id} noteId={openNote} sources={sources} onClose={() => setNote(null)} /> : <Studio notebookId={notebook.id} sources={sources} onOpenNote={setNote} />;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-1.5 border-b bg-sidebar/50 px-3 py-1.5">
        <Link to="/" className="flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-accent" aria-label="Trev LLM" title="Trev LLM: back to chat">
          <img src="/logo/logo.png" alt="logo" width="22" height="22" />
        </Link>
        {/* one step out: from a chat to the notebook, from the notebook to all notebooks */}
        <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" asChild>
          <Link to={conversationId ? `/notebooks/${notebook.id}` : '/notebooks'} aria-label={conversationId ? 'Back to the notebook' : 'All notebooks'} title={conversationId ? 'Back to the notebook' : 'All notebooks'}>
            <ArrowLeft />
          </Link>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          onClick={() => toggleNotebookPanel('left')}
          aria-label={openLeft ? 'Hide sources' : 'Show sources'}
          title={openLeft ? 'Hide sources' : 'Show sources'}
          aria-pressed={openLeft}
        >
          {openLeft ? <PanelLeftClose /> : <PanelLeftOpen />}
        </Button>
        <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-border" />
        <EmojiButton emoji={notebook.icon} onPick={(e) => void setNotebookIcon(notebook.id, e)} label="Change the icon" className="flex size-7 shrink-0 items-center justify-center rounded-md text-lg hover:bg-sidebar-accent">
          <BookOpen className="size-4 text-muted-foreground" />
        </EmojiButton>
        <h1 className="min-w-0 truncate text-sm font-medium">{notebook.name}</h1>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" aria-label="Notebook options">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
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
                const n = chats.filter((c) => c.notebook_id === notebook.id && c.agent_dir == null).length;
                const ok = await ask({
                  title: 'Delete notebook?',
                  description: `"${notebook.name}"${n ? ` and its ${n} chat${n > 1 ? 's' : ''}` : ''} will be deleted permanently. Files a Trev or another notebook also uses are kept.`,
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
        {/* the provider and the model are picked in the chat box (components/chat/ChatStrip.tsx, ModelPicker.tsx) */}
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          onClick={() => toggleNotebookPanel('right')}
          aria-label={openRight ? 'Hide Studio' : 'Show Studio'}
          title={openRight ? 'Hide Studio' : 'Show Studio'}
          aria-pressed={openRight}
        >
          {openRight ? <PanelRightClose /> : <PanelRightOpen />}
        </Button>
      </header>
      {/* Panels joined like the chat layout: a resize handle is the line between two. A side panel keeps its own width
          inside a wrapper that opens and closes (so its content is not laid out again on every frame); closed, it is
          inert: out of the tab order and away from screen readers. */}
      {narrow ? (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <Outlet />
          </div>
          <Drawer side="left" open={openLeft} onClose={closeDrawer} width={wide ? Math.max(left, WIDE) : left} label="Sources">
            <aside className="h-full overflow-y-auto bg-sidebar/50" aria-label="Sources">
              {sourcesBody}
            </aside>
          </Drawer>
          <Drawer side="right" open={openRight} onClose={closeDrawer} width={right} label="Studio" header>
            <aside className="h-full overflow-y-auto bg-sidebar/50 p-4" aria-label="Studio">
              {studioBody}
            </aside>
          </Drawer>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div style={{ width: showLeft ? leftWidth : 0 }} className={cn('shrink-0 overflow-hidden', sliding && 'transition-[width] duration-200 ease-out motion-reduce:transition-none')} inert={!showLeft}>
            <aside
              style={{ width: leftWidth }}
              className={cn('h-full overflow-y-auto bg-sidebar/50', sliding && 'transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-none', !showLeft && '-translate-x-6 opacity-0')}
              aria-label="Sources"
            >
              {sourcesBody}
            </aside>
          </div>
          {showLeft && !wide && (
            <div className="flex">
              <ResizeHandle label="Sources width" edge="right" value={left} onChange={(w) => setNotebookPanels({ left: w })} min={240} max={560} reset={320} />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <Outlet />
          </div>
          {showRight && (
            <div className="flex">
              <ResizeHandle label="Studio width" edge="left" value={right} onChange={(w) => setNotebookPanels({ right: w })} min={260} max={640} reset={360} />
            </div>
          )}
          <div style={{ width: showRight ? right : 0 }} className={cn('shrink-0 overflow-hidden', sliding && 'transition-[width] duration-200 ease-out motion-reduce:transition-none')} inert={!showRight}>
            <aside
              style={{ width: right }}
              className={cn('h-full overflow-y-auto bg-sidebar/50 p-4', sliding && 'transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-none', !showRight && 'translate-x-6 opacity-0')}
              aria-label="Studio"
            >
              {studioBody}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
