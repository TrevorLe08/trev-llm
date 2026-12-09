import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, Code2, Download, Eye, FileCode2, FileInput, Pencil, RotateCcw, TriangleAlert, Type, Undo2, WandSparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { addProjectImage, fileToSource, restoreFileVersion, saveProjectFile } from '@/state/projects.ts';
import type { ProjectView, StudioSlide } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import Markdown, { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import NoteDraft from '@/components/notebooks/NoteDraft.tsx';
import { SlideDeck } from '@/components/notebooks/SlideDeck.tsx';
import { PageFrame, componentHtml, pageBridge } from '@/components/projects/PageFrame.tsx';

type ProjectFile = ProjectView['files'][number];

// Files that run when opened or started: an AI-written one may be harmful (a mistake, or a prompt injection in a source).
const RUNNABLE = /\.(bat|cmd|ps1|sh|py|js|mjs|cjs|ts|html?|php|rb|lua)$/i;

// A download link's click: for such a file, asks first and then downloads.
export async function askRunnable(e: MouseEvent<HTMLAnchorElement>, name: string, advice: string) {
  if (!RUNNABLE.test(name)) return;
  e.preventDefault();
  const href = e.currentTarget.href;
  const ok = await ask({
    title: 'Download a script the AI wrote?',
    description: `${name} was written by the AI and can run on your computer. ${advice}: a script can delete files, change settings or send data out.`,
    confirm: 'Download',
  });
  if (ok === null) return;
  const link = document.createElement('a');
  link.href = href;
  link.download = '';
  link.click();
}

// A fence longer than any run of backticks inside, so the file shows as one code block whatever it holds.
const asCode = (path: string, text: string) => {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  const lang = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? 'text';
  return `${fence}${lang}\n${text}\n${fence}`;
};

// Files the AI wrote that run as a page here (PageFrame.tsx); .jsx/.tsx are React components the server compiles.
const PAGE = /\.(html?|jsx|tsx)$/i;
const COMPONENT = /\.(jsx|tsx)$/i;

// Word, Excel and PDF files the AI wrote are previewed as the Markdown they were built from (its PowerPoint files: as slides).
const WRITTEN = /\.(docx|xlsx|pdf)$/i;

export const fileNote = (file: ProjectFile) =>
  !file.ai
    ? 'A source of this Trev.'
    : /\.(docx|xlsx|pptx|pdf)$/i.test(file.path)
      ? 'Created by the AI. Below is a preview of what it wrote; download the real file.'
      : PAGE.test(file.path)
        ? 'Created by the AI. The page runs here in a sandbox: no network, no access to the app; it may keep its own data, and ask the AI if you allow it.'
        : 'Created by the AI in a chat of this Trev.';

// Shows a project file in a dialog: Markdown rendered, anything else as highlighted code (PDF and Office files: their text).
export default function FileViewer({ projectId, file, onClose }: { projectId: string; file: ProjectFile; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-base" title={file.path}>
            {file.path}
          </DialogTitle>
          <DialogDescription>{fileNote(file)}</DialogDescription>
        </DialogHeader>
        <FileBody projectId={projectId} file={file} onGone={onClose} />
      </DialogContent>
    </Dialog>
  );
}

type Versions = { current: string; versions: { n: number; attachment_id: string; message_id: string | null; created_at: number; size: number }[] };

const MAX_ERRORS = 5;
// What the document editor would change on saving (maths, HTML, footnotes): such a file is edited as Markdown.
const RAW_ONLY = /\$[^$\n]+\$|\$\$|<\/?[a-z][^>]*>|\[\^/i;
const EXPORT_LABEL: Record<string, string> = { docx: 'Word (.docx)', pdf: 'PDF', md: 'Markdown (.md)' };

// The heading the selection is under in a rendered Markdown preview, the nearest one ("### " too: project_edit_file
// finds a section at any level below "# "): the section the AI should change.
function sectionOf(root: HTMLElement, node: Node) {
  const heads = [...root.querySelectorAll('h2, h3, h4, h5, h6')].filter((h) => h.contains(node) || h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
  return heads.at(-1)?.textContent?.trim() || undefined;
}

// The "## Sheet" parts of a spreadsheet's Markdown, each shown on its own tab.
const sheetsOf = (md: string) =>
  md
    .split(/^(?=## )/m)
    .filter((part) => part.startsWith('## '))
    .map((part) => ({ name: part.slice(3, part.indexOf('\n') < 0 ? undefined : part.indexOf('\n')).trim(), text: part }));

function Sheets({ text }: { text: string }) {
  const sheets = sheetsOf(text);
  const [i, setI] = useState(0);
  if (sheets.length < 2) return <MarkdownFile text={text} />;
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-1 border-b pb-2">
        {sheets.map((sh, n) => (
          <Button key={n} role="tab" aria-selected={n === i} variant={n === i ? 'secondary' : 'ghost'} size="sm" onClick={() => setI(n)}>
            {sh.name || `Sheet ${n + 1}`}
          </Button>
        ))}
      </div>
      <MarkdownFile text={sheets[Math.min(i, sheets.length - 1)].text} />
    </div>
  );
}

// A project file's buttons and content, in the dialog above or in a Trev chat's panel (TrevPanel.tsx).
// onGone: the file stopped being one the AI created (made a source). onRevise: asks the chat for a change (a slide).
// A file the AI created has versions: the bar goes back through them, and an earlier one can be restored. Its text
// (the Markdown of an Office file) can be edited by hand, saved as a new version, or exported in another format. In a
// chat's panel (onRevise), a selected part can be sent to the AI to change, and an HTML page's errors to fix.
export function FileBody({ projectId, file, onGone, onRevise }: { projectId: string; file: ProjectFile; onGone: () => void; onRevise?: (message: string) => Promise<void> }) {
  const image = file.mime.startsWith('image/'); // shown as the picture (as in the chat), not as its text
  const { data: hist } = useQuery({
    queryKey: ['project-file-versions', projectId, file.id],
    queryFn: () => api<Versions>(`/projects/${projectId}/files/${file.id}/versions`),
    enabled: file.ai && !image,
  });
  // the version on screen, by number (a restored version shares its content's id with the one it came from); null = the latest
  const [pickN, setPickN] = useState<number | null>(null);
  useEffect(() => setPickN(null), [file.id]);
  const versions = hist?.versions ?? [];
  const at = pickN === null ? versions.length - 1 : versions.findIndex((v) => v.n === pickN);
  const shown = pickN === null ? file.id : (versions[at]?.attachment_id ?? file.id);
  const old = shown !== file.id;
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ['project-file', projectId, shown],
    queryFn: () => api<{ path: string; text: string | null; deck?: { title: string; slides: StudioSlide[] } }>(`/projects/${projectId}/files/${shown}/text`),
    enabled: !image,
    placeholderData: keepPreviousData, // a new version loads under the one shown: a deck stays on its slide (the body is keyed by path)
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [raw, setRaw] = useState(false); // a document edited as its Markdown text, not in the editor
  const [code, setCode] = useState(false); // a page: its source instead of the page
  const md = /\.(md|markdown)$/i.test(file.path) || (file.ai && WRITTEN.test(file.path));
  const doc = md && !/\.xlsx$/i.test(file.path); // a report, notes: edited where it is read, as in a word processor
  const runs = file.ai && PAGE.test(file.path);
  const html = runs && !code;
  const component = html && COMPONENT.test(file.path);
  const { data: built, error: buildError } = useQuery({
    queryKey: ['project-page', projectId, shown],
    queryFn: () => api<{ libs: string[]; script: string }>(`/projects/${projectId}/files/${shown}/page`),
    enabled: component,
    retry: false,
  });
  // never the version before while the new one loads: it would run again, throw its old errors and write its storage
  const pageHtml = !html ? null : component ? (built ? componentHtml(built) : null) : isPlaceholderData ? null : (data?.text ?? null);
  const bridge = useMemo(() => (runs ? pageBridge(projectId, file.id, file.path) : undefined), [runs, projectId, file.id, file.path]);
  const live = !old && draft === null;
  // the part of the preview the user selected, for "Edit with AI"
  const preview = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<{ text: string; section?: string } | null>(null);
  const pick = () => {
    const sel = getSelection();
    const text = sel?.toString().trim();
    const root = preview.current;
    if (!sel || !text || !root || !sel.rangeCount || !root.contains(sel.getRangeAt(0).commonAncestorContainer)) return setPicked(null);
    setPicked({ text: text.slice(0, 2000), section: sectionOf(root, sel.getRangeAt(0).startContainer) });
  };
  const editPicked = async () => {
    if (!picked || !onRevise) return;
    const instruction = (await ask({ title: 'Edit with AI', description: `What should change in the selected part? The rest of ${file.path} stays as it is.`, input: '', confirm: 'Send' }))?.trim();
    if (!instruction) return;
    const quote = picked.text.split('\n').map((l) => `> ${l}`).join('\n');
    setPicked(null);
    getSelection()?.removeAllRanges();
    await onRevise(`In ${file.path}${picked.section ? `, section "${picked.section}"` : ''}, change only this part:\n\n${quote}\n\n${instruction}`);
  };
  // errors the HTML page threw, for "Fix with AI"; a new version or another one shown starts clean
  const [pageErrors, setPageErrors] = useState<string[]>([]);
  useEffect(() => setPageErrors([]), [shown, code]);
  const onPageError = useRef((m: string) => setPageErrors((e) => (e.includes(m) || e.length >= MAX_ERRORS ? e : [...e, m]))).current;
  const errors = component && buildError ? [buildError.message] : pageErrors;
  const fix = async () => {
    if (!onRevise) return;
    setPageErrors([]);
    await onRevise(`${file.path} shows ${errors.length > 1 ? 'these errors' : 'this error'} when it runs:\n\n${errors.map((e) => `- ${e}`).join('\n')}\n\nFind the cause and fix it.`);
  };
  const step = (d: number) => versions[at + d] && setPickN(at + d === versions.length - 1 ? null : versions[at + d].n);
  const save = async () => {
    if (draft === null) return;
    setSaving(true);
    const ok = await saveProjectFile(projectId, file.id, draft);
    setSaving(false);
    if (ok) setDraft(null);
  };
  const revise =
    onRevise && !old
      ? async (slide: number, instruction: string) => {
          const title = data?.deck?.slides[slide]?.title.replace(/\s*\(\d+\/\d+\)$/, ''); // a long list is split over "Title (1/2)", "Title (2/2)"
          await onRevise(`In ${file.path}, change the slide "${title}" only (project_edit_file): ${instruction}`);
        }
      : undefined;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" asChild>
          <a href={`/api/projects/${projectId}/files/${shown}/download`} download onClick={(e) => file.ai && askRunnable(e, file.path, 'Read it below before running it')}>
            <Download /> Download
          </a>
        </Button>
        {file.ai && !old && draft === null && (
          <Button
            variant="outline"
            size="sm"
            title="The AI then gets its whole text in every chat, like your other sources"
            onClick={async () => (await fileToSource(projectId, file.id)) && onGone()}
          >
            <FileInput /> Use as a source
          </Button>
        )}
        {file.ai && !old && !image && data?.text != null && draft === null && (
          <Button variant="outline" size="sm" onClick={() => (setRaw(!doc || RAW_ONLY.test(data.text!)), setDraft(data.text))} title={doc ? 'Edit it here, as in a word processor (or its Markdown); saving makes a new version' : WRITTEN.test(file.path) || data.deck ? 'Edit the Markdown the file is built from; saving builds it again as a new version' : 'Saving makes a new version'}>
            <Pencil /> Edit
          </Button>
        )}
        {file.exports.length > 0 && draft === null && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                Export <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {file.exports.map((f) => (
                <DropdownMenuItem key={f} asChild>
                  <a href={`/api/projects/${projectId}/files/${shown}/export/${f}`} download>
                    {EXPORT_LABEL[f] ?? f}
                  </a>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {runs && draft === null && (
          <Button variant="outline" size="sm" onClick={() => setCode(!code)} aria-pressed={code}>
            {code ? <Eye /> : <Code2 />} {code ? 'Page' : 'Code'}
          </Button>
        )}
        <span className="flex-1" />
        {versions.length > 1 && draft === null && (
          <div className="flex items-center gap-1 text-sm">
            {live && (
              <Button
                variant="ghost"
                size="sm"
                title={`Put back version ${versions.at(-2)!.n}, as it was before the last change (saved as a new version)`}
                onClick={async () => (await restoreFileVersion(projectId, file.id, versions.at(-2)!.n)) && toast.success('Last change undone')}
              >
                <Undo2 /> Undo
              </Button>
            )}
            {old && (
              <Button size="sm" onClick={async () => (await restoreFileVersion(projectId, file.id, versions[at].n)) && toast.success(`Version ${versions[at].n} restored as the latest`)}>
                <RotateCcw /> Restore
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" onClick={() => step(-1)} disabled={at <= 0} aria-label="Earlier version" title="Earlier version">
              <ChevronLeft />
            </Button>
            <span className="min-w-16 text-center tabular-nums" title={at >= 0 ? new Date(versions[at].created_at).toLocaleString() : undefined}>
              v{versions[at]?.n ?? '?'} / {versions.at(-1)!.n}
            </span>
            <Button variant="ghost" size="icon-sm" onClick={() => step(1)} disabled={at < 0 || at >= versions.length - 1} aria-label="Later version" title="Later version">
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      {old && <p className="text-xs text-muted-foreground">An earlier version. Restore makes it the latest; the versions after it stay.</p>}
      {live && onRevise && picked && (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-2 py-1.5 text-xs">
          <span className="min-w-0 flex-1 truncate text-muted-foreground" title={picked.text}>
            Selected{picked.section ? ` in "${picked.section}"` : ''}: “{picked.text}”
          </span>
          <Button size="sm" onClick={() => void editPicked()}>
            <WandSparkles /> Edit with AI
          </Button>
        </div>
      )}
      {html && errors.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-xs">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1 space-y-0.5">
            {errors.map((e) => (
              <p key={e} className="break-words">
                {e}
              </p>
            ))}
          </div>
          {live && onRevise && (
            <Button size="sm" variant="outline" onClick={() => void fix()} title="Send the error to the chat; the AI finds the cause and saves a fixed version">
              <WandSparkles /> Fix with AI
            </Button>
          )}
        </div>
      )}
      <div ref={preview} data-selectable onMouseUp={live && onRevise ? pick : undefined} onKeyUp={live && onRevise ? pick : undefined} className="min-h-0 flex-1 overflow-y-auto">
        {draft !== null ? (
          <div className="flex h-full flex-col gap-2">
            {raw ? (
              <Textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500_000} className="min-h-80 flex-1 font-mono text-xs" aria-label={`Edit ${file.path}`} />
            ) : (
              <div className="flex min-h-80 flex-1 flex-col rounded-md border px-4 py-3">
                <NoteDraft value={draft} onChange={setDraft} onImage={(f) => addProjectImage(projectId, f)} />
              </div>
            )}
            <div className="flex justify-end gap-2">
              {doc && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mr-auto"
                  onClick={() => setRaw(!raw)}
                  disabled={raw && RAW_ONLY.test(draft)}
                  title={raw ? (RAW_ONLY.test(draft) ? 'It has maths, HTML or footnotes, which the editor would change' : 'Edit it as in a word processor') : 'Edit the Markdown text it is saved as'}
                >
                  {raw ? <Type /> : <FileCode2 />} {raw ? 'Editor' : 'Markdown'}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setDraft(null)} disabled={saving}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => void save()} disabled={saving || draft === data?.text}>
                {saving ? <Spinner kind="busy" className="h-4 w-6" /> : null} Save as a new version
              </Button>
            </div>
          </div>
        ) : image ? (
          <img src={`/api/uploads/${file.id}`} alt={file.path} className="mx-auto max-h-[70vh] max-w-full rounded-lg border object-contain" />
        ) : error ? (
          <p className="text-sm text-muted-foreground">{error.message}</p>
        ) : !data ? (
          <Spinner className="mx-auto size-5 text-muted-foreground" />
        ) : data.deck ? (
          <SlideDeck deck={data.deck} onRevise={revise} />
        ) : html ? (
          pageHtml === null ? (
            !buildError && <Spinner className="mx-auto size-5 text-muted-foreground" />
          ) : (
            <PageFrame key={shown} html={pageHtml} title={file.path} onError={onPageError} bridge={bridge} />
          )
        ) : file.ai && /\.xlsx$/i.test(file.path) ? (
          <Sheets key={shown} text={data.text ?? ''} />
        ) : md ? (
          <MarkdownFile text={data.text ?? ''} />
        ) : (
          <Markdown text={asCode(file.path, data.text ?? '')} />
        )}
      </div>
    </>
  );
}
