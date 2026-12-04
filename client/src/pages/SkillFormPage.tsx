import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate, useParams } from 'react-router';
import { ArrowLeft, BookText, ChevronDown, FileCode2, FilePlus2, Image, RotateCcw, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient, skillsQuery } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';
import type { Skill } from '@/types.ts';
import { cn } from '@/lib/utils';
import { treeOrder } from '@/lib/tree-order';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { SkillEditor } from '@/components/skills/SkillMenu.tsx';

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;

// The folders a skill keeps its other files in, as SKILL.md refers to them: a new text file starts in one of them.
const FOLDERS: [string, string, typeof BookText, string, string][] = [
  ['references', 'Reference', BookText, 'notes.md', 'Longer details SKILL.md points to: read only when needed'],
  ['scripts', 'Script', FileCode2, 'run.py', 'Code the Agent runs: python, node, powershell, bash, cmd'],
  ['assets', 'Asset', Image, 'template.md', 'Templates, pictures and other files the skill uses'],
];

// A file added in the form: typed text, or a file picked from the computer.
type Added = { path: string; body: string | File };

// Routes /new-skill and /skills/:name/edit: a skill as fields (name, description, instructions) and its files, so
// nobody has to write the front matter or lay out folders by hand.
export default function SkillFormPage() {
  const { name } = useParams();
  const { data: skills } = useQuery(skillsQuery);
  const skill = name ? skills?.find((s) => s.name === name) : undefined;
  if (name && skills && !skill) return <Navigate to="/tools/skills" replace />;
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl">{name && !skill ? <Spinner className="size-4 text-muted-foreground" /> : <SkillForm key={skill?.dir ?? 'new'} skill={skill} />}</div>
    </div>
  );
}

