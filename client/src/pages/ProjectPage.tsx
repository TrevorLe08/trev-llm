import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { AlertTriangle, Bot, Cloud, FileText, Files, FolderOpen, FolderPlus, FolderUp, LayoutDashboard, MessagesSquare, MoreHorizontal, NotebookPen, Pencil, Plus, Presentation, ShieldCheck, Sheet, Sparkles, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { conversationsQuery, projectQuery, refreshConversations, setConversation } from '@/api/queries.ts';
import { addProjectFiles, createProjectFolder, deleteProject, newProjectFile, updateProject } from '@/state/projects.ts';
import { send } from '@/state/chat.ts';
import { guard, setArtifactFocus, setArtifactFull, sidebarVisible, useStore } from '@/state/store.ts';
import { chatPath } from '@/lib/paths.ts';
import type { ConvSummary, ConvView, ProjectView } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { EmojiButton } from '@/components/layout/EmojiPicker.tsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ask } from '@/components/layout/AskDialog.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { ChatList } from '@/components/chat/ChatList.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { ACCEPT } from '@/components/chat/FileChip.tsx';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import { cn } from '@/lib/utils';
import { FolderInput, PROJECT_FILE_HINT, projectFilesOnly } from '@/components/projects/NewProjectDialog.tsx';
import FileTree from '@/components/projects/FileTree.tsx';
import FileViewer, { FileBody } from '@/components/projects/FileViewer.tsx';

// Files to start from (server chat/templates.ts): they open in their editors, and the AI can go on with them
const NEW_FILES = [
  ['doc', 'New document', FileText],
  ['slides', 'New slides (Markdown)', Presentation],
  ['richSlides', 'New rich slides (HTML)', Sparkles],
  ['sheet', 'New spreadsheet', Sheet],
  ['dashboard', 'New dashboard', LayoutDashboard],
] as const;

// Above this the files no longer fit whole in a typical local model (8–64k tokens): the AI reads what it needs.
const WARN_TOKENS = 30_000;

export default function ProjectPage() {
  const { projectId = '' } = useParams();
  const { data, error } = useQuery(projectQuery(projectId));
  const { data: chats = [] } = useQuery(conversationsQuery(''));
  const [opened, setOpened] = useState<string | null>(null);
  const slideRef = useRef(0);
  const navigate = useNavigate();
  const sidebarGone = useStore((s) => !sidebarVisible(s) && !s.narrow);
  useEffect(() => {
    setOpened(null);
    slideRef.current = 0;
  }, [projectId]);
  useEffect(() => {
    slideRef.current = 0;
  }, [opened]);
  const projectChats = data ? chats.filter((c) => c.project_id === data.project.id && c.agent_dir == null) : [];
  const openedFile = data?.files.find((f) => f.path === opened);
  const fullArtifact = !!openedFile?.ai;
  useEffect(() => void setArtifactFocus(fullArtifact), [fullArtifact]);
  useEffect(() => () => void setArtifactFocus(false), []);

  const ensureChatId = async () => {
    if (!data) return null;
    if (projectChats[0]) return projectChats[0].id;
    const created = await guard(() => api<ConvView>('/conversations', 'POST', { projectId: data.project.id }));
    if (!created) return null;
    setConversation(created);
    void refreshConversations();
    return created.conversation.id;
  };
  const openInChat = async (path: string, message?: string) => {
    if (!data) return;
    const convId = await ensureChatId();
    if (!convId) return;
    const slide = slideRef.current;
    setOpened(null);
    setArtifactFocus(false);
    setArtifactFull(false);
    navigate(`${chatPath(convId, data.project.id)}?file=${encodeURIComponent(path)}${slide > 0 ? `&slide=${slide}` : ''}`);
    if (message) void send(convId, message, []);
  };

  if (error) return <p className="m-auto text-sm text-muted-foreground">{error.message}</p>;
  if (!data) return <Spinner className="m-auto size-5 text-muted-foreground" />;
  if (openedFile?.ai) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <FileBody
          key={openedFile.path}
          projectId={data.project.id}
          file={openedFile}
          onGone={() => setOpened(null)}
          onRevise={(message) => openInChat(openedFile.path, message)}
          onSlideChange={(i) => {
            slideRef.current = i;
          }}
          chrome={{
            onBack: () => setOpened(null),
            backLabel: 'Back to Trev',
            onClose: () => setOpened(null),
            full: true,
            onToggleFull: () => void openInChat(openedFile.path),
            toggleLabel: projectChats[0] ? 'Open latest chat' : 'Start a new chat with this artifact',
            insetLeft: sidebarGone,
          }}
        />
      </div>
    );
  }
  return (
    <>
      <div className="flex-1 overflow-y-auto p-6 sm:p-10">
        <Project key={data.project.id} v={data} chats={projectChats} onOpen={setOpened} />
      </div>
      {/* at the bottom, where a chat keeps it */}
      <Composer projectId={data.project.id} placeholder={`New chat in ${data.project.name}`} />
      {openedFile && !openedFile.ai && <FileViewer projectId={data.project.id} file={openedFile} onClose={() => setOpened(null)} />}
    </>
  );
}

