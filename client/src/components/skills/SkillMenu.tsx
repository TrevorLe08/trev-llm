import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, CircleOff, Download, Hand, MessageSquarePlus, MoreHorizontal, Pencil, Power, Replace, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient, skillsQuery } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';
import type { Skill, SkillScope } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { composeAway } from '@/components/ui-intelligent/compose.ts';
import { removeSkill, toggleSkill, updateSkillSettings } from '@/components/skills/ToolPermissions.tsx';

const SCOPES: [SkillScope, string][] = [
  ['both', 'Chat & Agent'],
  ['chat', 'Chat only'],
  ['agent', 'Agent only'],
];

const folderOf = (dir: string) => dir.split(/[\\/]/).pop() ?? dir;

// Installs a .zip or a folder's files. `into`: the skill they replace, in its own folder. The message says which skills
// are new and which replaced one of the same folder.
export async function installSkills(kind: 'zip' | 'folder', form: FormData, into?: Skill) {
  const before = new Set((queryClient.getQueryData(skillsQuery.queryKey) ?? []).map((s) => folderOf(s.dir)));
  try {
    const q = into ? `?into=${encodeURIComponent(into.name)}` : '';
    const r = await api<{ installed: string[] }>(`${kind === 'zip' ? '/skills/upload' : '/skills/upload-folder'}${q}`, 'POST', form);
    const updated = r.installed.filter((f) => before.has(f));
    const added = r.installed.filter((f) => !before.has(f));
    toast.success([added.length && `Installed: ${added.join(', ')}`, updated.length && `Updated: ${updated.join(', ')}`].filter(Boolean).join(' · '));
  } catch (e) {
    showError((e as Error).message);
  } finally {
    void queryClient.invalidateQueries({ queryKey: skillsQuery.queryKey });
  }
}

// A text file of a skill (SKILL.md, a reference…) in a plain text box: the front matter and Markdown as they are saved.
export function SkillEditor({ title, text, onSave, onClose }: { title: string; text: string; onSave: (text: string) => Promise<unknown>; onClose: () => void }) {
  const skillMd = title.endsWith('SKILL.md');
  const [value, setValue] = useState(text);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await onSave(value);
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {skillMd ? (
              <>
                The lines between <code>---</code> at the top are the skill's front matter: <code>name</code> is what you type after <code>/</code>, and the AI picks the skill from its{' '}
                <code>description</code>.
              </>
            ) : (
              'Saved as plain text. Ctrl+S saves.'
            )}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 's' && (e.ctrlKey || e.metaKey) && (e.preventDefault(), void save())}
          spellCheck={false}
          autoFocus
          aria-label={title}
          className="min-h-[50vh] flex-1 resize-none overflow-y-auto font-mono text-[13px] [field-sizing:fixed]"
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || value === text}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// A skill's ⋮ menu, on its card and its page: use it, edit (the form, or the Agent), download, replace, where it is
// offered, on/off, delete.
export function SkillMenu({ skill, onDeleted, className }: { skill: Skill; onDeleted?: () => void; className?: string }) {
  const navigate = useNavigate();
  const replaceInput = useRef<HTMLInputElement>(null);
  const base = `/skills/${encodeURIComponent(skill.name)}`;
  // in Agent when the skill is offered there only, else a new chat, with "/name " in the box to write the request after
  const use = () => {
    composeAway(`/${skill.name} `);
    navigate(skill.scope === 'agent' ? '/agent' : '/');
  };
  // the Agent's skill_write changes one file at a time, so the skill's other files (pictures too) stay
  const editWithAgent = () => {
    composeAway(`Edit the skill "${skill.name}": `);
    navigate('/agent');
  };

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className={className} aria-label={`Options for ${skill.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuItem disabled={!skill.enabled} onSelect={use}>
            <MessageSquarePlus /> Use now
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={editWithAgent}>
            <Sparkles /> Edit with the Agent
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate(`${base}/edit`)}>
            <Pencil /> Edit manually
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={`/api${base}/download`} download={`${(skill.name || 'skill').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'skill'}.zip`}>
              <Download /> Download
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => replaceInput.current?.click()}>
            <Replace /> Replace with a .zip
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <SlidersHorizontal className="size-4 text-muted-foreground" /> Available in
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {SCOPES.map(([value, label]) => (
                <DropdownMenuItem key={value} onSelect={() => void updateSkillSettings(skill, { scope: value })}>
                  <Check className={cn(skill.scope !== value && 'invisible')} /> {label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void updateSkillSettings(skill, { manual: !skill.manual })} title="Only load when you type its /name: it takes no context otherwise">
                <Check className={cn(!skill.manual && 'invisible')} /> <Hand className="text-muted-foreground" /> Manual only
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={() => void toggleSkill(skill, !skill.enabled)}>{skill.enabled ? <><CircleOff /> Turn off</> : <><Power /> Turn on</>}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={async () => (await removeSkill(skill)) && onDeleted?.()}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={replaceInput}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const form = new FormData();
          form.append('file', f);
          void installSkills('zip', form, skill);
        }}
      />
    </>
  );
}
