import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useState, type MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Code2, Download, Eye, FileInput, Pencil, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { fileToSource, restoreFileVersion, saveProjectFile } from '@/state/projects.ts';
import type { ProjectView, StudioSlide } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import Markdown, { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { SlideDeck } from '@/components/notebooks/SlideDeck.tsx';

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

// Word, Excel and PDF files the AI wrote are previewed as the Markdown they were built from (its PowerPoint files: as slides).
const WRITTEN = /\.(docx|xlsx|pdf)$/i;

export const fileNote = (file: ProjectFile) =>
  !file.ai
    ? 'A source of this Trev.'
    : /\.(docx|xlsx|pptx|pdf)$/i.test(file.path)
      ? 'Created by the AI. Below is a preview of what it wrote; download the real file.'
      : /\.html?$/i.test(file.path)
        ? 'Created by the AI. The page runs here in a sandbox, with no network and no access to the app.'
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

// An HTML file the AI wrote runs here only in a sandbox: scripts on, but an origin of its own (no cookies, no app API,
// no parent page), no popups, forms or top navigation, and no network (the CSP: inline code and data: URLs only). The
// csp attribute makes the browser refuse any page the frame navigates to that does not take the same policy.
const HTML_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:";
const withCsp = (html: string) => {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">`;
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '';
  return doctype + meta + html.slice(doctype.length); // first in the document, before any script it holds
};
export function HtmlPreview({ html, title }: { html: string; title: string }) {
  return <iframe sandbox="allow-scripts" srcDoc={withCsp(html)} {...({ csp: HTML_CSP } as object)} referrerPolicy="no-referrer" title={title} className="h-[70vh] w-full rounded-lg border bg-white" />;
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
// (the Markdown of an Office file) can be edited by hand, saved as a new version.
export function FileBody({ projectId, file, onGone, onRevise }: { projectId: string; file: ProjectFile; onGone: () => void; onRevise?: (message: string) => Promise<void> }) {
  const image = file.mime.startsWith('image/'); // shown as the picture (as in the chat), not as its text
  const [shown, setShown] = useState(file.id); // the version on screen
  useEffect(() => setShown(file.id), [file.id]);
  const old = shown !== file.id;
  const { data: hist } = useQuery({
    queryKey: ['project-file-versions', projectId, file.id],
    queryFn: () => api<Versions>(`/projects/${projectId}/files/${file.id}/versions`),
    enabled: file.ai && !image,
  });
  const { data, error } = useQuery({
    queryKey: ['project-file', projectId, shown],
    queryFn: () => api<{ path: string; text: string | null; deck?: { title: string; slides: StudioSlide[] } }>(`/projects/${projectId}/files/${shown}/text`),
    enabled: !image,
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [code, setCode] = useState(false); // an HTML file: its source instead of the page
  const md = /\.(md|markdown)$/i.test(file.path) || (file.ai && WRITTEN.test(file.path));
  const html = file.ai && /\.html?$/i.test(file.path) && !code;
  const versions = hist?.versions ?? [];
  const at = versions.findIndex((v) => v.attachment_id === shown);
  const step = (d: number) => versions[at + d] && setShown(versions[at + d].attachment_id);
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
          <Button variant="outline" size="sm" onClick={() => setDraft(data.text)} title={WRITTEN.test(file.path) || data.deck ? 'Edit the Markdown the file is built from; saving builds it again as a new version' : 'Saving makes a new version'}>
            <Pencil /> Edit
          </Button>
        )}
        {file.ai && /\.html?$/i.test(file.path) && draft === null && (
          <Button variant="outline" size="sm" onClick={() => setCode(!code)} aria-pressed={code}>
            {code ? <Eye /> : <Code2 />} {code ? 'Page' : 'Code'}
          </Button>
        )}
        <span className="flex-1" />
        {versions.length > 1 && draft === null && (
          <div className="flex items-center gap-1 text-sm">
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
      <div className="min-h-0 flex-1 overflow-y-auto">
        {draft !== null ? (
          <div className="flex h-full flex-col gap-2">
            <Textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500_000} className="min-h-80 flex-1 font-mono text-xs" aria-label={`Edit ${file.path}`} />
            <div className="flex justify-end gap-2">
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
          <SlideDeck key={shown} deck={data.deck} onRevise={revise} />
        ) : html ? (
          <HtmlPreview html={data.text ?? ''} title={file.path} />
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