// One row of the right-hand panel: title, an action, and what is set below it.
export const Panel = ({ icon, title, action, children }: { icon: ReactNode; title: string; action: ReactNode; children?: ReactNode }) => (
  <section className="border-b py-4 first:pt-0 last:border-b-0 last:pb-0">
    <div className="flex min-h-7 items-center gap-2.5">
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      <h2 className="flex-1 text-sm font-medium">{title}</h2>
      {action}
    </div>
    {children && <div className="mt-2 pl-6.5">{children}</div>}
  </section>
);

function Project({ v, chats, onOpen }: { v: ProjectView; chats: ConvSummary[]; onOpen: (path: string | null) => void }) {
  const { project, tokens } = v;
  const navigate = useNavigate();
  const [editing, setEditing] = useState<'details' | 'instructions' | null>(null);
  const [progress, setProgress] = useState(''); // "12/80" while uploading
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLElement>(null);

  const add = async (list: File[]) => {
    const ok = projectFilesOnly(list);
    if (!ok.length) return;
    setProgress(`0/${ok.length}`);
    await addProjectFiles(project.id, ok, (done) => setProgress(`${done}/${ok.length}`));
    setProgress('');
  };
  const { dragging, dropProps } = useFileDrop((list) => void add(list), true);

  const heavy = tokens > WARN_TOKENS;
  const sources = v.files.filter((f) => !f.ai).length;
  const pill = 'inline-flex h-7 items-center gap-1.5 rounded-full border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-3.5';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-start gap-2">
        <EmojiButton emoji={project.icon} onPick={(e) => void updateProject(project.id, { icon: e })} label="Change the icon" className="flex size-12 shrink-0 items-center justify-center rounded-xl text-3xl hover:bg-accent">
          <FolderOpen className="size-7 text-muted-foreground" />
        </EmojiButton>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">{project.name}</h1>
          {project.description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{project.description}</p>}
          {/* what every chat here gets, one pill each: where it may run, its files, its instructions */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <label
              className={cn(pill, 'cursor-pointer', project.local_only && 'border-emerald-500/40 text-emerald-700 dark:text-emerald-400')}
              title={project.local_only ? 'Chats here only use models on this computer: the instructions, files and messages never leave it.' : 'Chats here may use cloud providers, which then receive the instructions and files. Turn on to keep them on this computer.'}
            >
              {project.local_only ? <ShieldCheck /> : <Cloud />}
              {project.local_only ? 'Local only' : 'Cloud allowed'}
              <Switch checked={!!project.local_only} onCheckedChange={(v) => void updateProject(project.id, { localOnly: v })} aria-label="Local only" className="ml-0.5 scale-75" />
            </label>
            <button
              type="button"
              className={cn(pill, heavy && 'border-amber-500/40 text-amber-700 dark:text-amber-400')}
              onClick={() => filesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              title={
                heavy
                  ? 'Too much to send whole to most local models: the AI searches and opens the files it needs, which takes a model with tool calling.'
                  : 'Sent whole with each message when the model has room for it.'
              }
            >
              {heavy ? <AlertTriangle /> : <Files />}
              {/* `tokens` is the sources' text, what each chat is sent; the AI's files are not */}
              {sources ? `${sources} source${sources > 1 ? 's' : ''} · ~${fmtTokens(tokens)} tokens` : 'No sources'}
            </button>
            <button type="button" className={pill} onClick={() => setEditing('instructions')} title={project.instructions ? project.instructions.slice(0, 300) : 'How the AI should work in every chat of this Trev'}>
              <NotebookPen /> {project.instructions ? 'Instructions' : 'Add instructions'}
            </button>
          </div>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link to={`/agent?trev=${encodeURIComponent(project.id)}`} title="Start an agent run that reads this Trev: it can also run code, test it and work in your folders">
            <Bot /> Run as agent
          </Link>
        </Button>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Trev options">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenuItem onSelect={() => setEditing('details')}>
              <Pencil /> Edit details
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={async () => {
                const n = chats.length;
                const ok = await ask({
                  title: 'Delete Trev?',
                  description: `"${project.name}"${n ? ` and its ${n} chat${n > 1 ? 's' : ''}` : ''} will be deleted permanently.`,
                  confirm: 'Delete',
                  destructive: true,
                });
                if (ok === null) return;
                navigate('/'); // leave first: the page would otherwise refetch the deleted project
                void deleteProject(project.id);
              }}
            >
              <Trash2 /> Delete Trev
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-2">
          <h2 className="flex h-8 items-center text-sm font-medium">
            Chats {chats.length > 0 && <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">{chats.length}</span>}
          </h2>
          {chats.length ? (
            <div className="overflow-hidden rounded-xl border bg-card">
              <ChatList chats={chats} href={(c) => chatPath(c.id, project.id)} />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
              <MessagesSquare className="size-6" />
              The AI uses the same instructions and files every time you chat in this Trev.
            </div>
          )}
        </section>

        {/* your sources and the files the AI made, in one tree (the AI's in bold); drop files anywhere on it to add them */}
        <section ref={filesRef} className="min-w-0 scroll-mt-6 space-y-2" aria-label="Files" {...dropProps}>
          <div className="flex h-8 items-center gap-2">
            <h2 className="flex-1 text-sm font-medium">
              Files {v.files.length > 0 && <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">{v.files.length}</span>}
            </h2>
            {progress ? (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <Spinner kind="busy" className="size-3.5" /> {progress}
              </span>
            ) : (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <Plus /> Add
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => input.current?.click()}>
                    <Plus /> Files
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => folderInput.current?.click()}>
                    <FolderUp /> Folder
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {NEW_FILES.map(([kind, label, Icon]) => (
                    <DropdownMenuItem key={kind} onSelect={async () => onOpen((await newProjectFile(project.id, kind)) ?? null)}>
                      <Icon /> {label}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={async () => {
                      const name = await ask({ title: 'New folder', description: 'A path makes it inside another folder, e.g. docs/notes.', input: '', confirm: 'Create' });
                      if (name?.trim()) void createProjectFolder(project.id, name.trim());
                    }}
                  >
                    <FolderPlus /> New folder
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <div className={cn('relative rounded-xl border bg-card p-3 transition-[box-shadow,border-color]', dragging && DROP_RING)}>
            {dragging && <DropOverlay label="Drop files or folders to add them" className="rounded-xl" />}
            {v.files.length || v.folders.length ? (
              <>
                <div className="-mx-1 max-h-[60vh] overflow-y-auto">
                  <FileTree projectId={project.id} files={v.files} folders={v.folders} onOpen={(f) => onOpen(f.path)} />
                </div>
                <p className="mt-2 px-1 text-xs text-muted-foreground">
                  {v.files.some((f) => f.ai) && 'Bold: artifacts in this Trev; your uploaded sources are never changed. '}
                  {heavy && <span className="text-amber-600 dark:text-amber-400">The AI searches and opens what it needs: use a model with tool calling.</span>}
                </p>
              </>
            ) : (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-muted-foreground">
                <Files className="size-6" />
                <span>{PROJECT_FILE_HINT}</span>
                <span>Drop files or folders here. Files the AI writes here show up too.</span>
              </div>
            )}
          </div>
        </section>
      </div>

      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ACCEPT}
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = '';
          void add(list);
        }}
      />
      <FolderInput inputRef={folderInput} onFiles={(list) => void add(list)} />
      {editing === 'instructions' && <InstructionsDialog v={v} onClose={() => setEditing(null)} />}
      {editing === 'details' && <DetailsDialog v={v} onClose={() => setEditing(null)} />}
    </div>
  );
}

function InstructionsDialog({ v, onClose }: { v: ProjectView; onClose: () => void }) {
  const [text, setText] = useState(v.project.instructions);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Instructions</DialogTitle>
          <DialogDescription>How the AI should work in every chat of {v.project.name}: role, tone, what to focus on or avoid.</DialogDescription>
        </DialogHeader>
        <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={20_000} className="max-h-[60vh] min-h-56" aria-label="Trev instructions" />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={text === v.project.instructions} onClick={async () => (await updateProject(v.project.id, { instructions: text })) && onClose()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DetailsDialog({ v, onClose }: { v: ProjectView; onClose: () => void }) {
  const [name, setName] = useState(v.project.name);
  const [description, setDescription] = useState(v.project.description);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (name.trim() && (await updateProject(v.project.id, { name: name.trim(), description: description.trim() }))) onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>Edit details</DialogTitle>
            <DialogDescription className="sr-only">Change the Trev name and what it is for.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="project-name">Name</Label>
            <Input id="project-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="project-goal">What are you trying to achieve?</Label>
            <Textarea id="project-goal" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} className="min-h-24" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
