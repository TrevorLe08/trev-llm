import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { FolderPlus, Plus, X } from 'lucide-react';
import { showError } from '@/state/store.ts';
import { addProjectFiles, createProject } from '@/state/projects.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ACCEPT, FileIcon, rejectReason } from '@/components/chat/FileChip.tsx';
import { DROP_RING, DropOverlay, inJunkFolder, relPath, useFileDrop } from '@/components/chat/FileDrop.tsx';
import { cn } from '@/lib/utils';

const MAX_FILES = 1000; // same as the server

// Shown where files are added, so it is clear what the AI can read.
export const PROJECT_FILE_HINT =
  'Files or whole folders: PDF, Word, Excel, PowerPoint, text, code and images (up to 1000 files). Text inside scans and pictures is not read. node_modules, .git and build folders are skipped.';

// Keeps the files a project can take (none from dependency or build folders); one message sums up the others.
export function projectFilesOnly(list: File[]) {
  const wanted = list.filter((f) => !inJunkFolder(relPath(f)));
  const why = wanted.map((f) => rejectReason(f)).filter((r): r is string => !!r);
  if (why.length) showError(why.length === 1 ? why[0] : `${why.length} files skipped: ${why.slice(0, 3).join('; ')}${why.length > 3 ? '…' : ''}`);
  const ok = wanted.filter((f) => !rejectReason(f));
  if (ok.length <= MAX_FILES) return ok;
  showError(`Too many files (${ok.length}): a Trev holds up to ${MAX_FILES}`);
  return [];
}

// A hidden <input> that picks a whole folder (the browser asks to confirm the upload).
export const FolderInput = ({ inputRef, onFiles }: { inputRef: React.RefObject<HTMLInputElement | null>; onFiles: (files: File[]) => void }) => (
  <input
    ref={(el) => {
      inputRef.current = el;
      el?.setAttribute('webkitdirectory', ''); // not in React's input props
    }}
    type="file"
    hidden
    onChange={(e) => {
      const list = [...(e.target.files ?? [])];
      e.target.value = '';
      onFiles(list);
    }}
  />
);

export default function NewProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [done, setDone] = useState(0);
  const take = (list: File[]) => setFiles((prev) => [...prev, ...projectFilesOnly(list)]);

  const { dragging, dropProps } = useFileDrop(take, true);

  const close = () => {
    onOpenChange(false);
    setName('');
    setDescription('');
    setFiles([]);
  };

  const create = async () => {
    setBusy(true);
    setDone(0);
    const id = await createProject(name.trim(), description.trim());
    if (id && files.length) await addProjectFiles(id, files, setDone);
    setBusy(false);
    if (!id) return;
    close();
    navigate(`/trevs/${id}`);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && !busy) void create();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl">Create a Trev</DialogTitle>
            <DialogDescription className="sr-only">Name the Trev, say what it is for and add files the AI should know about.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="new-project-name">What are you working on?</Label>
            <Input id="new-project-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Name your Trev" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="new-project-goal">What are you trying to achieve?</Label>
            <Textarea
              id="new-project-goal"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
              className="min-h-24"
              placeholder="Describe your Trev, goals, subject, etc…"
            />
          </div>
          <div className={cn('relative -m-2 grid gap-2 rounded-lg border border-transparent p-2 transition-[box-shadow,border-color]', dragging && DROP_RING)} {...dropProps}>
            {dragging && <DropOverlay label="Drop files to add as sources" className="rounded-lg" />}
            <Label>
              Sources <span className="font-normal text-muted-foreground">optional</span>
            </Label>
            {files.length > 0 && (
              <ul className="grid max-h-48 gap-1 overflow-y-auto">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
                    <FileIcon name={f.name} className="size-4" />
                    <span className="min-w-0 flex-1 truncate" title={relPath(f) || f.name}>
                      {relPath(f) || f.name}
                    </span>
                    <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => input.current?.click()}>
                <Plus /> Add files
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => folderInput.current?.click()}>
                <FolderPlus /> Add folder
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{PROJECT_FILE_HINT}</p>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              accept={ACCEPT}
              onChange={(e) => {
                const list = [...(e.target.files ?? [])];
                e.target.value = '';
                take(list);
              }}
            />
            <FolderInput inputRef={folderInput} onFiles={take} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || busy}>
              {busy && <Spinner kind="busy" />} {busy && files.length ? `Uploading ${done}/${files.length}…` : 'Create Trev'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
