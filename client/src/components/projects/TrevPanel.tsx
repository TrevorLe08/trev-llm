import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Files, Info, Maximize2, MessageSquare, NotebookPen, X } from 'lucide-react';
import { projectQuery } from '@/api/queries.ts';
import { cn } from '@/lib/utils';
import { updateProject } from '@/state/projects.ts';
import { setArtifactFocus, setArtifactFull, setPanelWide, useStore, type ArtifactDraft } from '@/state/store.ts';
import { send } from '@/state/chat.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import PanelHeader from '@/components/layout/PanelHeader.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import FileTree from '@/components/projects/FileTree.tsx';
import { FileBody } from '@/components/projects/FileViewer.tsx';
import { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { isRichDeckPath } from '@/lib/rich-deck.ts';

const TABS = [
  ['files', 'Files', Files],
  ['info', 'Info', Info],
  ['instructions', 'Instructions', NotebookPen],
] as const;
type Tab = (typeof TABS)[number][0];

// A Trev chat's side panel: lists files, Info and Instructions in tabs, and when an artifact or live draft is open,
// collapses into a Claude-style single-row workspace bar (fixed split or full screen with an Open chat toggle).
export default function TrevPanel({
  conversationId,
  projectId,
  onClose,
  inset = false,
  insetLeft = false,
}: {
  conversationId: string;
  projectId: string;
  onClose?: () => void;
  inset?: boolean;
  insetLeft?: boolean;
}) {
  const [tab, setTab] = useState<Tab>('files');
  const [opened, setOpened] = useState<string | null>(null); // a path: a new version of the file has a new id
  const [initialSlide, setInitialSlide] = useState(0);
  const [revealId, setRevealId] = useState(0);
  const [held, setHeld] = useState<ArtifactDraft | null>(null);
  const { data } = useQuery(projectQuery(projectId));
  const artifactFull = useStore((s) => s.artifactFull);
  const [params, setParams] = useSearchParams();
  const asked = params.get('file');
  const askedSlide = Math.max(0, Number(params.get('slide') ?? 0) || 0);
  useEffect(() => {
    if (!asked || !data) return;
    const f = data.files.find((x) => x.id === asked || x.path === asked);
    if (f) {
      setTab('files');
      setOpened(f.path);
      setInitialSlide(askedSlide);
    }
    setParams((p) => (p.delete('file'), p.delete('slide'), p), { replace: true });
  }, [asked, askedSlide, data]);
  const seen = useRef<Map<string, string> | null>(null); // path -> id when the files last came
  useEffect(() => {
    if (!data) return;
    const before = seen.current;
    seen.current = new Map(data.files.map((f) => [f.path, f.id]));
    const changed = before && data.files.find((f) => f.ai && before.get(f.path) !== f.id);
    if (changed) {
      setTab('files');
      setOpened(changed.path);
      setInitialSlide(0);
      setHeld(null);
      setRevealId((k) => k + 1);
    }
  }, [data]);
  // an artifact the AI is writing or editing in this chat shows live; `held` bridges the brief refetch gap until the saved file arrives
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const draft = streaming?.phase?.draft;
  useEffect(() => {
    if (draft) {
      setHeld(draft);
      return;
    }
    if (!held) return;
    if (!streaming) {
      setHeld(null);
      return;
    }
    const lastCall = streaming.rounds.at(-1)?.calls.at(-1);
    if (lastCall && ['project_create_file', 'project_edit_file', 'project_replace'].includes(lastCall.name) && (lastCall.status === 'error' || lastCall.status === 'denied')) {
      setHeld(null);
      return;
    }
    const timer = setTimeout(() => setHeld(null), 5000);
    return () => clearTimeout(timer);
  }, [draft, streaming, held]);
  const activeDraft = draft ?? held;
  const drafting = activeDraft?.path;
  useEffect(() => void (drafting && setTab('files')), [drafting]);
  const file = data?.files.find((f) => f.path === opened);
  const viewing = tab === 'files' && (!!file || !!activeDraft);
  useEffect(() => void setPanelWide(viewing), [viewing]);
  useEffect(() => void setArtifactFocus(viewing), [viewing]);
  useEffect(() => {
    if (!viewing && artifactFull) setArtifactFull(false);
  }, [viewing, artifactFull]);
  useEffect(() => () => void (setPanelWide(false), setArtifactFocus(false), setArtifactFull(false)), []);

  // Ctrl+Shift+\ expands or puts the chat back, matching Agent mode's BrowserView shortcut
  useEffect(() => {
    if (!viewing) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'Backslash') {
        e.preventDefault();
        setArtifactFull(!useStore.getState().artifactFull);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewing]);

  const closeAll = () => (setHeld(null), setArtifactFull(false), setArtifactFocus(false), onClose?.());
  const toggleFull = () => setArtifactFull(!artifactFull);
  const switchTab = (t: Tab) => {
    setHeld(null);
    setArtifactFull(false);
    setOpened(null);
    setTab(t);
  };

  if (tab === 'files' && activeDraft) {
    return (
      <div className="flex h-full flex-col bg-background">
        <LiveDraft draft={activeDraft} settling={!draft} full={artifactFull} onToggleFull={toggleFull} onClose={closeAll} insetLeft={insetLeft} />
      </div>
    );
  }

  if (tab === 'files' && file) {
    return (
      <div key={revealId ? `${file.path}:${revealId}` : file.path} className={cn('flex h-full flex-col bg-background', revealId > 0 && 'artifact-reveal')}>
        <FileBody
          key={file.path}
          projectId={projectId}
          file={file}
          initialSlide={initialSlide}
          onGone={() => (setOpened(null), setArtifactFull(false))}
          onRevise={(message) => (setArtifactFull(false), send(conversationId, message, []))}
          chrome={{
            onBack: () => (setOpened(null), setArtifactFull(false)),
            onClose: closeAll,
            full: artifactFull,
            onToggleFull: toggleFull,
            toggleLabel: artifactFull ? 'Open chat (Ctrl+Shift+\\)' : 'Full screen artifact (Ctrl+Shift+\\)',
            insetLeft,
            extraMenu: (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => switchTab('info')}>
                  <Info /> Chat info
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => switchTab('instructions')}>
                  <NotebookPen /> Instructions
                </DropdownMenuItem>
              </>
            ),
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-sidebar/50">
      <PanelHeader label="Trev chat" tabs={TABS} tab={tab} onTab={switchTab} onClose={closeAll} closeLabel="Hide info panel" inset={inset} />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        {tab === 'files' &&
          (!data ? (
            <Spinner className="mx-auto size-5 text-muted-foreground" />
          ) : (
            <>
              {data.files.length || data.folders.length ? (
                <div className="-mx-2">
                  <FileTree projectId={projectId} files={data.files} folders={data.folders} onOpen={(f) => (setInitialSlide(0), setRevealId(0), setOpened(f.path))} readOnly />
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">This Trev has no files yet.</p>
              )}
              <p className="text-xs text-muted-foreground">
                {data.files.some((f) => !f.ai) && `Sources: ~${fmtTokens(data.tokens)} tokens, sent with each message when they fit. `}
                {data.files.some((f) => f.ai) && 'Bold: artifacts in this Trev. '}
                <Link to={`/trevs/${projectId}`} className="underline hover:text-foreground">
                  Add or manage on the Trev page
                </Link>
              </p>
            </>
          ))}
        {tab === 'info' && <InfoPanel conversationId={conversationId} notebook sources={false} />}
        {tab === 'instructions' && data && <Instructions key={data.project.instructions} projectId={projectId} text={data.project.instructions} name={data.project.name} />}
      </div>
    </div>
  );
}

const DRAFT_DOC = /\.(md|markdown|docx|pdf)$/i;
const SLIDE_OPEN = /<section\b[^>]*\b(?:class\s*=\s*["'][^"']*\bslide\b|data-slide\b)/gi;

function draftStatus(draft: ArtifactDraft, settling: boolean) {
  if (settling) return 'Rendering…';
  if (draft.op === 'edit') return draft.section ? `Editing "${draft.section}"…` : 'Editing section…';
  if (draft.op === 'replace') return 'Updating…';
  if (isRichDeckPath(draft.path)) {
    const n = draft.text.match(SLIDE_OPEN)?.length ?? 0;
    return n > 0 ? `Writing slide ${n}…` : 'Designing deck…';
  }
  if (/\.pptx$/i.test(draft.path)) {
    const n = draft.text.match(/^## /gm)?.length ?? 0;
    return n > 0 ? `Writing slide ${n}…` : 'Drafting slides…';
  }
  if (/\.xlsx$/i.test(draft.path)) {
    const n = draft.text.match(/^## /gm)?.length ?? 0;
    return n > 0 ? `Writing sheet ${n}…` : 'Building sheet…';
  }
  return 'Writing…';
}

// An artifact the AI is writing or editing, growing live as its content streams; the saved file replaces it with a reveal transition.
function LiveDraft({
  draft,
  settling,
  full,
  onToggleFull,
  onClose,
  insetLeft,
}: {
  draft: ArtifactDraft;
  settling: boolean;
  full: boolean;
  onToggleFull: () => void;
  onClose: () => void;
  insetLeft: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [draft.text]);
  const isDoc = DRAFT_DOC.test(draft.path) && draft.op !== 'replace';
  const slideCount = isRichDeckPath(draft.path) && draft.op !== 'replace' ? (draft.text.match(SLIDE_OPEN)?.length ?? 0) : 0;
  const lines = !isDoc && draft.text ? draft.text.split('\n') : [];
  const lineCount = draft.text ? (isDoc ? draft.text.split('\n').length : lines.length) : 0;

  return (
    <div className="artifact-enter flex min-h-0 flex-1 flex-col" aria-busy>
      <div className={cn('flex h-11 shrink-0 items-center gap-2 border-b bg-background px-3', insetLeft && 'pl-12')}>
        <Spinner className="size-3.5 shrink-0" />
        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={draft.path}>
          {draft.path}
        </p>
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {draftStatus(draft, settling)}
          {lineCount > 0 ? ` · ${lineCount} lines` : ''}
        </span>
        {full ? (
          <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={onToggleFull} title="Open chat (Ctrl+Shift+\)">
            <MessageSquare className="size-3.5" /> Open chat
          </Button>
        ) : (
          <Button variant="ghost" size="icon-sm" className="size-7" onClick={onToggleFull} aria-label="Full screen artifact" title="Full screen artifact (Ctrl+Shift+\)">
            <Maximize2 />
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" className="size-7" onClick={onClose} aria-label="Close">
          <X />
        </Button>
      </div>
      <div className="artifact-bar shrink-0" aria-hidden />
      <div ref={box} onScroll={(e) => void (atEnd.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 40)} className="min-h-0 flex-1 overflow-y-auto">
        {!draft.text ? (
          <div className="mx-auto w-full max-w-3xl space-y-3 px-6 py-8">
            <p className="text-xs text-muted-foreground">{draft.op === 'replace' ? 'Locating target…' : `Preparing ${draft.path}…`}</p>
            <div className="space-y-2.5">
              <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
            </div>
          </div>
        ) : isDoc ? (
          <div className="mx-auto w-full max-w-3xl px-6 py-5">
            {draft.section && (
              <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-muted/50 px-2.5 py-0.5 text-xs text-muted-foreground">
                <span>Editing section:</span>
                <span className="font-medium text-foreground">{draft.section}</span>
              </div>
            )}
            <MarkdownFile text={draft.text} />
            <div className="mt-1 flex items-center text-xs text-muted-foreground" aria-hidden>
              <span className="artifact-caret" />
            </div>
          </div>
        ) : (
          <div className="flex min-h-full flex-col">
            {(slideCount > 0 || draft.op === 'replace' || draft.op === 'edit') && (
              <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/25 px-4 py-2 text-xs text-muted-foreground">
                {draft.op === 'replace' && <span className="rounded-full border bg-background px-2 py-0.5 font-medium text-foreground">Applying edit</span>}
                {draft.op === 'edit' && (
                  <span className="rounded-full border bg-background px-2 py-0.5 font-medium text-foreground">
                    Editing {draft.section ? `"${draft.section}"` : 'section'}
                  </span>
                )}
                {slideCount > 0 &&
                  Array.from({ length: slideCount }, (_, i) => {
                    const current = i === slideCount - 1;
                    return (
                      <span
                        key={i}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 tabular-nums',
                          current ? 'border-primary/40 bg-primary/10 font-medium text-primary' : 'bg-background text-muted-foreground',
                        )}
                      >
                        {current && <span className="size-1.5 animate-pulse rounded-full bg-primary" />}
                        Slide {i + 1}
                      </span>
                    );
                  })}
              </div>
            )}
            <div className="px-2 py-4 font-mono text-xs leading-relaxed">
              {lines.map((line, i) => {
                const last = i === lines.length - 1;
                return (
                  <div key={i} className="flex">
                    <span className="w-11 shrink-0 select-none pr-3 text-right text-muted-foreground/50 tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-foreground/90">
                      {line}
                      {last ? <span className="artifact-caret" aria-hidden /> : !line ? '\u00A0' : null}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// The Trev's instructions, shown and edited in place: every chat of the Trev gets them.
function Instructions({ projectId, text, name }: { projectId: string; text: string; name: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">How the AI works in every chat of {name}: role, tone, what to focus on or avoid.</p>
        {text ? <p className="text-sm whitespace-pre-wrap">{text}</p> : <p className="text-sm text-muted-foreground">No instructions yet.</p>}
        <Button variant="outline" size="sm" onClick={() => setDraft(text)}>
          {text ? 'Edit' : 'Add instructions'}
        </Button>
      </div>
    );
  return (
    <div className="space-y-3">
      <Textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={20_000} className="min-h-56" aria-label="Trev instructions" />
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
          Cancel
        </Button>
        <Button size="sm" disabled={draft === text} onClick={async () => (await updateProject(projectId, { instructions: draft })) && setDraft(null)}>
          Save
        </Button>
      </div>
    </div>
  );
}
