import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { FileArchive, FolderUp, Puzzle, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import { skillsQuery } from '@/api/queries.ts';
import type { Skill } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { DROP_RING, DropOverlay, relPath, useFileDrop } from '@/components/chat/FileDrop.tsx';
import { cn } from '@/lib/utils';
import { removeSkill, toggleSkill } from '@/components/skills/ToolPermissions.tsx';

// Same limits as the server; checked here first so a huge folder fails fast with a clear message.
const MAX_FILES = 2000;
const MAX_BYTES = 100 * 1024 * 1024;
const SKIP = /(^|\/)(node_modules|\.git|__pycache__|\.venv)\//;

// Problems found by the server's skill check; details are on the skill's page.
function issueBadge(s: Skill) {
  const count = (level: string) => s.issues?.filter((i) => i.level === level).length ?? 0;
  const [errors, warnings] = [count('error'), count('warn')];
  if (errors) return <Badge variant="destructive" title="Open the skill to see what to fix">{errors} problem{errors > 1 ? 's' : ''}</Badge>;
  if (warnings) return <Badge variant="warning" title="Open the skill to see what to improve">{warnings} warning{warnings > 1 ? 's' : ''}</Badge>;
  return null;
}

export default function SkillSettings() {
  const { data: skills = null, refetch } = useQuery(skillsQuery);
  const navigate = useNavigate();
  const [busy, setBusy] = useState<'zip' | 'folder' | null>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const load = () => void refetch();

  const install = async (kind: 'zip' | 'folder', form: FormData) => {
    setBusy(kind);
    try {
      const r = await api<{ installed: string[] }>(kind === 'zip' ? '/skills/upload' : '/skills/upload-folder', 'POST', form);
      toast.success(`Installed: ${r.installed.join(', ')}`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
      void load();
    }
  };

  const uploadZip = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    await install('zip', form);
  };

  const uploadFolder = async (list: FileList | File[]) => {
    const withPaths = [...list].map((f) => ({ file: f, path: relPath(f) || f.webkitRelativePath || f.name }));
    const files = withPaths.filter(({ path }) => !SKIP.test(path));
    if (!files.length) return showError('The folder is empty');
    if (files.length > MAX_FILES) return showError(`The folder has ${files.length} files, max ${MAX_FILES}`);
    if (files.reduce((n, { file }) => n + file.size, 0) > MAX_BYTES) return showError('The folder is larger than 100 MB');
    const form = new FormData();
    files.forEach(({ file, path }) => form.append('files', file, path)); // the path tells the server the folder layout
    await install('folder', form);
  };

  const onDropFiles = (list: File[]) => {
    if (!list.length || busy) return;
    const folderFiles = list.filter((f) => relPath(f).includes('/'));
    if (folderFiles.length) return void uploadFolder(folderFiles);
    if (list.every((f) => /\.zip$/i.test(f.name))) {
      void (async () => {
        for (const f of list) await uploadZip(f);
      })();
      return;
    }
    showError('Drop a .zip file or a skill folder');
  };

  const { dragging, dropProps } = useFileDrop(onDropFiles, true);

  return (
    <section className={cn('relative -m-1 space-y-4 rounded-xl border border-transparent p-1 transition-[box-shadow,border-color]', dragging && DROP_RING)} {...dropProps}>
      {dragging && <DropOverlay label="Drop a .zip file or skill folder to install" className="rounded-xl" />}
      <div>
        <h1 className="text-xl font-semibold">Skills</h1>
        <p className="text-sm text-muted-foreground">
          Each skill is a folder with <code>SKILL.md</code> (front matter <code>name</code>, <code>description</code>), optionally with <code>scripts/</code>,{' '}
          <code>references/</code>, <code>assets/</code>… Type <code>/skill-name</code> in chat to use one. Running a script always asks you first.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <button
          onClick={() => zipInput.current?.click()}
          disabled={!!busy}
          className="cursor-pointer flex items-center gap-3 rounded-xl border border-dashed bg-card p-4 text-left shadow-xs transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60"
        >
          {busy === 'zip' ? <Spinner kind="busy" className="size-6 shrink-0 text-primary" /> : <FileArchive className="size-6 shrink-0 text-primary" />}
          <span>
            <span className="block text-sm font-medium">Upload file .zip</span>
            <span className="block text-xs text-muted-foreground">Drop or pick a .zip with one or more skills, up to 50 MB</span>
          </span>
        </button>
        <button
          onClick={() => folderInput.current?.click()}
          disabled={!!busy}
          className="cursor-pointer flex items-center gap-3 rounded-xl border border-dashed bg-card p-4 text-left shadow-xs transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60"
        >
          {busy === 'folder' ? <Spinner kind="busy" className="size-6 shrink-0 text-primary" /> : <FolderUp className="size-6 shrink-0 text-primary" />}
          <span>
            <span className="block text-sm font-medium">Upload folder</span>
            <span className="block text-xs text-muted-foreground">Drop or pick a skill folder (or a folder of skills), up to 100 MB</span>
          </span>
        </button>
        <input
          ref={zipInput}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void uploadZip(f);
            e.target.value = '';
          }}
        />
        <input
          ref={folderInput}
          type="file"
          hidden
          multiple
          {...({ webkitdirectory: '' } as object)} // folder picker; React has no typed prop for it
          onChange={(e) => {
            if (e.target.files) void uploadFolder(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      <p className="text-xs text-muted-foreground">Uploading a skill with the same folder name replaces the old one. node_modules, .git, __pycache__ and .venv folders are skipped.</p>

      {skills === null ? (
        <Spinner className="size-4 text-muted-foreground" />
      ) : skills.length ? (
        <ul className="space-y-2">
          {skills.map((s) => (
            <li key={s.dir} className={cn('flex items-center gap-3 rounded-xl border bg-card shadow-xs transition-colors hover:border-primary/50', !s.enabled && 'opacity-60')}>
              <button className="flex min-w-0 flex-1 items-start gap-3 p-4 text-left cursor-pointer" onClick={() => navigate(`/skills/${encodeURIComponent(s.name)}`)} aria-label={`Open skill ${s.name}`}>
                <Puzzle className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="font-medium">{s.name}</span>
                    {!s.enabled && <Badge variant="outline">Off</Badge>}
                    {issueBadge(s)}
                  </span>
                  {s.description && <span className="line-clamp-2 block text-sm text-muted-foreground">{s.description}</span>}
                </span>
              </button>
              <Switch checked={s.enabled} onCheckedChange={(v) => void toggleSkill(s, v)} aria-label={`Enable skill ${s.name}`} />
              <Button variant="ghost" size="icon-sm" className="mr-3 text-destructive hover:text-destructive" aria-label={`Delete skill ${s.name}`} onClick={() => void removeSkill(s)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">No skills yet.</p>
      )}
    </section>
  );
}
