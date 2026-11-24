import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { AlertTriangle, Files, FolderOpen, FolderPlus, FolderUp, MessagesSquare, MoreHorizontal, NotebookPen, Pencil, Plus, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { conversationsQuery, projectQuery } from '@/api/queries.ts';
import { addProjectFiles, createProjectFolder, deleteProject, updateProject } from '@/state/projects.ts';
import { chatPath } from '@/lib/paths.ts';
import type { ConvSummary, ProjectView } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { EmojiButton } from '@/components/layout/EmojiPicker.tsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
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
import FileViewer from '@/components/projects/FileViewer.tsx';

// Above this the files no longer fit whole in a typical local model (8–64k tokens): the AI reads what it needs.
const WARN_TOKENS = 30_000;

export default function ProjectPage() {
  const { projectId = '' } = useParams();
  const { data, error } = useQuery(projectQuery(projectId));
  const { data: chats = [] } = useQuery(conversationsQuery(''));
  if (error) return <p className="m-auto text-sm text-muted-foreground">{error.message}</p>;
  if (!data) return <Spinner className="m-auto size-5 text-muted-foreground" />;
  return (
    <>
      <div className="flex-1 overflow-y-auto p-6 sm:p-10">
        <Project key={data.project.id} v={data} chats={chats.filter((c) => c.project_id === data.project.id && c.agent_dir == null)} />
      </div>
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

function Project({ v, chats }: { v: ProjectView; chats: ConvSummary[] }) {
  const { project, tokens } = v;
  const files = v.files.filter((f) => !f.ai);
  const created = v.files.filter((f) => f.ai);
  const [opened, setOpened] = useState<string | null>(null); // id of the file shown in the viewer
  const openedFile = v.files.find((f) => f.id === opened);
  const navigate = useNavigate();
  const [editing, setEditing] = useState<'details' | 'instructions' | null>(null);
  const [progress, setProgress] = useState(''); // "12/80" while uploading
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const add = async (list: File[]) => {
    const ok = projectFilesOnly(list);
    if (!ok.length) return;
    setProgress(`0/${ok.length}`);
    await addProjectFiles(project.id, ok, (done) => setProgress(`${done}/${ok.length}`));
    setProgress('');
  };
  const { dragging, dropProps } = useFileDrop((list) => void add(list), true);

  return (
    <div className="mx-auto grid max-w-6xl gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-6">
        <div className="flex items-start gap-2">
          <EmojiButton emoji={project.icon} onPick={(e) => void updateProject(project.id, { icon: e })} label="Change the icon" className="flex size-12 shrink-0 items-center justify-center rounded-xl text-3xl hover:bg-accent">
            <FolderOpen className="size-7 text-muted-foreground" />
          </EmojiButton>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">{project.name}</h1>
            {project.description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{project.description}</p>}
          </div>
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

        {/* the composer brings its own side padding for the chat page; here it lines up with the header */}
        <div className="-mx-4">
          <Composer projectId={project.id} placeholder={`New chat in ${project.name}`} />
        </div>

        <section className="space-y-2">
          <h2 className="text-sm font-medium">
            Chats {chats.length > 0 && <span className="font-normal text-muted-foreground tabular-nums">{chats.length}</span>}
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
      </div>

      {/* drop files anywhere on this column to add them to the project's sources */}
      <aside className={cn('relative rounded-xl border bg-card p-5 transition-[box-shadow,border-color] xl:self-start', dragging && DROP_RING)} {...dropProps}>
        {dragging && <DropOverlay label="Drop files or folders to add to sources" className="rounded-xl" />}
        <Panel
          icon={<ShieldCheck />}
          title="Local only"
          action={<Switch checked={!!project.local_only} onCheckedChange={(v) => void updateProject(project.id, { localOnly: v })} aria-label="Local only" />}
        >
          <p className="text-xs text-muted-foreground">
            {project.local_only
              ? 'Chats here only use models on this computer: the instructions, files and messages never leave it.'
              : 'Off: chats here may use cloud providers, which then receive the instructions and files.'}
          </p>
        </Panel>
        <Panel
          icon={<NotebookPen />}
          title="Instructions"
          action={
            <Button variant="ghost" size="sm" onClick={() => setEditing('instructions')}>
              {project.instructions ? 'Edit' : 'Add'}
            </Button>
          }
        >
          {project.instructions && <p className="line-clamp-4 text-sm whitespace-pre-wrap text-muted-foreground">{project.instructions}</p>}
        </Panel>
        <Panel
          icon={<Files />}
          title="Sources"
          action={
            progress ? (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <Spinner kind="busy" className="size-3.5" /> {progress}
              </span>
            ) : (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm">
                    Add
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => input.current?.click()}>
                    <Plus /> Files
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => folderInput.current?.click()}>
                    <FolderUp /> Folder
                  </DropdownMenuItem>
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
            )
          }
        >
          {files.length === 0 && <p className="text-xs text-muted-foreground">{PROJECT_FILE_HINT}</p>}
          {(files.length > 0 || v.folders.length > 0) && (
            <div className="-mx-2 max-h-[50vh] overflow-y-auto">
              <FileTree projectId={project.id} files={files} folders={v.folders} onOpen={(f) => setOpened(f.id)} />
            </div>
          )}
          {files.length > 0 && (
            <p className={tokens > WARN_TOKENS ? 'mt-2 flex gap-1.5 text-xs text-amber-600 dark:text-amber-400' : 'mt-2 text-xs text-muted-foreground'}>
              {tokens > WARN_TOKENS && <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />}
              <span>
                {files.length} file{files.length > 1 ? 's' : ''} · ~{fmtTokens(tokens)} tokens of text.{' '}
                {tokens > WARN_TOKENS
                  ? 'Too much to send whole to most local models: the AI searches and opens the files it needs, which takes a model with tool calling.'
                  : 'Sent whole with each message when the model has room for it.'}
              </span>
            </p>
          )}
        </Panel>
        <Panel icon={<Sparkles />} title="Created by AI" action={created.length > 0 && <span className="text-xs text-muted-foreground tabular-nums">{created.length}</span>}>
          {created.length ? (
            <div className="-mx-2 max-h-[40vh] overflow-y-auto">
              <FileTree projectId={project.id} files={created} onOpen={(f) => setOpened(f.id)} />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Files the AI writes in this Trev's chats (code, reports, data) show up here. It never changes your files.</p>
          )}
        </Panel>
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
      </aside>

      {openedFile && <FileViewer projectId={project.id} file={openedFile} onClose={() => setOpened(null)} />}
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
