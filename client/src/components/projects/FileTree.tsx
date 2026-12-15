import { useState } from 'react';
import { AlertTriangle, ChevronRight, Pencil, X } from 'lucide-react';
import { folderIconUrl } from '@/lib/file-icons.ts';
import { removeProjectFile, removeProjectFolder, renameProjectFile, renameProjectFolder } from '@/state/projects.ts';
import type { ProjectView } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { cn } from '@/lib/utils';

type ProjectFile = ProjectView['files'][number];
interface Dir {
  path: string;
  dirs: Map<string, Dir>;
  files: ProjectFile[];
  count: number; // files in it and below
}

// Paths ("src/app/a.ts") as nested folders, plus the folders the user made (they may be empty).
function tree(files: ProjectFile[], folders: string[]): Dir {
  const root: Dir = { path: '', dirs: new Map(), files: [], count: files.length };
  // the folder at `parts`, made on the way; `file` counts one more file in each
  const dirAt = (parts: string[], file: boolean) => {
    let d = root;
    for (const name of parts) {
      if (!d.dirs.has(name)) d.dirs.set(name, { path: d.path ? `${d.path}/${name}` : name, dirs: new Map(), files: [], count: 0 });
      d = d.dirs.get(name)!;
      if (file) d.count++;
    }
    return d;
  };
  for (const p of folders) dirAt(p.split('/'), false);
  for (const f of files) dirAt(f.path.split('/').slice(0, -1), true).files.push(f);
  return root;
}

const base = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const pad = (depth: number) => ({ paddingLeft: `${0.5 + depth * 0.875}rem` });
// Fixed height, taller than the buttons, so hovering a row never changes its size.
const ROW = 'group flex h-8 items-center gap-2 rounded-md pr-1 text-sm hover:bg-accent/60';

// The count and the row's buttons share one slot: hovering swaps them without moving anything.
function Trailing({ name, readOnly, onRename, onRemove, children }: { name: string; readOnly?: boolean; onRename: () => void; onRemove: () => void; children: React.ReactNode }) {
  if (readOnly) return <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{children}</span>;
  return (
    <span className="grid shrink-0 items-center justify-items-end *:[grid-area:1/1]">
      <span className="text-xs text-muted-foreground tabular-nums group-focus-within:invisible group-hover:invisible">{children}</span>
      <span className="invisible flex group-focus-within:visible group-hover:visible">
        <Button variant="ghost" size="icon-xs" aria-label={`Rename ${name}`} title="Rename or move" onClick={onRename}>
          <Pencil />
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}>
          <X />
        </Button>
      </span>
    </span>
  );
}

// Asks for a new path; null when cancelled or unchanged.
async function newPath(kind: 'file' | 'folder', path: string) {
  const to = await ask({
    title: `Rename ${kind}`,
    description: `A path with folders moves it, e.g. docs/${base(path)}.`,
    input: path,
    confirm: 'Rename',
  });
  return to?.trim() && to.trim() !== path ? to.trim() : null;
}

type Props = { projectId: string; onOpen: (f: ProjectFile) => void; readOnly?: boolean };

// The project's files, folders folded until opened; a file opens on click. Removing a folder removes everything in it.
// Files the AI created are in bold.
export default function FileTree({ files, folders = [], ...props }: Props & { files: ProjectFile[]; folders?: string[] }) {
  return (
    <ul>
      <Contents {...props} dir={tree(files, folders)} depth={0} />
    </ul>
  );
}

function Contents({ projectId, onOpen, readOnly, dir, depth }: Props & { dir: Dir; depth: number }) {
  return (
    <>
      {[...dir.dirs.entries()].map(([name, d]) => (
        <FolderRow key={d.path} projectId={projectId} onOpen={onOpen} readOnly={readOnly} name={name} dir={d} depth={depth} />
      ))}
      {dir.files.map((f) => (
        <li key={f.id} className={ROW} style={pad(depth)}>
          <FileIcon name={f.path} className="size-4" />
          {f.mime.startsWith('image/') ? (
            <span className={cn('min-w-0 flex-1 truncate', f.ai && 'font-semibold')} title={f.path}>
              {base(f.path)}
            </span>
          ) : (
            <button
              type="button"
              className={cn('h-full min-w-0 flex-1 truncate text-left hover:underline', f.ai && 'font-semibold')}
              title={`${f.path} · ~${fmtTokens(f.tokens)} tokens${f.ai ? ' · created by the AI' : ''}`}
              onClick={() => onOpen(f)}
            >
              {base(f.path)}
            </button>
          )}
          <Trailing
            name={f.path}
            readOnly={readOnly}
            onRename={async () => {
              const to = await newPath('file', f.path);
              if (to) void renameProjectFile(projectId, f.id, to);
            }}
            onRemove={() => void removeProjectFile(projectId, f.id)}
          >
            {f.ocr?.status === 'queued' || f.ocr?.status === 'running' ? (
              <span className="inline-flex items-center gap-1" title="Reading scanned PDF">
                <Spinner kind="make" className="size-3" /> {f.ocr.done}/{f.ocr.total}
              </span>
            ) : f.ocr?.vision?.status === 'running' ? (
              <span className="inline-flex items-center gap-1" title="Re-reading poor pages with vision">
                <Spinner kind="make" className="size-3" /> {f.ocr.vision.done}/{f.ocr.vision.total}
              </span>
            ) : f.ocr?.status === 'error' || f.ocr?.vision?.status === 'error' ? (
              <span className="text-destructive" title={f.ocr.error ?? f.ocr.vision?.error ?? 'OCR error'}>
                OCR failed
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                {f.ocr?.status === 'done' && f.ocr.low > 0 && (
                  <span title={`${f.ocr.low} ${f.ocr.low === 1 ? 'page was' : 'pages were'} read poorly (open to re-read with vision)`}>
                    <AlertTriangle className="size-3 text-amber-500" />
                  </span>
                )}
                {f.mime.startsWith('image/') ? 'image' : fmtTokens(f.tokens)}
              </span>
            )}
          </Trailing>
        </li>
      ))}
    </>
  );
}

function FolderRow({ projectId, onOpen, readOnly, name, dir, depth }: Props & { name: string; dir: Dir; depth: number }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className={ROW} style={pad(depth)}>
        <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronRight className={cn('-ml-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
          <img src={folderIconUrl(open)} alt="" draggable={false} className="size-4 shrink-0" />
          <span className="truncate">{name}</span>
        </button>
        <Trailing
          name={`folder ${dir.path}`}
          readOnly={readOnly}
          onRename={async () => {
            const to = await newPath('folder', dir.path);
            if (to) void renameProjectFolder(projectId, dir.path, to);
          }}
          onRemove={async () => {
            const what = dir.count ? ` and its ${dir.count} file${dir.count > 1 ? 's' : ''}` : '';
            const ok = await ask({ title: 'Remove folder?', description: `${dir.path}${what} will be removed from the Trev.`, confirm: 'Remove', destructive: true });
            if (ok !== null) void removeProjectFolder(projectId, dir.path);
          }}
        >
          {dir.count}
        </Trailing>
      </div>
      {open && (
        <ul>
          <Contents projectId={projectId} onOpen={onOpen} readOnly={readOnly} dir={dir} depth={depth + 1} />
        </ul>
      )}
    </li>
  );
}