function SkillForm({ skill }: { skill?: Skill }) {
  const navigate = useNavigate();
  const [name, setName] = useState(skill?.name ?? '');
  const [description, setDescription] = useState(skill?.description ?? '');
  const [instructions, setInstructions] = useState<string | null>(skill ? null : ''); // an edit reads SKILL.md first
  const [existing, setExisting] = useState<string[]>([]); // an edit's files, SKILL.md aside
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<Added[]>([]);
  const [editing, setEditing] = useState<Added | null>(null); // a new text file open in the editor
  const [saving, setSaving] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const pickFolder = useRef('assets'); // where the files picked go
  const base = skill && `/skills/${encodeURIComponent(skill.name)}`;

  useEffect(() => {
    if (!base) return;
    api<{ text: string }>(`${base}/file?path=SKILL.md`).then((r) => setInstructions(r.text.replace(FRONT_MATTER, '').trim()), (e: Error) => showError(e.message));
    api<{ files: string[] }>(`${base}/files`).then((r) => setExisting(r.files.filter((f) => !f.endsWith('/') && f !== 'SKILL.md')), (e: Error) => showError(e.message));
  }, [base]);

  const taken = (path: string) => added.some((a) => a.path === path) || (existing.includes(path) && !removed.has(path));
  const add = (files: Added[]) => setAdded((was) => [...was.filter((a) => !files.some((f) => f.path === a.path)), ...files]);

  const newFile = async (folder: string, example: string) => {
    const file = (await ask({ title: `New file in ${folder}/`, description: 'Its name, with the extension (e.g. .md, .py). Write its text next.', input: example, confirm: 'Create' }))?.trim().replace(/^\/+/, '');
    if (!file) return;
    const path = `${folder}/${file}`;
    if (taken(path)) return showError(`${path} is already in the skill`);
    const a = { path, body: '' };
    add([a]);
    setEditing(a);
  };

  const save = async () => {
    setSaving(true);
    const form = new FormData();
    form.append('name', name);
    form.append('description', description);
    form.append('instructions', instructions ?? '');
    form.append('remove', JSON.stringify([...removed]));
    for (const a of added) form.append('files', typeof a.body === 'string' ? new Blob([a.body]) : a.body, a.path); // the filename is its path in the skill
    try {
      const r = await api<{ name: string }>(`/skills/save${skill ? `?edit=${encodeURIComponent(skill.name)}` : ''}`, 'POST', form);
      await queryClient.invalidateQueries({ queryKey: skillsQuery.queryKey });
      toast.success(skill ? `Saved ${r.name}` : `Created ${r.name}: it is on`);
      navigate(`/skills/${encodeURIComponent(r.name)}`, { replace: !!skill });
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const rows = [...existing.map((path) => ({ path, added: undefined as Added | undefined })), ...added.filter((a) => !existing.includes(a.path)).map((a) => ({ path: a.path, added: a }))].sort((a, b) => treeOrder(a.path, b.path));
  const ready = name.trim() && instructions?.trim() && !saving;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </Button>
        <h1 className="mr-auto truncate text-lg font-semibold">{skill ? `Edit ${skill.name}` : 'New skill'}</h1>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="rounded-full">
              <FilePlus2 /> Add file <ChevronDown className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
            {FOLDERS.map(([folder, label, Icon, example, hint]) => (
              <DropdownMenuItem key={folder} onSelect={() => void newFile(folder, example)} title={hint}>
                <Icon /> {label} <span className="ml-auto pl-4 text-xs text-muted-foreground">{folder}/</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            {FOLDERS.map(([folder]) => (
              <DropdownMenuItem key={folder} onSelect={() => ((pickFolder.current = folder), pick.current?.click())}>
                <Upload /> Upload to {folder}/
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="sm" className="rounded-full" disabled={!ready} onClick={() => void save()}>
          {saving && <Spinner kind="busy" />} {skill ? 'Save' : 'Create'}
        </Button>
        <input
          ref={pick}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            add(files.map((f) => ({ path: `${pickFolder.current}/${f.name}`, body: f })));
          }}
        />
      </div>

      <div className="space-y-5 rounded-2xl border bg-card p-5 shadow-xs">
        <div className="space-y-1.5">
          <Label htmlFor="skill-name">Name</Label>
          <Input
            id="skill-name"
            value={name}
            onChange={(e) => setName(e.target.value.replace(/\s+/g, '-'))} // typed after "/", so one word
            placeholder='Name your skill, e.g. "meeting-notes"'
            autoFocus={!skill}
            maxLength={64}
          />
          <p className="text-xs text-muted-foreground">
            You call it with <code>/{name.trim() || 'name'}</code>. Lowercase words joined by dashes are easiest to type.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="skill-description">Description</Label>
          <Textarea id="skill-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What the skill does, and when to use it: “Use when the user pastes meeting notes or asks for a summary of a meeting.”" className="min-h-20" />
          <p className="text-xs text-muted-foreground">The AI decides when to use the skill from this line alone.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="skill-instructions">Instructions</Label>
          {instructions === null ? (
            <Spinner className="size-4 text-muted-foreground" />
          ) : (
            <Textarea
              id="skill-instructions"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={'What the AI should do, step by step, in Markdown. E.g. “Pull out the key decisions, list the action items with their owners, and end with the open questions as bullets.”\n\nPoint to the files below by their path, e.g. “Follow the template in assets/template.md”.'}
              className="min-h-72 [field-sizing:fixed]"
            />
          )}
        </div>
        <div className="space-y-1.5">
          <Label>Files</Label>
          {rows.length ? (
            <ul className="divide-y rounded-lg border text-sm">
              {rows.map(({ path, added: a }) => {
                const gone = removed.has(path);
                const slash = path.lastIndexOf('/');
                return (
                  <li key={path} className="flex items-center gap-2 px-3 py-1.5">
                    <FileIcon name={path} className="size-4 shrink-0" />
                    <button
                      type="button"
                      disabled={!a || typeof a.body !== 'string'}
                      onClick={() => a && setEditing(a)}
                      className={cn('min-w-0 flex-1 truncate text-left enabled:cursor-pointer enabled:hover:underline', gone && 'text-muted-foreground line-through')}
                      title={a && typeof a.body === 'string' ? 'Edit its text' : undefined}
                    >
                      <span className="text-muted-foreground">{path.slice(0, slash + 1)}</span>
                      {path.slice(slash + 1)}
                    </button>
                    {a && <span className="shrink-0 text-xs text-primary">{existing.includes(path) ? 'replaced' : 'new'}</span>}
                    {gone ? (
                      <Button variant="ghost" size="icon-xs" aria-label={`Keep ${path}`} title="Keep it" onClick={() => setRemoved((r) => new Set([...r].filter((x) => x !== path)))}>
                        <RotateCcw />
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${path}`}
                        title="Remove"
                        onClick={() => (a ? setAdded((was) => was.filter((x) => x.path !== path)) : setRemoved((r) => new Set(r).add(path)))}
                      >
                        <X />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              None yet. <strong>Add file</strong> makes a reference, a script or an asset in its folder, or uploads files from your computer. A skill only needs its instructions.
            </p>
          )}
        </div>
      </div>
      {editing && (
        <SkillEditor
          title={editing.path}
          text={typeof editing.body === 'string' ? editing.body : ''}
          onSave={async (text) => add([{ path: editing.path, body: text }])}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
