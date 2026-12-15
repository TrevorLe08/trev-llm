import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Cpu, Download, Globe, HardDrive, MessagesSquare, RotateCcw, ScanText, Trash2, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import BrowseButton from '@/components/layout/BrowseButton.tsx';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { chromiumQuery, downloadChromium } from '@/api/chromium.ts';

// Where the app keeps its data and llama.cpp (server core/config.ts): in use now, and the folders for the next start.
type Storage = {
  current: string;
  next: string;
  default: string;
  move: boolean;
  llama: { current: string; next: string; own: boolean; move: boolean };
  restart: boolean;
  fixed: boolean;
  config: string;
  canRestart: boolean;
};
type Junk = { key: string; label: string; detail: string; bytes: number; count: number; optional?: boolean };
const storageQuery = { queryKey: ['storage'], queryFn: () => api<Storage>('/settings/storage') };
type OcrEngineInfo = { engine: 'native' | 'wasm'; bin: string | null; version: string | null; langs: string[]; customPath: string | null };
const ocrQuery = { queryKey: ['ocr-engine'], queryFn: () => api<OcrEngineInfo>('/settings/ocr') };
const junkQuery = { queryKey: ['storage', 'junk'], queryFn: () => api<Junk[]>('/settings/cleanup') };
const size = (n: number) => (n < 1024 ** 2 ? `${Math.ceil(n / 1024)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

// Settings → Storage: pick the data folder and llama.cpp's, moving what is there or using the folder as it is (it
// takes effect when the app starts again: the copy is made then, before anything opens it), and clean up.
export function StorageSettings() {
  const { data: s } = useQuery(storageQuery);
  const [restarting, setRestarting] = useState(false);
  if (!s) return null;

  // The server stops and starts again (copying first when something moves): wait until it answers, then load the
  // page anew, on the new data. A long copy (about 1 GB) takes a minute or so.
  const restart = async () => {
    setRestarting(true);
    try {
      await api('/settings/restart', 'POST');
      await new Promise((ok) => setTimeout(ok, 1500)); // it has stopped by now
      for (let i = 0; i < 300; i++) {
        if (await fetch('/api/network', { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) return window.location.reload();
        await new Promise((ok) => setTimeout(ok, 1000));
      }
      showError('The app did not answer after 5 minutes: start it again yourself.');
    } catch (e) {
      showError((e as Error).message);
    }
    setRestarting(false);
  };
  const moving = s.move || s.llama.move;

  return (
    <div className="space-y-8">
      {s.restart && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            New folders from the next start{moving ? ', with what is in use copied there first' : ''}.{' '}
            {s.canRestart ? 'The app has to start again to switch.' : 'Stop the app (close its console window) and start it again to switch.'}
          </span>
          {s.canRestart && (
            <Button size="sm" onClick={() => void restart()} disabled={restarting}>
              {restarting ? <Spinner kind="busy" /> : <RotateCcw />} {restarting ? (moving ? 'Moving…' : 'Starting again…') : 'Restart now'}
            </Button>
          )}
        </div>
      )}

      <FolderChoice
        what="data"
        icon={<HardDrive className="size-4 shrink-0 text-muted-foreground" />}
        title="Where your data is kept"
        help="Everything the app keeps is in this folder: chats, Trevs and notebooks with their files, Studio items with their sounds and pictures, models' settings and the app's database."
        current={s.current}
        next={s.next}
        isDefault={s.next === s.default}
        fixed={s.fixed}
        placeholder="D:\Trev LLM\data"
      />
      <FolderChoice
        what="llama"
        icon={<Cpu className="size-4 shrink-0 text-muted-foreground" />}
        title="Where llama.cpp is kept"
        help="Its build (bin\<version>\llama-server.exe, found there without setting its path on the Models page) and the files it starts models with. Inside the data folder unless you pick one of its own, e.g. beside it."
        current={s.llama.current}
        next={s.llama.next}
        isDefault={!s.llama.own}
        fixed={s.fixed}
        placeholder="D:\Trev LLM\llama"
      />
      {!s.fixed && (
        <p className="text-xs text-muted-foreground">
          The choice is kept in <code>{s.config}</code>, outside the data, so the app finds the folders wherever they are.
        </p>
      )}

      <AppBrowser />

      <OcrEngine />

      <section className="space-y-2">
        <h2 className="text-sm font-medium">All chats</h2>
        <p className="text-xs text-muted-foreground">Every chat in one list: plain chats, Trev and notebook chats, and agent tasks. Open, rename, or tick several and delete them together.</p>
        <Button variant="outline" asChild>
          <Link to="/chats">
            <MessagesSquare /> All chats <ChevronRight className="text-muted-foreground" />
          </Link>
        </Button>
      </section>

      <CleanUp />
    </div>
  );
}

// The app's own Chromium (api/chromium.ts): downloaded only when the user says so, here or when a feature asks.
function OcrEngine() {
  const { data: o } = useQuery(ocrQuery);
  const [bin, setBin] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setBin(o?.customPath ?? ''), [o?.customPath]);

  const save = async (next: string | null) => {
    setSaving(true);
    try {
      const updated = await api<OcrEngineInfo>('/settings/ocr', 'PUT', { path: next });
      queryClient.setQueryData(ocrQuery.queryKey, updated);
      toast.success(next ? 'Tesseract path saved.' : 'Reset to automatic OCR detection.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-2.5">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <ScanText className="size-4 shrink-0 text-muted-foreground" /> OCR engine
      </h2>
      <p className="text-xs text-muted-foreground">
        Scanned PDFs use native Tesseract when installed (much faster than the built-in WASM worker). Install via{' '}
        <code>winget install UB-Mannheim.TesseractOCR</code> on Windows or <code>apt install tesseract-ocr</code> on Linux.
      </p>
      {o && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={cn('rounded-full border px-2.5 py-0.5 font-medium', o.engine === 'native' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground')}>
            {o.engine === 'native' ? `Native Tesseract v${o.version}` : 'Built-in Tesseract.js (WASM)'}
          </span>
          {o.bin && <code className="truncate text-muted-foreground">{o.bin}</code>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={bin}
          onChange={(e) => setBin(e.target.value)}
          placeholder="Optional path to tesseract executable…"
          className="max-w-md bg-card font-mono text-xs dark:bg-card"
          aria-label="Custom Tesseract executable path"
        />
        <Button variant="outline" size="sm" onClick={() => void save(bin.trim() || null)} disabled={saving || bin.trim() === (o?.customPath ?? '')}>
          Save
        </Button>
        {o?.customPath && (
          <Button variant="ghost" size="sm" onClick={() => void save(null)} disabled={saving}>
            Reset
          </Button>
        )}
      </div>
    </section>
  );
}

function AppBrowser() {
  const { data: c, error, refetch, isFetching } = useQuery(chromiumQuery);
  const pct = c?.status === 'downloading' && c.total ? Math.floor((c.done / c.total) * 100) : 0;
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <Globe className="size-4 shrink-0 text-muted-foreground" /> The app&apos;s browser
      </h2>
      <p className="text-xs text-muted-foreground">
        Slides, videos and the agent&apos;s browser run in a Chromium of the app&apos;s own, kept in the data folder (about 200 MB to download, 450 MB on disk). It never uses the Edge or Chrome on this computer, nor their sign-ins.
      </p>
      {!c ? (
        error && !isFetching ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-destructive">Its state could not be read: {error.message}</span>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              <RotateCcw /> Try again
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner kind="busy" /> Loading…
          </p>
        )
      ) : c.status === 'ready' ? (
        <p className="text-xs">
          Ready: <code>{c.build === 'BROWSER_PATH' ? `BROWSER_PATH (${c.path})` : `Chromium ${c.build}`}</code>
        </p>
      ) : c.status === 'downloading' ? (
        <div className="space-y-1" role="status" aria-live="polite">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            Downloading Chromium {c.build}… {c.total ? `${size(c.done)} of ${size(c.total)} (${pct}%)` : ''}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {c.status === 'error' && <p className="text-xs text-destructive">{c.error}</p>}
          <Button variant="outline" size="sm" onClick={() => void downloadChromium()}>
            <Download /> {c.status === 'error' ? 'Try again' : 'Download now'}
          </Button>
          {c.status === 'missing' && <p className="text-xs text-muted-foreground">Otherwise the app asks the first time slides, a video or the agent need it.</p>}
        </div>
      )}
    </section>
  );
}

function FolderChoice(p: { what: 'data' | 'llama'; icon: React.ReactNode; title: string; help: string; current: string; next: string; isDefault: boolean; fixed: boolean; placeholder: string }) {
  const [dir, setDir] = useState('');
  const [move, setMove] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDir(p.next), [p.next]);

  const save = async (to: string | null) => {
    setSaving(true);
    try {
      const r = await api<Storage & { holdsData: boolean }>('/settings/storage', 'PUT', { dir: to, move, what: p.what });
      queryClient.setQueryData(storageQuery.queryKey, r);
      toast.success(r.restart ? 'Saved. Restart the app to use the new folder.' : 'Saved.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const changed = dir.trim() && dir.trim() !== p.next;
  const id = `storage-${p.what}`;

  return (
    <section className="space-y-3">
      <div className="space-y-2">
        <h2 className="text-sm font-medium">{p.title}</h2>
        <p className="text-xs text-muted-foreground">{p.help}</p>
        <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2">
          {p.icon}
          <code className="min-w-0 flex-1 truncate text-sm" title={p.current}>
            {p.current}
          </code>
          {p.isDefault && p.current === p.next && <span className="shrink-0 text-xs text-muted-foreground">default</span>}
          {p.current !== p.next && <span className="shrink-0 text-xs text-amber-600 dark:text-amber-400">next start: {p.next}</span>}
        </div>
      </div>
      {p.fixed ? (
        p.what === 'data' && <p className="text-xs text-muted-foreground">This server was started with the DATA_DIR variable, which sets its folders: change it there.</p>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={id}>Another folder</Label>
            <div className="flex gap-2">
              <Input id={id} value={dir} onChange={(e) => setDir(e.target.value)} placeholder={p.placeholder} className="bg-card font-mono text-sm dark:bg-card" />
              <BrowseButton kind="folder" start={dir} title={p.title} onPick={setDir} />
            </div>
          </div>
          <div role="radiogroup" aria-label="What to do with what is there now" className="grid gap-2 sm:grid-cols-2">
            {(
              [
                [true, `Move it there`, 'Copied there when the app starts again; this folder is left as it is, to clean up below once all is there.'],
                [false, 'Use the folder as it is', p.what === 'data' ? 'Start empty, or open data already there (from a copy or another computer).' : 'Start empty, or use a llama.cpp build already there.'],
              ] as const
            ).map(([v, title, help]) => (
              <button
                key={String(v)}
                type="button"
                role="radio"
                aria-checked={move === v}
                onClick={() => setMove(v)}
                className={cn('rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50', move === v && 'border-primary ring-1 ring-primary/40')}
              >
                <p className="text-sm font-medium">{title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save(dir.trim())} disabled={!changed || saving}>
              Save
            </Button>
            {!p.isDefault && (
              <Button variant="outline" onClick={() => void save(null)} disabled={saving}>
                <RotateCcw /> {p.what === 'data' ? 'Back to the default folder' : 'Back inside the data folder'}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

// What the app keeps that nothing uses any more (server core/cleanup.ts): pick, see the size, delete for good.
function CleanUp() {
  const { data: junk, isFetching, refetch } = useQuery(junkQuery);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const isChecked = (j: Junk) => toggled[j.key] ?? !j.optional;
  const some = junk?.filter((j) => j.count > 0) ?? [];
  const picked = some.filter(isChecked);
  const total = picked.reduce((n, j) => n + j.bytes, 0);

  const clean = async () => {
    const ok = await ask({
      title: `Delete ${size(total)} for good?`,
      description: `${picked.map((j) => j.label).join(', ')}. This cannot be undone.`,
      confirm: 'Clean up',
      destructive: true,
    });
    if (ok === null) return;
    setBusy(true);
    try {
      const r = await api<{ freed: number; failed: string[]; junk: Junk[] }>('/settings/cleanup', 'POST', { keys: picked.map((j) => j.key) });
      queryClient.setQueryData(junkQuery.queryKey, r.junk);
      if (r.failed.length) showError(`Freed ${size(r.freed)}, but ${r.failed.length} could not be deleted (in use?): ${r.failed[0]}`);
      else toast.success(`Freed ${size(r.freed)}.`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-sm font-medium">Clean up</h2>
        <Button variant="ghost" size="sm" onClick={() => void refetch()} disabled={isFetching}>
          {isFetching ? <Spinner kind="busy" /> : <RotateCcw />} Look again
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Unused files and optional saved state. Chats, notebooks, projects and the files they use are never touched.</p>
      {!junk ? (
        <Spinner kind="busy" />
      ) : !some.length ? (
        <p className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">Nothing to clean up.</p>
      ) : (
        <>
          <ul className="divide-y rounded-lg border bg-card">
            {some.map((j) => (
              <li key={j.key}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-accent/40">
                  <Checkbox className="mt-0.5" checked={isChecked(j)} onCheckedChange={(v) => setToggled((t) => ({ ...t, [j.key]: !!v }))} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{j.label}</span>
                    <span className="block break-words text-xs text-muted-foreground">{j.detail}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                    {j.key !== 'database' && j.count > 0 ? `${j.count} ${j.count === 1 ? 'item' : 'items'} · ` : ''}
                    {size(j.bytes)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <Button variant="destructive" onClick={() => void clean()} disabled={!picked.length || busy}>
            {busy ? <Spinner kind="busy" /> : <Trash2 />} Clean up {picked.length ? size(total) : ''}
          </Button>
        </>
      )}
    </section>
  );
}
