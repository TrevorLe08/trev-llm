import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { showError } from '@/state/store.ts';
import { cn } from '@/lib/utils';

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes('Files');

// Folders left out when a whole folder is added: dependencies, build output, version control, editor settings.
const JUNK = new Set(['node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', '.next', '.nuxt', '.venv', 'venv', '__pycache__', '.idea', '.vscode', '.cache', 'coverage', 'target']);
export const inJunkFolder = (path: string) => path.split('/').slice(0, -1).some((d) => JUNK.has(d));

// Where a file sits in a dropped or picked folder ("my-app/src/a.ts"); '' for a file picked on its own.
const dropped = new WeakMap<File, string>();
export const relPath = (f: File) => dropped.get(f) ?? f.webkitRelativePath;

async function walk(entry: FileSystemEntry, out: File[]) {
  if (entry.isFile) {
    const f = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail));
    dropped.set(f, entry.fullPath.replace(/^\//, ''));
    out.push(f);
  } else if (entry.isDirectory && !JUNK.has(entry.name)) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries returns the folder in batches until an empty one
    for (let batch: FileSystemEntry[]; (batch = await new Promise((ok, fail) => reader.readEntries(ok, fail))).length; ) for (const e of batch) await walk(e, out);
  }
}

// Files dragged onto an element: `dragging` while they hover it (for the blue ring), `onFiles` when dropped.
// With `folders`, a dropped folder gives all the files in it (see relPath); without, folders are refused.
// Spread `dropProps` on the drop target.
export function useFileDrop(onFiles: (files: File[]) => void, folders = false) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0); // dragenter/leave also fire for children; count to know when we really left

  // A file dropped outside the target would make the browser open it and leave the app.
  useEffect(() => {
    const block = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  // each event stops here: a drop target inside another (a dialog over the page, which React passes events up from even
  // through its portal) is the only one lit and the only one that gets the files
  const dropProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.stopPropagation();
      depth.current++;
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.stopPropagation();
      if (--depth.current <= 0) {
        depth.current = 0;
        setDragging(false);
      }
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      depth.current = 0;
      setDragging(false);
      // entries must be taken now: the DataTransfer is emptied once this handler returns
      const entries = [...e.dataTransfer.items].map((i) => (i.kind === 'file' ? (i.webkitGetAsEntry?.() ?? null) : null));
      const files = [...e.dataTransfer.files];
      if (!entries.some((en) => en?.isDirectory)) return onFiles(files);
      if (!folders) {
        showError('Folders cannot be dropped here');
        return onFiles(files.filter((_, i) => !entries[i]?.isDirectory));
      }
      void (async () => {
        const out: File[] = [];
        for (const en of entries) if (en) await walk(en, out);
        onFiles(out);
      })().catch((err: Error) => showError(`Could not read the folder: ${err.message}`));
    },
  };
  return { dragging, dropProps };
}

// Ring for the drop target itself (it must be `relative`), and the label laid over it.
export const DROP_RING = 'border-dashed border-primary ring-[3px] ring-primary/30';

export const DropOverlay = ({ label, className }: { label: string; className?: string }) => (
  <div className={cn('pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 bg-primary/10 text-sm font-medium text-primary backdrop-blur-[1px]', className)}>
    <Upload className="size-5" /> {label}
  </div>
);
