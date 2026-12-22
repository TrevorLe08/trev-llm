import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Cpu, Download, Globe, HardDrive, KeyRound, MessagesSquare, RotateCcw, ScanText, Trash2, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { SettingGroup, SettingRow } from '@/components/layout/SettingGroup.tsx';
import BrowseButton from '@/components/layout/BrowseButton.tsx';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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
  const { data: s, error, refetch, isFetching } = useQuery(storageQuery);
  const [restarting, setRestarting] = useState(false);
  if (!s)
    return error && !isFetching ? (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-destructive">Storage settings could not be read: {error.message}</span>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          <RotateCcw /> Try again
        </Button>
      </div>
    ) : (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner kind="busy" /> Loading…
      </p>
    );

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
    <div className="space-y-6">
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

      <SettingGroup title="Folders">
        <FolderRow what="data" icon={<HardDrive />} title="Your data" help="Chats, Trevs, notebooks, Studio items, settings and the database." current={s.current} next={s.next} isDefault={s.next === s.default} fixed={s.fixed} placeholder="D:\Trev LLM\data" />
        <FolderRow
          what="llama"
          icon={<Cpu />}
          title="llama.cpp"
          help="Its build (bin\<version>\llama-server.exe is found there by itself) and the files it starts models with."
          current={s.llama.current}
          next={s.llama.next}
          isDefault={!s.llama.own}
          fixed={s.fixed}
          placeholder="D:\Trev LLM\llama"
        />
      </SettingGroup>
      <p className="-mt-4 px-0.5 text-xs text-muted-foreground">
        {s.fixed ? (
          'This server was started with the DATA_DIR variable, which sets its folders: change it there.'
        ) : (
          <>
            This choice is kept in <code className="break-all">{s.config}</code>, outside the data.
          </>
        )}
      </p>

      <SettingGroup title="Tools the app uses">
        <AppBrowser />
        <OcrEngine />
      </SettingGroup>

      <SettingGroup title="Chats">
        <SettingRow icon={<MessagesSquare />} title="All chats" help="Every chat and agent task in one list: open, rename, or delete several together.">
          <Button variant="outline" size="sm" asChild>
            <Link to="/chats">
              Open <ChevronRight />
            </Link>
          </Button>
        </SettingRow>
      </SettingGroup>

      <CleanUp />
    </div>
  );
}

