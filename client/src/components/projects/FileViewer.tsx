import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Code2, Download, Eye, FileCode2, FileInput, Info, Maximize2, MessageSquare, MoreHorizontal, Pencil, RotateCcw, Sparkles, TriangleAlert, Type, Undo2, WandSparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { projectQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { cn } from '@/lib/utils';
import { choiceTarget } from '@/components/models/ModelPicker.tsx';
import { ocrModelQuery } from '@/components/models/OcrModelPanel.tsx';
import { AUTO } from '@/state/models.ts';
import { confirmCloudSend, useCloudBlock, useDestination } from '@/state/privacy.ts';
import { addProjectImage, fileToSource, restoreFileVersion, saveProjectFile } from '@/state/projects.ts';
import { guard, showError, useStore } from '@/state/store.ts';
import type { ProjectView, Provider, StudioSlide } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import Markdown, { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import NoteDraft from '@/components/notebooks/NoteDraft.tsx';
import { SlideDeck } from '@/components/notebooks/SlideDeck.tsx';
import { PageFrame, componentHtml, pageBridge } from '@/components/projects/PageFrame.tsx';
import RichDeckViewer from '@/components/projects/RichDeckViewer.tsx';
import DeckEditor from '@/components/projects/DeckEditor.tsx';
import SheetGrid from '@/components/projects/SheetGrid.tsx';
import { isRichDeckPath } from '@/lib/rich-deck.ts';
import { parseSheets } from '@/lib/sheet.ts';
import { downloadUrl } from '@/lib/download.ts';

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
  void downloadUrl(href, name);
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
    : file.mime.startsWith('video/')
      ? 'A video the AI made in this Trev.'
      : isRichDeckPath(file.path)
      ? 'Custom HTML slide deck (16:9 sandbox). Double-click text on any slide to edit, or export to PDF / PowerPoint.'
      : /\.(docx|xlsx|pptx|pdf)$/i.test(file.path)
        ? 'Artifact in this Trev. Preview below, edit directly, or download the built file.'
        : PAGE.test(file.path)
          ? 'Interactive artifact running in a sandbox: no network, no access to the app; may keep its own data or call allowed tools.'
          : 'Editable artifact in this Trev.';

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
const EXPORT_LABEL: Record<string, string> = { docx: 'Word (.docx)', pptx: 'PowerPoint (.pptx)', pdf: 'PDF', md: 'Markdown (.md)' };

// The heading the selection is under in a rendered Markdown preview, the nearest one ("### " too: project_edit_file
// finds a section at any level below "# "): the section the AI should change.
function sectionOf(root: HTMLElement, node: Node) {
  const heads = [...root.querySelectorAll('h2, h3, h4, h5, h6')].filter((h) => h.contains(node) || h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
  return heads.at(-1)?.textContent?.trim() || undefined;
}

export interface FileChrome {
  onBack?: () => void;
  backLabel?: string;
  onClose?: () => void;
  full?: boolean;
  onToggleFull?: () => void;
  toggleLabel?: string;
  extraMenu?: ReactNode;
  insetLeft?: boolean;
}

// A project file's buttons and content, in the dialog above (no chrome) or in the single-row workspace bar (chrome).
export function FileBody({ projectId, file, onGone, onRevise, chrome, initialSlide, onSlideChange }: { projectId: string; file: ProjectFile; onGone: () => void; onRevise?: (message: string) => Promise<void>; chrome?: FileChrome; initialSlide?: number; onSlideChange?: (index: number) => void }) {
  const image = file.mime.startsWith('image/') || file.mime.startsWith('video/'); // shown as the picture or played (as in the chat), not as its text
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
  const [discardKey, setDiscardKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [raw, setRaw] = useState(false); // a document edited as its Markdown text, not in the editor
  const [ocrStarting, setOcrStarting] = useState(false);
  const model = useStore((s) => s.model);
  const providerId = useStore((s) => s.providerId);
  const { provider, blocked } = useDestination(projectId);
  const cloudRule = useCloudBlock(projectId);
  const { data: ocrRole } = useQuery(ocrModelQuery);
  const { data: providers = [] } = useQuery(providersQuery);
  const ocrVision = !file.ai ? file.ocr?.vision : undefined;
  const ocrLow = !file.ai && file.ocr?.status === 'done' ? file.ocr.low : 0;
  useEffect(() => {
    if (!file.ai && file.ocr) void queryClient.invalidateQueries({ queryKey: ['project-file', projectId, shown] });
  }, [file.ai, file.ocr, file.tokens, ocrVision?.status, projectId, shown]);
  const roleChoice = ocrRole?.choice ?? null;
  const roleTarget = roleChoice ? choiceTarget(roleChoice, providers) : null;
  const roleProvider: Provider | undefined = roleChoice
    ? (providers.find((p) => p.id === roleChoice.providerId) ??
      (roleTarget
        ? { id: roleChoice.providerId, name: roleTarget.name, kind: 'openai', base_url: '', hasKey: true, location: roleTarget.location, category: roleTarget.location === 'local' ? 'local' : 'cloud', icon: '' }
        : undefined))
    : undefined;
  const rereadVision = async () => {
    if (roleChoice) {
      if (roleTarget?.location === 'cloud' && cloudRule) return showError(`${cloudRule}: ${roleTarget.name} is a cloud provider.`);
      if (!(await confirmCloudSend(roleProvider, 1, projectId))) return;
    } else {
      if (!model || model === AUTO) return showError('Pick a vision model in the chat box (or set one under Models → Roles → Vision OCR).');
      if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
      if (!(await confirmCloudSend(provider, 1, projectId))) return;
    }
    setOcrStarting(true);
    try {
      const r = await guard(() => api(`/uploads/${file.id}/ocr-vision`, 'POST', roleChoice ? {} : { providerId, model }));
      if (r) void queryClient.invalidateQueries({ queryKey: projectQuery(projectId).queryKey });
    } finally {
      setOcrStarting(false);
    }
  };
  const [code, setCode] = useState(false); // a page: its source instead of the page
  useEffect(() => {
    setDraft(null);
    setRaw(false);
    setPicked(null);
  }, [shown]);
  const md = /\.(md|markdown)$/i.test(file.path) || (file.ai && WRITTEN.test(file.path));
  const sheet = file.ai && /\.xlsx$/i.test(file.path); // a spreadsheet: its cells edited in a grid (SheetGrid.tsx)
  const doc = md && !sheet; // a report, notes: edited where it is read, as in a word processor
  const deck = file.ai && /\.pptx$/i.test(file.path); // its slides edited as cards (DeckEditor.tsx)
  const richDeck = file.ai && isRichDeckPath(file.path);
  const runs = file.ai && !richDeck && PAGE.test(file.path);
  const html = (runs || richDeck) && !code;
  const component = runs && !code && COMPONENT.test(file.path);
  const { data: built, error: buildError } = useQuery({
    queryKey: ['project-page', projectId, shown],
    queryFn: () => api<{ libs: string[]; script: string }>(`/projects/${projectId}/files/${shown}/page`),
    enabled: component,
    retry: false,
  });
  // never the version before while the new one loads: it would run again, throw its old errors and write its storage
  const pageHtml = !html ? null : component ? (built ? componentHtml(built) : null) : isPlaceholderData ? null : (data?.text ?? null);
  const bridge = useMemo(() => (runs ? pageBridge(projectId, file.id, file.path) : undefined), [runs, projectId, file.id, file.path]);
  const directDoc = !!chrome && !old && doc && data?.text != null && !RAW_ONLY.test(data.text);
  const directSheet = !!chrome && !old && sheet && data?.text != null && parseSheets(data.text).length > 0;
  const directRichDeck = !!chrome && !old && richDeck && !code && data?.text != null;
  const directEdit = directDoc || directSheet || directRichDeck;
  const showEditor = draft !== null || directEdit;
  const dirty = draft !== null && draft !== data?.text;
  const editingText = draft ?? data?.text ?? '';
  const live = !old && (directEdit ? !raw : draft === null);
  // the part of the preview the user selected, for floating "Edit with AI"
  const preview = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<{ text: string; section?: string; top: number; left: number } | null>(null);
  const pick = () => {
    const sel = getSelection();
    const text = sel?.toString().trim();
    const root = preview.current;
    if (!sel || !text || !root || !sel.rangeCount || !root.contains(sel.getRangeAt(0).commonAncestorContainer)) return setPicked(null);
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) return setPicked(null);
    const left = typeof window === 'undefined' ? 200 : Math.min(Math.max(rect.left + rect.width / 2, 150), window.innerWidth - 150);
    const top = rect.top < 84 ? rect.bottom + 8 : rect.top - 42;
    setPicked({ text: text.slice(0, 2000), section: sectionOf(root, sel.getRangeAt(0).startContainer), top, left });
  };
  const editPicked = async (target?: { text: string; section?: string }) => {
    const sel = target ?? picked;
    if (!sel || !onRevise) return;
    const instruction = (await ask({ title: 'Edit with AI', description: `What should change in the selected part? The rest of ${file.path} stays as it is.`, input: '', confirm: 'Send' }))?.trim();
    if (!instruction) return;
    if (dirty && draft !== null) {
      setSaving(true);
      const ok = await saveProjectFile(projectId, file.id, draft);
      setSaving(false);
      if (!ok) return;
      setDraft(null);
      setRaw(false);
    }
    const quote = sel.text.split('\n').map((l) => `> ${l}`).join('\n');
    setPicked(null);
    getSelection()?.removeAllRanges();
    await onRevise(`In ${file.path}${sel.section ? `, section "${sel.section}"` : ''}, change only this part:\n\n${quote}\n\n${instruction}`);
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
    if (ok) {
      setDraft(null);
      setRaw(false);
    }
  };
  useEffect(() => {
    if (!chrome) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && dirty && !saving) {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const discard = () => {
    setDraft(null);
    setRaw(false);
    if (directEdit) setDiscardKey((k) => k + 1);
  };
  const toggleRaw = () => {
    if (draft === null && data?.text != null) setDraft(data.text);
    setRaw((r) => !r);
  };
  const revise =
    onRevise && !old
      ? async (slide: number, instruction: string) => {
          const title = data?.deck?.slides[slide]?.title.replace(/\s*\(\d+\/\d+\)$/, ''); // a long list is split over "Title (1/2)", "Title (2/2)"
          await onRevise(`In ${file.path}, change the slide "${title}" only (project_edit_file): ${instruction}`);
        }
      : undefined;
  const reviseRichSlide =
    onRevise && !old
      ? async (slideIndex: number, slideTitle: string, instruction: string) => {
          if (dirty && draft !== null) {
            setSaving(true);
            const ok = await saveProjectFile(projectId, file.id, draft);
            setSaving(false);
            if (!ok) return;
            setDraft(null);
            setRaw(false);
          }
          await onRevise(`In ${file.path}, update ONLY slide ${slideIndex + 1} ("${slideTitle}") using project_replace (keep all other slides and the shared <style> untouched): ${instruction}`);
        }
      : undefined;
  const startEdit = () => {
    if (!data?.text && data?.text !== '') return;
    setRaw(sheet ? !parseSheets(data.text).length : data.deck ? false : !doc || RAW_ONLY.test(data.text));
    setDraft(data.text);
  };
  const canEdit = file.ai && !old && !image && data?.text != null;
  const fullBleed = !!chrome && ((html && !showEditor) || (directRichDeck && !raw));
  const paddedTool = !!chrome && !showEditor ? !!data?.deck : (showEditor && (sheet || deck) && !raw);
  const proseLayout = !!chrome && !fullBleed && !paddedTool && !(showEditor && raw);
  const versionLabel = versions.length > 1 ? `v${versions[at]?.n ?? '?'} / ${versions.at(-1)!.n}` : '';
  const hasMoreMenu = !!(chrome && (((runs || richDeck) && canEdit) || (file.ai && !old) || chrome.extraMenu));

  const body = (
    <>
      {old && (
        <div className={cn('flex items-center justify-between gap-2 text-xs text-muted-foreground', chrome && 'border-b bg-muted/30 px-4 py-1.5')}>
          <span>An earlier version. Restore makes it the latest; the versions after it stay.</span>
          {chrome && (
            <Button size="sm" className="h-6 px-2 text-xs" onClick={async () => (await restoreFileVersion(projectId, file.id, versions[at].n)) && toast.success(`Version ${versions[at].n} restored as the latest`)}>
              <RotateCcw /> Restore
            </Button>
          )}
        </div>
      )}
      {live && onRevise && picked && !directDoc && (
        <div
          style={chrome ? { top: picked.top, left: picked.left } : undefined}
          className={cn(
            'flex items-center gap-1.5 border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-lg',
            chrome ? 'fixed z-40 max-w-[340px] -translate-x-1/2 rounded-lg' : 'rounded-lg bg-muted/40 shadow-none',
          )}
        >
          <span className="min-w-0 flex-1 truncate text-muted-foreground" title={picked.text}>
            {picked.section ? <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">{picked.section}</span> : `“${picked.text}”`}
          </span>
          <Button size="sm" className="h-6 shrink-0 gap-1 px-2 text-xs" onMouseDown={(e) => e.preventDefault()} onClick={() => void editPicked()}>
            <WandSparkles className="size-3" /> Edit with AI
          </Button>
        </div>
      )}
      {html && errors.length > 0 && (
        <div className={cn('flex items-start gap-2 border border-destructive/40 bg-destructive/5 px-3 py-1.5 text-xs', chrome ? 'border-x-0 border-t-0' : 'rounded-lg')}>
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1 space-y-0.5">
            {errors.map((e) => (
              <p key={e} className="break-words">
                {e}
              </p>
            ))}
          </div>
          {live && onRevise && (
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => void fix()} title="Send the error to the chat; the AI finds the cause and saves a fixed version">
              <WandSparkles /> Fix with AI
            </Button>
          )}
        </div>
      )}
      {!file.ai && (ocrVision?.status === 'running' ? (
        <div className={cn('flex items-center gap-2 border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400', chrome ? 'border-x-0 border-t-0' : 'rounded-lg')}>
          <Spinner kind="make" className="size-3.5 shrink-0" />
          <span>Re-reading poor pages with vision ({ocrVision.done}/{ocrVision.total})…</span>
        </div>
      ) : (ocrLow > 0 || ocrVision?.status === 'error') && (
        <div className={cn('flex flex-wrap items-center gap-2 border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400', chrome ? 'border-x-0 border-t-0' : 'rounded-lg')}>
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {ocrVision?.status === 'error'
              ? `Vision OCR failed: ${ocrVision.error}`
              : `${ocrLow} ${ocrLow === 1 ? 'page had' : 'pages had'} low OCR confidence.`}
          </span>
          {ocrLow > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              disabled={ocrStarting}
              title={roleChoice ? `Re-read with ${roleChoice.model}` : 'Re-read using the active chat model'}
              onClick={() => void rereadVision()}
            >
              <Sparkles className="size-3.5" /> Re-read with vision
            </Button>
          )}
        </div>
      ))}
      <div
        ref={preview}
        data-selectable
        onScroll={() => picked && setPicked(null)}
        onMouseUp={live && onRevise && !directDoc && !directRichDeck ? pick : undefined}
        onKeyUp={live && onRevise && !directDoc && !directRichDeck ? pick : undefined}
        className={cn('min-h-0 flex-1', fullBleed ? 'flex flex-col overflow-hidden p-0' : 'overflow-y-auto', paddedTool && 'flex flex-col p-3', chrome && showEditor && raw && 'flex flex-col p-3')}
      >
        {showEditor ? (
          <div className={cn('flex flex-col gap-2', chrome ? (proseLayout ? 'mx-auto min-h-full w-full max-w-3xl px-6 py-5' : 'min-h-0 flex-1') : 'h-full')}>
            {raw ? (
              <Textarea autoFocus value={editingText} onChange={(e) => setDraft(e.target.value)} maxLength={500_000} className="min-h-80 flex-1 resize-none font-mono text-xs" aria-label={`Edit ${file.path}`} />
            ) : sheet ? (
              <SheetGrid key={`${shown}:${discardKey}`} text={editingText} onChange={setDraft} />
            ) : deck ? (
              <DeckEditor text={editingText} onChange={setDraft} />
            ) : richDeck ? (
              isPlaceholderData && !draft ? (
                <div className="p-8">
                  <Spinner className="mx-auto size-5 text-muted-foreground" />
                </div>
              ) : (
                <RichDeckViewer key={`${shown}:${discardKey}`} html={editingText} title={file.path} editable initialSlide={initialSlide} onSlideChange={onSlideChange} onChange={setDraft} onRevise={reviseRichSlide} onError={onPageError} />
              )
            ) : (
              <div className={cn('flex min-h-80 flex-1 flex-col', !chrome && 'rounded-md border px-4 py-3')}>
                <NoteDraft
                  key={`${shown}:${discardKey}`}
                  value={editingText}
                  onChange={setDraft}
                  onImage={(f) => addProjectImage(projectId, f)}
                  onEditWithAi={chrome && live && onRevise ? (p) => void editPicked(p) : undefined}
                />
              </div>
            )}
            {!chrome && (
              <div className="flex justify-end gap-2">
                {(doc || sheet || deck) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mr-auto"
                    onClick={toggleRaw}
                    disabled={raw && (sheet ? !parseSheets(editingText).length : deck ? false : RAW_ONLY.test(editingText))}
                    title={raw ? (sheet ? 'Edit its cells' : deck ? 'Edit its slides' : RAW_ONLY.test(editingText) ? 'It has maths, HTML or footnotes, which the editor would change' : 'Edit it as in a word processor') : 'Edit the Markdown text it is saved as'}
                  >
                    {raw ? <Type /> : <FileCode2 />} {raw ? (sheet ? 'Cells' : deck ? 'Slides' : 'Editor') : 'Markdown'}
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={discard} disabled={saving}>
                  Cancel
                </Button>
                <Button size="sm" onClick={() => void save()} disabled={saving || !dirty}>
                  {saving ? <Spinner kind="busy" className="h-4 w-6" /> : null} Save as a new version
                </Button>
              </div>
            )}
          </div>
        ) : image ? (
          <div className={cn(chrome && 'mx-auto flex max-w-4xl justify-center p-6')}>
            {file.mime.startsWith('video/') ? (
              <video src={`/api/uploads/${file.id}`} controls autoPlay className="mx-auto max-h-[75vh] max-w-full rounded-lg border" />
            ) : (
              <img src={`/api/uploads/${file.id}`} alt={file.path} className="mx-auto max-h-[75vh] max-w-full rounded-lg border object-contain" />
            )}
          </div>
        ) : error ? (
          <p className={cn('text-sm text-muted-foreground', chrome && 'p-6')}>{error.message}</p>
        ) : !data ? (
          <div className={cn(chrome && 'p-8')}>
            <Spinner className="mx-auto size-5 text-muted-foreground" />
          </div>
        ) : data.deck ? (
          <SlideDeck deck={data.deck} onRevise={revise} />
        ) : richDeck && !code ? (
          <RichDeckViewer key={shown} html={data.text ?? ''} title={file.path} initialSlide={initialSlide} onSlideChange={onSlideChange} onError={onPageError} />
        ) : html ? (
          pageHtml === null ? (
            !buildError && (
              <div className={cn(chrome && 'p-8')}>
                <Spinner className="mx-auto size-5 text-muted-foreground" />
              </div>
            )
          ) : (
            <PageFrame key={shown} html={pageHtml} title={file.path} onError={onPageError} bridge={bridge} full={!!chrome} />
          )
        ) : sheet ? (
          <SheetGrid key={shown} text={data.text ?? ''} />
        ) : md ? (
          chrome ? (
            <div className="mx-auto w-full max-w-3xl px-6 py-5">
              <Markdown text={data.text ?? ''} />
            </div>
          ) : (
            <MarkdownFile text={data.text ?? ''} />
          )
        ) : (
          <div className={cn(proseLayout && 'mx-auto w-full max-w-3xl px-6 py-5')}>
            <Markdown text={asCode(file.path, data.text ?? '')} />
          </div>
        )}
      </div>
    </>
  );

  if (chrome) {
    const showSaveControls = draft !== null && (!directEdit || dirty);
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className={cn('flex h-11 shrink-0 items-center gap-1.5 border-b bg-background px-2.5', chrome.insetLeft && 'pl-12')}>
          {chrome.onBack && (
            <Button variant="ghost" size="icon-sm" className="size-7 shrink-0" onClick={chrome.onBack} aria-label={chrome.backLabel ?? 'Back to files'} title={chrome.backLabel ?? 'Back to files'}>
              <ArrowLeft />
            </Button>
          )}
          <span className="min-w-0 truncate text-sm font-medium" title={file.path}>
            {file.path}
          </span>
          <span title={fileNote(file)} className="shrink-0 text-muted-foreground hover:text-foreground">
            <Info className="size-3.5" />
          </span>
          {versions.length > 1 && !showSaveControls && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-6 shrink-0 gap-1 rounded-full bg-muted/60 px-2 text-xs tabular-nums hover:bg-muted" title="Version history">
                  {versionLabel} <ChevronDown className="size-3 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {!old && (
                  <DropdownMenuItem
                    onSelect={async () => (await restoreFileVersion(projectId, file.id, versions.at(-2)!.n)) && toast.success('Last change undone')}
                  >
                    <Undo2 /> Undo last change
                  </DropdownMenuItem>
                )}
                {old && (
                  <DropdownMenuItem
                    onSelect={async () => (await restoreFileVersion(projectId, file.id, versions[at].n)) && toast.success(`Version ${versions[at].n} restored as the latest`)}
                  >
                    <RotateCcw /> Restore v{versions[at].n} as latest
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {[...versions].reverse().map((v) => {
                  const selected = v.n === versions[at]?.n;
                  const latest = v.n === versions.at(-1)?.n;
                  return (
                    <DropdownMenuItem key={v.n} onSelect={() => setPickN(latest ? null : v.n)}>
                      <Check className={cn('size-3.5', !selected && 'invisible')} />
                      <span className="tabular-nums">v{v.n}{latest ? ' (latest)' : ''}</span>
                      <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{new Date(v.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="flex-1" />
          <div className="flex shrink-0 items-center gap-1">
            {showEditor && (doc || sheet || deck) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={toggleRaw}
                disabled={raw && (sheet ? !parseSheets(editingText).length : deck ? false : RAW_ONLY.test(editingText))}
                title={raw ? (sheet ? 'Edit its cells' : deck ? 'Edit its slides' : RAW_ONLY.test(editingText) ? 'It has maths, HTML or footnotes, which the editor would change' : 'Edit it as in a word processor') : 'Edit the Markdown text it is saved as'}
              >
                {raw ? <Type /> : <FileCode2 />} {raw ? (sheet ? 'Cells' : deck ? 'Slides' : 'Editor') : 'Markdown'}
              </Button>
            )}
            {showSaveControls ? (
              <>
                <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs" onClick={discard} disabled={saving}>
                  {directEdit ? 'Discard' : 'Cancel'}
                </Button>
                <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => void save()} disabled={saving || !dirty} title="Save as a new version (Ctrl+S)">
                  {saving ? <Spinner kind="busy" className="h-3.5 w-5" /> : null} Save
                </Button>
              </>
            ) : (
              <>
                {runs || richDeck ? (
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setCode(!code)} aria-pressed={code}>
                    {code ? <Eye /> : <Code2 />} {code ? (richDeck ? 'Slides' : 'Page') : 'Code'}
                  </Button>
                ) : (
                  canEdit && !directEdit && (
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={startEdit} title={doc ? 'Edit Markdown' : sheet ? 'Edit Markdown' : data?.deck ? 'Edit slides' : 'Edit text'}>
                      <Pencil /> Edit
                    </Button>
                  )
                )}
                {file.exports.length > 0 ? (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
                        <Download /> Export <ChevronDown className="size-3 opacity-70" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <a href={`/api/projects/${projectId}/files/${shown}/download`} download={file.path.split('/').pop() || 'file'} onClick={(e) => file.ai && askRunnable(e, file.path, 'Read it below before running it')}>
                          <Download /> Download original
                        </a>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {file.exports.map((f) => (
                        <DropdownMenuItem key={f} asChild>
                          <a href={`/api/projects/${projectId}/files/${shown}/export/${f}`} download={`${(file.path.split('/').pop() || 'file').replace(/\.[^.]+$/, '')}.${f}`}>
                            {EXPORT_LABEL[f] ?? f}
                          </a>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" asChild>
                    <a href={`/api/projects/${projectId}/files/${shown}/download`} download={file.path.split('/').pop() || 'file'} onClick={(e) => file.ai && askRunnable(e, file.path, 'Read it below before running it')}>
                      <Download /> Download
                    </a>
                  </Button>
                )}
                {hasMoreMenu && (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" className="size-7" aria-label="Artifact options" title="More options">
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {(runs || richDeck) && canEdit && (
                        <DropdownMenuItem onSelect={startEdit}>
                          <Pencil /> Edit source
                        </DropdownMenuItem>
                      )}
                      {file.ai && !old && !file.mime.startsWith('video/') && (
                        <DropdownMenuItem onSelect={async () => (await fileToSource(projectId, file.id)) && onGone()}>
                          <FileInput /> Use as a source
                        </DropdownMenuItem>
                      )}
                      {chrome.extraMenu}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                {chrome.onToggleFull && (
                  chrome.full ? (
                    <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={chrome.onToggleFull} title={chrome.toggleLabel ?? 'Open chat'}>
                      <MessageSquare className="size-3.5" /> Open chat
                    </Button>
                  ) : (
                    <Button variant="ghost" size="icon-sm" className="size-7" onClick={chrome.onToggleFull} aria-label="Full screen artifact" title={chrome.toggleLabel ?? 'Full screen artifact (Ctrl+Shift+\\)'}>
                      <Maximize2 />
                    </Button>
                  )
                )}
                {chrome.onClose && (
                  <Button variant="ghost" size="icon-sm" className="size-7" onClick={chrome.onClose} aria-label="Close artifact" title="Close">
                    <X />
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
        {body}
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" asChild>
          <a href={`/api/projects/${projectId}/files/${shown}/download`} download={file.path.split('/').pop() || 'file'} onClick={(e) => file.ai && askRunnable(e, file.path, 'Read it below before running it')}>
            <Download /> Download
          </a>
        </Button>
        {file.ai && !old && draft === null && !file.mime.startsWith('video/') && ( // a model reads no video
          <Button
            variant="outline"
            size="sm"
            title="The AI then gets its whole text in every chat, like your other sources"
            onClick={async () => (await fileToSource(projectId, file.id)) && onGone()}
          >
            <FileInput /> Use as a source
          </Button>
        )}
        {canEdit && draft === null && (
          <Button variant="outline" size="sm" onClick={startEdit} title={doc ? 'Edit it here, as in a word processor (or its Markdown); saving makes a new version' : sheet ? 'Edit its cells here (or its Markdown); saving builds it again as a new version' : data?.deck ? 'Edit its slides here: text, order, copy, delete (or its Markdown); saving builds it again as a new version' : WRITTEN.test(file.path) || data?.deck ? 'Edit the Markdown the file is built from; saving builds it again as a new version' : 'Saving makes a new version'}>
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
                  <a href={`/api/projects/${projectId}/files/${shown}/export/${f}`} download={`${(file.path.split('/').pop() || 'file').replace(/\.[^.]+$/, '')}.${f}`}>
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
      {body}
    </>
  );
}
