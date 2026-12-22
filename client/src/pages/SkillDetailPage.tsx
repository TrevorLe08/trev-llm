import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { skillsQuery } from '@/api/queries.ts';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronDown, Code2, Copy, Eye, Folder, Info, Pencil, Puzzle, X, XCircle } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import type { Skill, SkillScope } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { SkillEditor, SkillMenu } from '@/components/skills/SkillMenu.tsx';
import { cn, formatBytes } from '@/lib/utils';
import { treeOrder } from '@/lib/tree-order';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import Markdown from '@/components/chat/Markdown.tsx';
import { toggleSkill, updateSkillSettings } from '@/components/skills/ToolPermissions.tsx';

const SCOPE_OPTIONS: [SkillScope, string][] = [
  ['both', 'Chat & Agent'],
  ['agent', 'Agent only'],
  ['chat', 'Chat only'],
];

interface FileView {
  text: string;
  binary: boolean;
  size: number;
}

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;
const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);

// Markdown renders as markdown unless `raw`; anything else as a highlighted code block (fence longer than any ``` inside).
function render(path: string, text: string, raw: boolean) {
  if (isMarkdown(path) && !raw) return path === 'SKILL.md' ? text.replace(FRONT_MATTER, '') : text;
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? 'text';
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${fence}${ext}\n${text}\n${fence}`;
}

// Route /skills/:name: a full page with an overview tab and a contents tab (?tab=contents).
export default function SkillDetail() {
  const { name = '' } = useParams();
  const { data: skills } = useQuery(skillsQuery);
  const skill = skills?.find((s) => s.name === name);
  if (skills && !skill) return <Navigate to="/tools/skills" replace />;
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl">{skill ? <SkillPage skill={skill} /> : <Spinner className="size-4 text-muted-foreground" />}</div>
    </div>
  );
}

function SkillPage({ skill }: { skill: Skill }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'contents' ? 'contents' : 'overview';
  const [files, setFiles] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/skills/${encodeURIComponent(skill.name)}`;
  const fileCount = files?.filter((f) => !f.endsWith('/')).length;

  useEffect(() => {
    api<{ files: string[] }>(`${base}/files`).then((r) => setFiles(r.files.sort(treeOrder)),(e: Error) => setError(e.message));
  }, [base]);

  return (
    <div className="space-y-5">
      <Link to="/tools/skills" className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-sm text-muted-foreground shadow-xs transition-colors hover:text-foreground">
        <ArrowLeft className="size-4" /> Your skills
      </Link>

      <div className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-xs">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border bg-muted">
          <Puzzle className="size-6 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{skill.name}</h1>
          <p className="text-sm text-muted-foreground">
            <code>/{skill.name}</code>
            {fileCount !== undefined && ` · ${fileCount} file`}
            {!skill.enabled && ' · off'}
          </p>
        </div>
        <Switch checked={skill.enabled} onCheckedChange={(v) => void toggleSkill(skill, v)} aria-label={`Enable skill ${skill.name}`} />
        <SkillMenu skill={skill} onDeleted={() => navigate('/tools/skills')} />
      </div>

      <div role="tablist" className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
        {(
          [
            ['overview', 'Overview'],
            ['contents', `Contents${fileCount !== undefined ? ` · ${fileCount}` : ''}`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setParams(id === 'overview' ? {} : { tab: id }, { replace: true })}
            className={cn(
              'cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
              tab === id && 'bg-background text-foreground shadow-sm',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <div data-selectable className="space-y-4 rounded-xl border bg-card p-5 text-sm shadow-xs">
          <section className="space-y-1">
            <h2 className="font-medium">Description</h2>
            <p className="whitespace-pre-wrap text-muted-foreground">{skill.description || 'No description.'}</p>
          </section>
          <section className="space-y-1">
            <h2 className="font-medium">How to use</h2>
            <p className="text-muted-foreground">
              Type <code className="rounded bg-muted px-1.5 py-0.5">/{skill.name}</code> anywhere in a message to use this skill
              {skill.scope === 'agent' ? ' in Agent runs' : skill.scope === 'chat' ? ' in Chat' : ' in Chat or Agent runs'}.{' '}
              {skill.manual
                ? 'Manual mode is on: it stays out of the prompt and only loads when you invoke it.'
                : 'With tools on, the AI also reads the skill by itself when it fits.'}
            </p>
          </section>
          <section className="space-y-3">
            <h2 className="font-medium">Availability</h2>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-foreground">Scope</div>
                  <p className="text-xs text-muted-foreground">Choose where this skill appears and can be invoked.</p>
                </div>
                <div role="group" aria-label="Skill scope" className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
                  {SCOPE_OPTIONS.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={skill.scope === value}
                      onClick={() => void updateSkillSettings(skill, { scope: value })}
                      className={cn(
                        'cursor-pointer rounded-md px-2.5 py-1 font-medium text-muted-foreground transition-colors hover:text-foreground',
                        skill.scope === value && 'bg-background text-foreground shadow-xs',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {skill.hasScripts && skill.scope !== 'agent' && (
                <p className="text-xs text-muted-foreground">Scripts only run in Agent runs; Chat reads SKILL.md and references only.</p>
              )}
            </div>
            <div className="flex items-center justify-between gap-4 border-t pt-3">
              <div>
                <div className="font-medium text-foreground">Manual only</div>
                <p className="text-xs text-muted-foreground">
                  Only load when you type <code className="rounded bg-muted px-1 py-0.5">/{skill.name}</code> — takes no context tokens otherwise.
                </p>
              </div>
              <Switch
                checked={skill.manual}
                onCheckedChange={(v) => void updateSkillSettings(skill, { manual: v })}
                aria-label={`Manual only for ${skill.name}`}
              />
            </div>
          </section>
          <section className="space-y-1.5">
            <h2 className="font-medium">Checks</h2>
            {skill.issues?.length ? (
              <ul className="space-y-1.5">
                {skill.issues.map((i) => (
                  <li key={i.text} className="flex items-start gap-2">
                    {i.level === 'error' ? (
                      <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                    ) : i.level === 'warn' ? (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                    ) : (
                      <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className={i.level === 'info' ? 'text-muted-foreground' : undefined}>{i.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-muted-foreground">
                <CheckCircle2 className="size-4 text-emerald-600" /> No problems found: the AI should pick and follow this skill fine.
              </p>
            )}
          </section>
          <section className="space-y-1">
            <h2 className="font-medium">Folder</h2>
            <code className="block break-all text-muted-foreground">{skill.dir}</code>
          </section>
          <section className="flex items-center gap-2">
            <h2 className="font-medium">Status</h2>
            {skill.enabled ? <Badge variant="success">On</Badge> : <Badge variant="outline">Off</Badge>}
          </section>
        </div>
      ) : (
        <SkillContents base={base} files={files} error={error} onRenamed={(n) => navigate(`/skills/${encodeURIComponent(n)}?tab=contents`, { replace: true })} />
      )}
    </div>
  );
}

function SkillContents({ base, files, error, onRenamed }: { base: string; files: string[] | null; error: string | null; onRenamed: (name: string) => void }) {
  const [path, setPath] = useState<string | null>(null); // nothing opens until the user clicks a file
  const [view, setView] = useState<FileView | null>(null);
  const [editing, setEditing] = useState(false);
  const save = async (text: string) => {
    const r = await api<{ name: string }>(`${base}/file`, 'PUT', { path, text });
    setView((v) => v && { ...v, text, size: new Blob([text]).size });
    await queryClient.invalidateQueries({ queryKey: skillsQuery.queryKey }); // its checks, and a new name
    if (`/skills/${encodeURIComponent(r.name)}` !== base) onRenamed(r.name);
  };
  const [fileError, setFileError] = useState<string | null>(null);
  const [raw, setRaw] = useState(false);
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  useEffect(() => {
    setCopied(false);
    setView(null);
    setFileError(null);
    if (!path) return;
    api<FileView>(`${base}/file?path=${encodeURIComponent(path)}`).then(setView, (e: Error) => setFileError(e.message));
  }, [base, path]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const copyFile = () => {
    if (!view || view.binary) return;
    void navigator.clipboard?.writeText(view.text).then(() => setCopied(true), () => {});
  };

  const toggleDir = (d: string) =>
    setCollapsed((s) => {
      const next = new Set(s);
      if (!next.delete(d)) next.add(d);
      return next;
    });

  return (
    <div className="flex h-[calc(100dvh-18rem)] min-h-96 overflow-hidden rounded-xl border bg-card shadow-xs">
      <nav aria-label="Skill files" className="w-60 shrink-0 overflow-y-auto border-r p-2 text-sm">
        {error && <p className="px-2 text-destructive">{error}</p>}
        {files === null && !error && <Spinner className="m-2 size-4 text-muted-foreground" />}
        {files
          ?.filter((f) => ![...collapsed].some((d) => f !== d && f.startsWith(d)))
          .map((f) => {
            const parts = f.replace(/\/$/, '').split('/');
            const name = parts.at(-1)!;
            const pad = { paddingLeft: 8 + (parts.length - 1) * 16 };
            if (f.endsWith('/'))
              return (
                <button key={f} onClick={() => toggleDir(f)} aria-expanded={!collapsed.has(f)} className="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-accent" style={pad}>
                  <Folder className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1 truncate">{name}</span>
                  <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', collapsed.has(f) && '-rotate-90')} />
                </button>
              );
            return (
              <button
                key={f}
                onClick={() => setPath(f === path ? null : f)}
                aria-current={f === path}
                className={cn('flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-accent', f === path && 'bg-accent font-medium', f === 'SKILL.md' && 'font-semibold')}
                style={pad}
              >
                <FileIcon name={name} className="size-4" />
                <span className="truncate">{name}</span>
              </button>
            );
          })}
      </nav>

      {path ? (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b px-4 py-2 text-sm text-muted-foreground">
            <code className="truncate">/{path}</code>
            {view && <span className="shrink-0 text-xs">{view.size < 1024 * 1024 ? `${(view.size / 1024).toFixed(1)} KB` : formatBytes(view.size)}</span>}
            <div className="ml-auto flex shrink-0 items-center gap-0.5">
              {view && !view.binary && (
                <Button variant="ghost" size="icon-xs" onClick={() => setEditing(true)} aria-label="Edit file" title="Edit file">
                  <Pencil />
                </Button>
              )}
              {view && !view.binary && (
                <Button variant="ghost" size="icon-xs" onClick={copyFile} aria-label={copied ? 'Copied' : 'Copy file contents'} title={copied ? 'Copied' : 'Copy file contents'}>
                  {copied ? <Check className="text-emerald-600" /> : <Copy />}
                </Button>
              )}
              {isMarkdown(path) && (
                <div className="flex rounded-md border p-0.5">
                  <Button variant={raw ? 'ghost' : 'secondary'} size="icon-xs" onClick={() => setRaw(false)} aria-pressed={!raw} aria-label="Rendered view" title="Rendered view">
                    <Eye />
                  </Button>
                  <Button variant={raw ? 'secondary' : 'ghost'} size="icon-xs" onClick={() => setRaw(true)} aria-pressed={raw} aria-label="Source view" title="Source view">
                    <Code2 />
                  </Button>
                </div>
              )}
              <Button variant="ghost" size="icon-xs" onClick={() => setPath(null)} aria-label="Close file" title="Close file">
                <X />
              </Button>
            </div>
          </div>
          <div data-selectable className="min-h-0 flex-1 overflow-y-auto p-5">
            {fileError ? (
              <p className="text-sm text-destructive">{fileError}</p>
            ) : !view ? (
              <Spinner className="size-4 text-muted-foreground" />
            ) : view.binary ? (
              <p className="text-sm text-muted-foreground">Binary file (image, font…), cannot be shown as text.</p>
            ) : (
              <Markdown text={render(path, view.text, raw)} />
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">Select a file on the left to view it.</div>
      )}
      {editing && view && path && <SkillEditor title={`Edit ${path}`} text={view.text} onSave={save} onClose={() => setEditing(false)} />}
    </div>
  );
}