function OcrEngine() {
  const { data: o } = useQuery(ocrQuery);
  const [editing, setEditing] = useState(false);
  const [bin, setBin] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setBin(o?.customPath ?? ''), [o?.customPath]);

  const save = async (next: string | null) => {
    setSaving(true);
    try {
      const updated = await api<OcrEngineInfo>('/settings/ocr', 'PUT', { path: next });
      queryClient.setQueryData(ocrQuery.queryKey, updated);
      setEditing(false);
      toast.success(next ? 'Tesseract path saved.' : 'Reset to automatic OCR detection.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingRow
      icon={<ScanText />}
      title={
        <>
          Reading scanned PDFs {o && <Status ok={o.engine === 'native'}>{o.engine === 'native' ? `Tesseract ${o.version}` : 'Built-in, slower'}</Status>}
        </>
      }
      help={
        o?.engine === 'native' ? (
          <code className="break-all">{o.bin}</code>
        ) : (
          <>
            Much faster with Tesseract installed: <code>winget install UB-Mannheim.TesseractOCR</code> (Windows) or <code>apt install tesseract-ocr</code> (Linux).
          </>
        )
      }
      below={
        editing && (
          <div className="mt-3 flex flex-wrap items-center gap-2 sm:pl-7">
            <Input autoFocus value={bin} onChange={(e) => setBin(e.target.value)} placeholder="Path to tesseract.exe; empty finds it by itself" className="h-8 min-w-48 flex-1 font-mono text-xs" aria-label="Path to Tesseract" />
            <Button size="sm" onClick={() => void save(bin.trim() || null)} disabled={saving || bin.trim() === (o?.customPath ?? '')}>
              Save
            </Button>
          </div>
        )
      }
    >
      <Button variant="outline" size="sm" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {editing ? 'Close' : 'Set path…'}
      </Button>
    </SettingRow>
  );
}

// The app's own Chromium (api/chromium.ts): downloaded only when the user says so, here or when a feature asks.
function AppBrowser() {
  const { data: c, error, refetch, isFetching } = useQuery(chromiumQuery);
  const { data: profile } = useQuery({
    queryKey: ['settings', 'browser-profile'],
    queryFn: () => api<{ keep: boolean; inUse: boolean; bytes: number }>('/settings/browser-profile'),
  });
  const [clearing, setClearing] = useState(false);
  const toggleKeep = (keep: boolean) => {
    queryClient.setQueryData(['settings', 'browser-profile'], (prev: { keep: boolean; inUse: boolean; bytes: number } | undefined) => (prev ? { ...prev, keep } : { keep, inUse: false, bytes: 0 }));
    void api<{ keep: boolean; inUse: boolean; bytes: number }>('/settings/browser-profile', 'PUT', { keep })
      .then((res) => queryClient.setQueryData(['settings', 'browser-profile'], res))
      .catch((e: Error) => {
        showError(e.message);
        void queryClient.invalidateQueries({ queryKey: ['settings', 'browser-profile'] });
      });
  };
  const clearSavedProfile = async () => {
    setClearing(true);
    try {
      const res = await api<{ keep: boolean; inUse: boolean; bytes: number }>('/settings/browser-profile', 'DELETE');
      queryClient.setQueryData(['settings', 'browser-profile'], res);
      toast.success('Cleared saved sign-ins.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setClearing(false);
    }
  };
  const pct = c?.status === 'downloading' && c.total ? Math.floor((c.done / c.total) * 100) : 0;
  const canDownload = c?.status === 'missing' || c?.status === 'error';
  return (
    <>
      <SettingRow
        icon={<Globe />}
        title={
          <>
            Browser {c?.status === 'ready' && <Status ok>Ready</Status>}
          </>
        }
        help={
          !c && error && !isFetching ? (
            <span className="text-destructive">Its state could not be read: {error.message}</span>
          ) : c?.status === 'error' ? (
            <span className="text-destructive">{c.error}</span>
          ) : (
            <>
              A Chromium of its own for slides, videos and the agent, apart from your Edge or Chrome
              {c?.status === 'ready' ? <> ({c.build === 'BROWSER_PATH' ? <code>BROWSER_PATH {c.path}</code> : c.build}).</> : '. About 200 MB to download, 450 MB on disk.'}
            </>
          )
        }
        below={
          c?.status === 'downloading' && (
            <div className="mt-3 space-y-1 sm:pl-7" role="status" aria-live="polite">
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                Downloading Chromium {c.build}… {c.total ? `${size(c.done)} of ${size(c.total)} (${pct}%)` : ''}
              </p>
            </div>
          )
        }
      >
        {!c ? (
          error && !isFetching ? (
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              <RotateCcw /> Try again
            </Button>
          ) : (
            <Spinner kind="busy" />
          )
        ) : (
          canDownload && (
            <Button variant="outline" size="sm" onClick={() => void downloadChromium()}>
              <Download /> {c.status === 'error' ? 'Try again' : 'Download'}
            </Button>
          )
        )}
      </SettingRow>
      <SettingRow icon={<KeyRound />} title="Keep sign-ins in the agent's browser" help="Sites you sign in to stay signed in, for one chat at a time, and the agent can act as you there. Each site still asks before the agent opens it.">
        {!!profile?.bytes && (
          <Button variant="ghost" size="sm" disabled={clearing} onClick={() => void clearSavedProfile()}>
            <Trash2 /> Clear ({size(profile.bytes)})
          </Button>
        )}
        <Switch checked={profile?.keep ?? false} onCheckedChange={toggleKeep} aria-label="Keep sign-ins in the agent's browser" />
      </SettingRow>
    </>
  );
}

const Status = ({ ok, children }: { ok?: boolean; children: React.ReactNode }) => (
  <span className={cn('ml-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium', ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground')}>{children}</span>
);

// A folder in use, and a dialog to pick another one (used from the next start).
function FolderRow(p: { what: 'data' | 'llama'; icon: React.ReactNode; title: string; help: string; current: string; next: string; isDefault: boolean; fixed: boolean; placeholder: string }) {
  const [open, setOpen] = useState(false);
  const [dir, setDir] = useState('');
  const [move, setMove] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDir(p.next), [p.next]);

  const save = async (to: string | null) => {
    setSaving(true);
    try {
      const r = await api<Storage & { holdsData: boolean }>('/settings/storage', 'PUT', { dir: to, move, what: p.what });
      queryClient.setQueryData(storageQuery.queryKey, r);
      setOpen(false);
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
    <SettingRow
      icon={p.icon}
      title={
        <>
          {p.title} {p.isDefault && p.current === p.next && <Status>Default</Status>}
        </>
      }
      help={
        <>
          <code className="break-all">{p.current}</code>
          {p.current !== p.next && <span className="block text-amber-600 dark:text-amber-400">From the next start: {p.next}</span>}
        </>
      }
    >
      {!p.fixed && (
        <Button variant="outline" size="sm" onClick={() => (setDir(p.next), setMove(true), setOpen(true))} aria-label={`Change the folder of ${p.title}`}>
          Change…
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !saving && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{p.what === 'data' ? 'Move your data' : 'Move llama.cpp'}</DialogTitle>
            <DialogDescription>{p.help}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={id}>Folder</Label>
            <div className="flex gap-2">
              <Input id={id} value={dir} onChange={(e) => setDir(e.target.value)} placeholder={p.placeholder} className="font-mono text-sm" />
              <BrowseButton kind="folder" start={dir} title={p.title} onPick={setDir} />
            </div>
          </div>
          <div role="radiogroup" aria-label="What to do with what is there now" className="divide-y rounded-lg border">
            {(
              [
                [true, 'Copy what is in use there', 'Done when the app starts again. The old folder stays until you clean it up.'],
                [false, 'Use the folder as it is', p.what === 'data' ? 'Start empty, or open data already there.' : 'Start empty, or use a llama.cpp build already there.'],
              ] as const
            ).map(([v, title, help]) => (
              <button key={String(v)} type="button" role="radio" aria-checked={move === v} onClick={() => setMove(v)} className="flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left outline-none hover:bg-accent/40 focus-visible:bg-accent">
                <span className={cn('mt-0.5 size-4 shrink-0 rounded-full border', move === v && 'border-[5px] border-primary')} />
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-muted-foreground">{help}</span>
                </span>
              </button>
            ))}
          </div>
          <DialogFooter>
            {!p.isDefault && (
              <Button variant="ghost" className="sm:mr-auto" onClick={() => void save(null)} disabled={saving}>
                <RotateCcw /> {p.what === 'data' ? 'Default folder' : 'Inside the data folder'}
              </Button>
            )}
            <Button onClick={() => void save(dir.trim())} disabled={!changed || saving}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingRow>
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
    <div className="space-y-3">
      <SettingGroup
        title="Clean up"
        action={
          <button type="button" onClick={() => void refetch()} disabled={isFetching} className="flex cursor-pointer items-center gap-1.5 text-xs text-primary underline-offset-4 hover:underline disabled:opacity-50">
            {isFetching && <Spinner kind="busy" className="size-3" />} Look again
          </button>
        }
      >
        {!some.length ? (
          <SettingRow title={<span className="font-normal text-muted-foreground">{junk ? 'Nothing to clean up' : 'Looking…'}</span>} />
        ) : (
          some.map((j) => (
            <label key={j.key} className="flex cursor-pointer items-start gap-3 px-3.5 py-3 hover:bg-accent/40">
              <Checkbox className="mt-0.5" checked={isChecked(j)} onCheckedChange={(v) => setToggled((t) => ({ ...t, [j.key]: !!v }))} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{j.label}</span>
                <span className="block text-xs break-words text-muted-foreground">{j.detail}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {j.key !== 'database' && j.count > 0 ? `${j.count} ${j.count === 1 ? 'item' : 'items'} · ` : ''}
                {size(j.bytes)}
              </span>
            </label>
          ))
        )}
      </SettingGroup>
      {some.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
          <p className="text-xs text-muted-foreground">Chats, notebooks, Trevs and the files they use are never touched.</p>
          <Button variant="destructive" size="sm" onClick={() => void clean()} disabled={!picked.length || busy}>
            {busy ? <Spinner kind="busy" /> : <Trash2 />} Clean up {picked.length ? size(total) : ''}
          </Button>
        </div>
      )}
    </div>
  );
}
