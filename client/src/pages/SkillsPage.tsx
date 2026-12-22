import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { ChevronDown, FileArchive, FolderUp, Lightbulb, Pencil, Plus, Puzzle, Search, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { composeAway } from '@/components/ui-intelligent/compose.ts';
import { queryClient, skillsQuery, suggestedSkillsQuery } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';
import type { Skill } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { DROP_RING, DropOverlay, relPath, useFileDrop } from '@/components/chat/FileDrop.tsx';
import { cn } from '@/lib/utils';
import { installSkills, SkillMenu } from '@/components/skills/SkillMenu.tsx';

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

// One skill in the grid: opens its page; its ⋮ menu holds everything else.
function Card({ s }: { s: Skill }) {
  const navigate = useNavigate();
  return (
    <li className={cn('group relative flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-accent/60', !s.enabled && 'opacity-60')}>
      <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-none" onClick={() => navigate(`/skills/${encodeURIComponent(s.name)}`)} aria-label={`Open skill ${s.name}`}>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
          <Puzzle className="size-4 text-muted-foreground" />
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium">{s.name}</span>
            {s.manual && <Badge variant="secondary">Manual</Badge>}
            {s.scope !== 'both' && <Badge variant="outline">{s.scope === 'agent' ? 'Agent' : 'Chat'}</Badge>}
            {s.hasScripts && <Badge variant="outline">Scripts</Badge>}
            {issueBadge(s)}
          </span>
          {s.description && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{s.description}</span>}
        </span>
      </button>
      <SkillMenu skill={s} className="shrink-0" />
    </li>
  );
}

// A skill that comes with the app and is not installed now: + puts it in.
function Suggestion({ s }: { s: { folder: string; name: string; description: string } }) {
  const [adding, setAdding] = useState(false);
  const add = async () => {
    setAdding(true);
    try {
      await api(`/skills/suggested/${encodeURIComponent(s.folder)}`, 'POST');
      toast.success(`Added ${s.name}: it is on`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setAdding(false);
      void queryClient.invalidateQueries({ queryKey: skillsQuery.queryKey });
    }
  };
  return (
    <li className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-accent/60">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
        <Lightbulb className="size-4 text-amber-500" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{s.name}</span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{s.description}</span>
      </span>
      <Button variant="ghost" size="icon-sm" className="shrink-0" disabled={adding} onClick={() => void add()} aria-label={`Add skill ${s.name}`} title="Add">
        {adding ? <Spinner kind="busy" /> : <Plus />}
      </Button>
    </li>
  );
}

export default function SkillSettings({ embedded = false }: { embedded?: boolean }) {
  const { data: skills = null } = useQuery(skillsQuery);
  const { data: suggested = [] } = useQuery(suggestedSkillsQuery);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const install = async (kind: 'zip' | 'folder', form: FormData) => {
    setBusy(true);
    await installSkills(kind, form);
    setBusy(false);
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
  const hit = (s: { name: string; description: string }) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q);
  const shown = (skills ?? []).filter(hit);
  const offered = suggested.filter(hit);
  const groups: [string, Skill[]][] = [
    ['On', shown.filter((s) => s.enabled)],
    ['Off', shown.filter((s) => !s.enabled)],
  ];

  return (
    <section className={cn('relative -m-1 space-y-5 rounded-xl border border-transparent p-1 transition-[box-shadow,border-color]', dragging && DROP_RING)} {...dropProps}>
      {dragging && <DropOverlay label="Drop a .zip file or skill folder to install" className="rounded-xl" />}
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          {!embedded && <h1 className="text-xl font-semibold">Skills</h1>}
          <p className="text-sm text-muted-foreground">
            Type <code>/skill-name</code> in chat, or drop a <code>.zip</code> / folder anywhere here to install. Scripts run in Agent only.
          </p>
        </div>
        <div className="relative w-full sm:w-60">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills…" aria-label="Search skills" className="h-8 rounded-full pl-8" />
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button size="sm" disabled={busy}>
              {busy ? <Spinner kind="busy" /> : <Plus />} Create <ChevronDown className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
            {/* the Agent has skill_create (agent/app.ts): it writes the skill, turns it on and tests its scripts */}
            <DropdownMenuItem onSelect={() => (composeAway('Make a skill that '), navigate('/agent'))}>
              <Sparkles /> Create with the Agent
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/new-skill')}>
              <Pencil /> Write it yourself
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => zipInput.current?.click()}>
              <FileArchive /> Upload a .zip
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => folderInput.current?.click()}>
              <FolderUp /> Upload a folder
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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

      {skills === null ? (
        <Spinner className="size-4 text-muted-foreground" />
      ) : !skills.length ? (
        <p className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">No skills yet. Drop a .zip or skill folder here, or use Create.</p>
      ) : !shown.length ? (
        <p className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">No matching skills.</p>
      ) : (
        groups.map(
          ([title, list]) =>
            list.length > 0 && (
              <div key={title} className="space-y-1.5">
                <h2 className="px-2.5 text-sm font-medium text-muted-foreground">
                  {title} ({list.length})
                </h2>
                <ul className="grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2">
                  {list.map((s) => (
                    <Card key={s.dir} s={s} />
                  ))}
                </ul>
              </div>
            ),
        )
      )}
      {offered.length > 0 && (
        <div className="space-y-1.5">
          <h2 className="px-2.5 text-sm font-medium text-muted-foreground">Suggested ({offered.length})</h2>
          <ul className="grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2">
            {offered.map((s) => (
              <Suggestion key={s.folder} s={s} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
