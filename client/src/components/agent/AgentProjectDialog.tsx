import { useEffect, useState } from 'react';
import { FolderOpen, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient, refreshAgentProjects, refreshConversations } from '@/api/queries.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { guard } from '@/state/store.ts';
import type { AgentProject } from '@/types.ts';

const baseName = (d: string) => d.split(/[\\/]/).filter(Boolean).at(-1) ?? d;

function defaultProjectName(dirs: string[]) {
  if (dirs.length <= 1) return dirs[0] ? baseName(dirs[0]) : '';
  if (dirs.length === 2) return `${baseName(dirs[0])} + ${baseName(dirs[1])}`;
  return `${baseName(dirs[0])} +${dirs.length - 1}`;
}

const normPath = (p: string) => p.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();

function pathConflict(existing: string[], candidate: string) {
  const c = normPath(candidate);
  for (const d of existing) {
    const e = normPath(d);
    if (c === e) return 'This folder is already added to the project.';
    if (c.startsWith(`${e}/`) || e.startsWith(`${c}/`)) return `"${candidate}" overlaps with "${d}".`;
  }
  return null;
}

// Create or edit an Agent project (one or more folders on this computer, local-only).
export default function AgentProjectDialog({
  open,
  onOpenChange,
  project,
  onSaved,
  onSkip,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project?: AgentProject | null;
  onSaved?: (project: AgentProject) => void;
  onSkip?: () => void;
}) {
  const editing = !!project;
  const [dirs, setDirs] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDirs(project?.dirs ?? []);
    setName(project?.name ?? '');
  }, [open, project]);

  const addFolder = async () => {
    setPicking(true);
    try {
      const { path } = await api<{ path: string | null }>('/settings/pick', 'POST', {
        kind: 'folder',
        start: dirs.at(-1) || undefined,
        title: 'Select a folder for this project',
      });
      if (!path) return;
      const conflict = pathConflict(dirs, path);
      if (conflict) {
        toast.error(conflict);
        return;
      }
      setDirs((prev) => [...prev, path]);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPicking(false);
    }
  };

  const removeFolder = (idx: number) => setDirs((prev) => prev.filter((_, i) => i !== idx));

  const save = async () => {
    if (!dirs.length || saving) return;
    setSaving(true);
    try {
      const trimmed = name.trim();
      const saved = await guard(() =>
        editing
          ? api<AgentProject>(`/agent-projects/${project.id}`, 'PATCH', {
              ...(trimmed ? { name: trimmed } : {}),
              dirs,
            })
          : api<AgentProject>('/agent-projects', 'POST', {
              ...(trimmed ? { name: trimmed } : {}),
              dirs,
            }),
      );
      if (!saved) return;
      await Promise.all([
        refreshAgentProjects(),
        refreshConversations(),
        ...(editing ? [queryClient.invalidateQueries({ queryKey: ['agent-folder'] }), queryClient.invalidateQueries({ queryKey: ['conversation'] })] : []),
      ]);
      onSaved?.(saved);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  const skip = () => {
    onSkip?.();
    onOpenChange(false);
  };

  const autoName = defaultProjectName(dirs);
  const secondaryPill = 'rounded-full border-foreground/20 bg-foreground/10 px-5 text-foreground hover:bg-foreground/15 dark:border-foreground/20 dark:bg-foreground/10 dark:hover:bg-foreground/15';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] overflow-x-hidden rounded-2xl bg-card p-6 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit Project' : 'Create Project'}</DialogTitle>
          <DialogDescription className="sr-only">Choose one or more folders on this computer for this Agent project.</DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-3">
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-muted-foreground">Select Folder(s)</p>

            {dirs.length > 0 && (
              <ul className="max-h-52 min-w-0 space-y-1.5 overflow-y-auto">
                {dirs.map((d, idx) => (
                  <li key={d} className="flex min-w-0 items-center gap-2.5 rounded-xl border bg-background/60 px-3 py-2">
                    <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{baseName(d)}</p>
                      <p className="truncate text-xs text-muted-foreground" title={d}>
                        {d}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => removeFolder(idx)}
                      aria-label={`Remove ${baseName(d)}`}
                      title="Remove folder"
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              disabled={picking}
              onClick={() => void addFolder()}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-muted/70 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-60"
            >
              {picking ? <Spinner kind="busy" /> : <Plus className="size-4" />}
              {picking ? 'Picking…' : 'Add Folder'}
            </button>
          </div>

          {(editing || dirs.length > 0) && (
            <div className="space-y-1.5 pt-1">
              <Label htmlFor="agent-project-name" className="text-xs text-muted-foreground">
                Project Name
              </Label>
              <Input
                id="agent-project-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={autoName || 'Project name'}
                maxLength={120}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && dirs.length) {
                    e.preventDefault();
                    void save();
                  }
                }}
              />
            </div>
          )}
        </div>

        <DialogFooter className="pt-1 sm:justify-end">
          {editing ? (
            <>
              <Button type="button" variant="outline" className={secondaryPill} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" className="rounded-full px-5" disabled={!dirs.length || saving} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </>
          ) : dirs.length > 0 ? (
            <Button type="button" className="rounded-full px-5" disabled={saving} onClick={() => void save()}>
              {saving ? 'Creating…' : 'Create'}
            </Button>
          ) : (
            <Button type="button" variant="outline" className={secondaryPill} onClick={skip}>
              Skip
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
