import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, Files, Info, Maximize2, Minimize2, NotebookPen } from 'lucide-react';
import { projectQuery } from '@/api/queries.ts';
import { updateProject } from '@/state/projects.ts';
import { setPanelWide, useStore } from '@/state/store.ts';
import { send } from '@/state/chat.ts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import PanelHeader from '@/components/layout/PanelHeader.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import FileTree from '@/components/projects/FileTree.tsx';
import { FileBody, fileNote } from '@/components/projects/FileViewer.tsx';

const TABS = [
  ['files', 'Files', Files],
  ['info', 'Info', Info],
  ['instructions', 'Instructions', NotebookPen],
] as const;
type Tab = (typeof TABS)[number][0];

// A Trev chat's side panel, laid out like an agent run's (RunPanel): the Trev's files, opened right in the panel (it
// widens to read, like the agent's Files tab), the chat's Info (context, skills and tools used) and the Trev's
// instructions, edited in place. ?file=<path or id>: a file named in the chat (CreatedFiles), opened once and dropped
// from the address. A file the AI writes or changes while the chat is open opens by itself.
export default function TrevPanel({ conversationId, projectId, onClose, inset = false }: { conversationId: string; projectId: string; onClose?: () => void; inset?: boolean }) {
  const [tab, setTab] = useState<Tab>('files');
  const [opened, setOpened] = useState<string | null>(null); // a path: a new version of the file has a new id
  const { data } = useQuery(projectQuery(projectId));
  const wide = useStore((s) => s.panelWide);
  const [params, setParams] = useSearchParams();
  const asked = params.get('file');
  useEffect(() => {
    if (!asked || !data) return;
    const f = data.files.find((x) => x.id === asked || x.path === asked);
    if (f) {
      setTab('files');
      setOpened(f.path);
    }
    setParams((p) => (p.delete('file'), p), { replace: true });
  }, [asked, data]);
  const seen = useRef<Map<string, string> | null>(null); // path -> id when the files last came
  useEffect(() => {
    if (!data) return;
    const before = seen.current;
    seen.current = new Map(data.files.map((f) => [f.path, f.id]));
    const changed = before && data.files.find((f) => f.ai && before.get(f.path) !== f.id);
    if (changed) {
      setTab('files');
      setOpened(changed.path);
    }
  }, [data]);
  // a file opens wide, as in the agent's Files tab; the panel goes back to its width when it closes or the chat changes
  useEffect(() => void setPanelWide(tab === 'files' && !!opened), [tab, opened]);
  useEffect(() => () => void setPanelWide(false), []);

  const file = data?.files.find((f) => f.path === opened);
  return (
    <div className="flex h-full flex-col bg-sidebar/50">
      <PanelHeader label="Trev chat" tabs={TABS} tab={tab} onTab={setTab} onClose={onClose} closeLabel="Hide info panel" inset={inset} />
      {tab === 'files' && file ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 text-sm">
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={() => setOpened(null)} aria-label="Back to the files" title="Back to the files">
              <ArrowLeft />
            </Button>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium" title={file.path}>
                {file.path}
              </p>
              <p className="truncate text-xs text-muted-foreground">{fileNote(file)}</p>
            </div>
            <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={() => setPanelWide(!wide)} aria-label={wide ? 'Narrow the panel' : 'Widen the panel to read'} title={wide ? 'Narrow the panel' : 'Widen the panel to read'} aria-pressed={wide}>
              {wide ? <Minimize2 /> : <Maximize2 />}
            </Button>
          </div>
          <FileBody key={file.path} projectId={projectId} file={file} onGone={() => setOpened(null)} onRevise={(message) => send(conversationId, message, [])} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
          {tab === 'files' &&
            (!data ? (
              <Spinner className="mx-auto size-5 text-muted-foreground" />
            ) : (
              <>
                {data.files.length || data.folders.length ? (
                  <div className="-mx-2">
                    <FileTree projectId={projectId} files={data.files} folders={data.folders} onOpen={(f) => setOpened(f.path)} readOnly />
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">This Trev has no files yet.</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {data.files.some((f) => !f.ai) && `Sources: ~${fmtTokens(data.tokens)} tokens, sent with each message when they fit. `}
                  {data.files.some((f) => f.ai) && 'Bold: created by the AI. '}
                  <Link to={`/trevs/${projectId}`} className="underline hover:text-foreground">
                    Add or manage on the Trev page
                  </Link>
                </p>
              </>
            ))}
          {tab === 'info' && <InfoPanel conversationId={conversationId} notebook sources={false} />}
          {tab === 'instructions' && data && <Instructions key={data.project.instructions} projectId={projectId} text={data.project.instructions} name={data.project.name} />}
        </div>
      )}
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
