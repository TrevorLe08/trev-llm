import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { FileArchive, FolderUp, Puzzle, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import { skillsQuery } from '@/api/queries.ts';
import type { Skill, SkillScope } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { DROP_RING, DropOverlay, relPath, useFileDrop } from '@/components/chat/FileDrop.tsx';
import { cn } from '@/lib/utils';
import { removeSkill, toggleSkill, updateSkillSettings } from '@/components/skills/ToolPermissions.tsx';

const SCOPES: [SkillScope, string, string][] = [
  ['both', 'Both', 'Available in Chat & Agent'],
  ['agent', 'Agent', 'Available in Agent runs only'],
  ['chat', 'Chat', 'Available in Chat only'],
];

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

export default function SkillSettings({ embedded = false }: { embedded?: boolean }) {
  const { data: skills = null, refetch } = useQuery(skillsQuery);
  const navigate = useNavigate();
  const [busy, setBusy] = useState<'zip' | 'folder' | null>(null);
  const [query, setQuery] = useState('');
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
  const q = query.trim().toLowerCase();
  const filtered = skills && q ? skills.filter((s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)) : skills;

  return (
    <section className={cn('relative -m-1 space-y-3 rounded-xl border border-transparent p-1 transition-[box-shadow,border-color]', dragging && DROP_RING)} {...dropProps}>
      {dragging && <DropOverlay label="Drop a .zip file or skill folder to install" className="rounded-xl" />}
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          {!embedded && <h1 className="text-xl font-semibold">Skills</h1>}
          <p className="text-sm text-muted-foreground">
            Type <code>/skill-name</code> in chat, or drop a <code>.zip</code> / folder anywhere here to install. Scripts run in Agent only.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => folderInput.current?.click()} disabled={!!busy}>
            {busy === 'folder' ? <Spinner kind="busy" /> : <FolderUp />} Upload folder
          </Button>
          <Button size="sm" onClick={() => zipInput.current?.click()} disabled={!!busy}>
            {busy === 'zip' ? <Spinner kind="busy" /> : <FileArchive />} Upload .zip
          </Button>
        </div>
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

      {skills && skills.length > 5 && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter skills…" aria-label="Filter skills" className="h-8 pl-9 text-sm" />
        </div>
      )}

      {skills === null ? (
        <Spinner className="size-4 text-muted-foreground" />
      ) : skills.length ? (
        filtered?.length ? (
          <ul className="space-y-2">
            {filtered.map((s) => (
              <li key={s.dir} className={cn('flex items-center gap-2.5 rounded-xl border bg-card shadow-xs transition-colors hover:border-primary/50', !s.enabled && 'opacity-60')}>
                <button className="flex min-w-0 flex-1 items-center gap-2.5 px-3.5 py-2.5 text-left cursor-pointer" onClick={() => navigate(`/skills/${encodeURIComponent(s.name)}`)} aria-label={`Open skill ${s.name}`}>
                  <Puzzle className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium">{s.name}</span>
                      {!s.enabled && <Badge variant="outline">Off</Badge>}
                      {s.manual && <Badge variant="secondary">Manual</Badge>}
                      {s.hasScripts && <Badge variant="outline">Scripts</Badge>}
                      {issueBadge(s)}
                    </span>
                    {s.description && <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{s.description}</span>}
                  </span>
                </button>
                <div
                  role="group"
                  aria-label={`Scope for ${s.name}`}
                  className={cn('hidden shrink-0 items-center rounded-lg bg-muted p-0.5 text-xs sm:inline-flex', !s.enabled && 'pointer-events-none opacity-50')}
                >
                  {SCOPES.map(([value, label, title]) => (
                    <button
                      key={value}
                      type="button"
                      title={title}
                      disabled={!s.enabled}
                      aria-pressed={s.scope === value}
                      onClick={() => void updateSkillSettings(s, { scope: value })}
                      className={cn(
                        'cursor-pointer rounded-md px-2 py-1 font-medium text-muted-foreground transition-colors hover:text-foreground',
                        s.scope === value && 'bg-background text-foreground shadow-xs',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <Switch checked={s.enabled} onCheckedChange={(v) => void toggleSkill(s, v)} aria-label={`Enable skill ${s.name}`} />
                <Button variant="ghost" size="icon-sm" className="mr-2.5 text-destructive hover:text-destructive" aria-label={`Delete skill ${s.name}`} onClick={() => void removeSkill(s)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">No matching skills.</p>
        )
      ) : (
        <p className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">No skills yet. Drop a .zip or skill folder here, or use the buttons above.</p>
      )}
    </section>
  );
}
