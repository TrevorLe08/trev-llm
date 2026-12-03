import { useRef, useState } from 'react';
import { ArrowLeft, ClipboardPaste, Link, Upload } from 'lucide-react';
import { createNote } from '@/state/notebooks.ts';
import { useCloudBlock } from '@/state/privacy.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import { SOURCE_ACCEPT } from '@/components/notebooks/sources.ts';
import { importPages, SearchBox } from '@/components/notebooks/WebResearch.tsx';

type Way = 'drop' | 'links' | 'text';

// "Add sources", as Gemini Notebook shows it: the web search with searches the model suggests, then the other ways in
// (files, links to web pages, copied text), and a place to drop files.
export default function AddSources({ notebookId, open, onOpenChange, onFiles }: { notebookId: string; open: boolean; onOpenChange: (open: boolean) => void; onFiles: (files: File[]) => void }) {
  const offline = useCloudBlock(); // local-only mode: nothing from the web
  const [way, setWay] = useState<Way>('drop');
  const input = useRef<HTMLInputElement>(null);
  const close = () => onOpenChange(false);
  const files = (list: File[]) => {
    if (!list.length) return;
    close();
    onFiles(list);
  };
  const { dragging, dropProps } = useFileDrop(files, true);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setWay('drop');
      }}
    >
      {/* held at the top: centred, it would jump as the suggestions or a form below come and go. Files dropped anywhere
          on it are added (in the desktop app too: its window leaves drops to the page, desktop/src-tauri disable_drag_drop_handler) */}
      <DialogContent className={cn('top-[8vh] max-h-[88dvh] translate-y-0 gap-5 sm:max-w-2xl', dragging && DROP_RING)} {...dropProps}>
        {dragging && <DropOverlay label="Drop files or folders to add them as sources" className="rounded-lg" />}
        <div className="space-y-1 text-center">
          <DialogTitle className="text-xl">Add sources</DialogTitle>
          <DialogDescription>The AI answers from them, citing where each answer comes from.</DialogDescription>
        </div>
        {!offline && <SearchBox notebookId={notebookId} inDialog onStarted={close} />}
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" className="rounded-full" onClick={() => input.current?.click()}>
            <Upload /> Upload files
          </Button>
          {!offline && (
            <Button variant="outline" className={cn('rounded-full', way === 'links' && 'bg-accent')} onClick={() => setWay('links')}>
              <Link /> Websites
            </Button>
          )}
          <Button variant="outline" className={cn('rounded-full', way === 'text' && 'bg-accent')} onClick={() => setWay('text')}>
            <ClipboardPaste /> Copied text
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept={SOURCE_ACCEPT}
            onChange={(e) => {
              files([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </div>
        {way === 'links' ? (
          <Links notebookId={notebookId} onBack={() => setWay('drop')} onDone={close} />
        ) : way === 'text' ? (
          <CopiedText notebookId={notebookId} onBack={() => setWay('drop')} onDone={close} />
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-sm text-muted-foreground transition-colors hover:bg-accent/40"
          >
            <Upload className="size-5" />
            Drop files or folders here, or click to pick them: PDF, Word, PowerPoint, Excel, text, images and more.
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Links to web pages, one a line: read and added like the pages a search found.
function Links({ notebookId, onBack, onDone }: { notebookId: string; onBack: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ url: string; error: string }[]>([]);
  const urls = [...new Set(text.split(/\s+/).filter((u) => /^https?:\/\/\S+$/i.test(u)))];
  const add = async () => {
    setBusy(true);
    const f = await importPages(
      notebookId,
      urls.map((url) => ({ url, title: '', engine: '' })),
    );
    setBusy(false);
    if (f && !f.length) return onDone();
    if (f) {
      setFailed(f);
      setText(f.map((x) => x.url).join('\n')); // what is left to fix or drop
    }
  };
  return (
    <Way title="Websites" onBack={onBack}>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
        rows={4}
        placeholder={'Paste links to web pages or PDFs, one a line\nhttps://…'}
        aria-label="Links to web pages"
        className="w-full resize-y rounded-lg border bg-transparent p-2 text-sm outline-none focus:border-ring"
      />
      {failed.length > 0 && (
        <ul className="space-y-0.5 text-xs text-destructive">
          {failed.map((f) => (
            <li key={f.url} className="truncate" title={f.url}>
              {f.url}: {f.error}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Button onClick={() => void add()} disabled={!urls.length || busy || urls.length > 30} title={urls.length > 30 ? 'Up to 30 at a time' : undefined}>
          {busy && <Spinner kind="busy" />} Add {urls.length > 1 ? `${urls.length} pages` : 'page'}
        </Button>
      </div>
    </Way>
  );
}

// Text pasted in: a note of the notebook, its title the first line unless one is given.
function CopiedText({ notebookId, onBack, onDone }: { notebookId: string; onBack: () => void; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    const name = (title.trim() || text.trim().split('\n')[0].replace(/^#+\s*/, '')).slice(0, 100).trim() || 'Copied text';
    const id = await createNote(notebookId, { title: name, text });
    setBusy(false);
    if (id) onDone();
  };
  return (
    <Way title="Copied text" onBack={onBack}>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (the first line if left empty)" aria-label="Title" maxLength={100} className="w-full rounded-lg border bg-transparent px-2 py-1.5 text-sm outline-none focus:border-ring" />
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
        rows={8}
        placeholder="Paste the text here"
        aria-label="The text"
        className="w-full resize-y rounded-lg border bg-transparent p-2 text-sm outline-none focus:border-ring"
      />
      <div className="flex justify-end">
        <Button onClick={() => void add()} disabled={!text.trim() || busy}>
          {busy && <Spinner kind="busy" />} Add
        </Button>
      </div>
    </Way>
  );
}

function Way({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="space-y-2 rounded-xl border p-3">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-xs" onClick={onBack} aria-label="Back">
          <ArrowLeft />
        </Button>
        <span className="text-sm font-medium">{title}</span>
      </div>
      {children}
    </div>
  );
}
