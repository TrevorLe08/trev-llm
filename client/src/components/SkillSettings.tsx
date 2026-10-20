import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { FileArchive, FolderUp, Loader2, Puzzle, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api.ts';
import { showError } from '../store.ts';
import { queryClient, skillsQuery, toolAllowQuery } from '../queries.ts';
import type { Skill } from '../types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { ask } from './AskDialog.tsx';

// Same limits as the server; checked here first so a huge folder fails fast with a clear message.
const MAX_FILES = 2000;
const MAX_BYTES = 100 * 1024 * 1024;
const SKIP = /(^|\/)(node_modules|\.git|__pycache__|\.venv)\//;

const refreshSkills = () => queryClient.invalidateQueries({ queryKey: skillsQuery.queryKey });

export async function toggleSkill(s: Skill, enabled: boolean) {
  await api('/skills/enabled', 'PUT', { dir: s.dir, enabled }).catch((e: Error) => showError(e.message));
  void refreshSkills();
}

// Resolves true only when the skill was actually deleted.
export async function removeSkill(s: Skill) {
  if ((await ask({ title: `Delete skill "${s.name}"?`, description: 'The skill folder will be removed from the app.', confirm: 'Delete', destructive: true })) === null) return false;
  const ok = await api('/skills', 'DELETE', { dir: s.dir }).then(
    () => true,
    (e: Error) => (showError(e.message), false),
  );
  void refreshSkills();
  return ok;
}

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

  const uploadZip = (file: File) => {
    const form = new FormData();
    form.append('file', file);
    void install('zip', form);
  };

  const uploadFolder = (list: FileList) => {
    const files = [...list].filter((f) => !SKIP.test(f.webkitRelativePath));
    if (!files.length) return showError('The folder is empty');
    if (files.length > MAX_FILES) return showError(`The folder has ${files.length} files, max ${MAX_FILES}`);
    if (files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) return showError('The folder is larger than 100 MB');
    const form = new FormData();
    files.forEach((f) => form.append('files', f, f.webkitRelativePath)); // the path tells the server the folder layout
    void install('folder', form);
  };

  return (
    <section className="space-y-4">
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
          {busy === 'zip' ? <Loader2 className="size-6 shrink-0 animate-spin text-primary" /> : <FileArchive className="size-6 shrink-0 text-primary" />}
          <span>
            <span className="block text-sm font-medium">Upload file .zip</span>
            <span className="block text-xs text-muted-foreground">One or more skills in a zip file, up to 50 MB</span>
          </span>
        </button>
        <button
          onClick={() => folderInput.current?.click()}
          disabled={!!busy}
          className="cursor-pointer flex items-center gap-3 rounded-xl border border-dashed bg-card p-4 text-left shadow-xs transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60"
        >
          {busy === 'folder' ? <Loader2 className="size-6 shrink-0 animate-spin text-primary" /> : <FolderUp className="size-6 shrink-0 text-primary" />}
          <span>
            <span className="block text-sm font-medium">Upload folder</span>
            <span className="block text-xs text-muted-foreground">Pick a skill folder (or a folder of skills), up to 100 MB</span>
          </span>
        </button>
        <input
          ref={zipInput}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadZip(f);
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
            if (e.target.files) uploadFolder(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      <p className="text-xs text-muted-foreground">Uploading a skill with the same folder name replaces the old one. node_modules, .git, __pycache__ and .venv folders are skipped.</p>

      {skills === null ? (
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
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
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No skills yet.</p>
      )}
    </section>
  );
}

export function ToolPermissions() {
  const { data: keys = null, refetch } = useQuery(toolAllowQuery);
  const load = () => void refetch();
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-medium">Always-allowed tools</h2>
        <p className="text-sm text-muted-foreground">Tools you marked "Always allow" run right away when the AI calls them. Remove one to be asked again.</p>
      </div>
      {keys?.length ? (
        <ul className="space-y-1">
          {keys.map((k) => (
            <li key={k} className="flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm">
              <code className="min-w-0 flex-1 truncate">{k}</code>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await api('/tool-allow', 'DELETE', { key: k }).catch((e: Error) => showError(e.message));
                  void load();
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No tools yet.</p>
      )}
    </section>
  );
}
