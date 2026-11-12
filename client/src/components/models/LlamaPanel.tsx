import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FolderPlus, Play, RotateCw, SlidersHorizontal, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { LLAMA, saveLlamaSettings } from '@/api/llama.ts';
import { llamaQuery, queryClient, refreshModels } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';
import BrowseButton from '@/components/layout/BrowseButton.tsx';
import type { LlamaSettings, LlamaStatus } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Models page, llama.cpp selected: where llama-server and the GGUF files are, which GPU, how many models stay loaded,
// downloads from Hugging Face. The app starts/stops llama-server itself.
export default function LlamaPanel({ onDefaults }: { onDefaults: () => void }) {
  const { data: st } = useQuery(llamaQuery);
  if (!st) return <Spinner className="size-4 text-muted-foreground" />;
  return <Panel key={JSON.stringify(st.settings)} st={st} onDefaults={onDefaults} />;
}

function Panel({ st, onDefaults }: { st: LlamaStatus; onDefaults: () => void }) {
  const [draft, setDraft] = useState<LlamaSettings>(st.settings);
  const [dir, setDir] = useState('');
  const [repo, setRepo] = useState('');
  const [busy, setBusy] = useState<'save' | 'restart' | 'download' | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(st.settings);
  const run = async (what: typeof busy, fn: () => Promise<unknown>) => {
    setBusy(what);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const addDir = (picked = dir) => {
    const d = picked.trim().replace(/[\\/]+$/, '');
    if (d && !draft.modelDirs.includes(d)) setDraft({ ...draft, modelDirs: [...draft.modelDirs, d] });
    setDir('');
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 text-sm shadow-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">llama.cpp</h2>
        {st.router.running ? <Badge variant="success">Running</Badge> : <Badge variant="outline">Not running (starts when needed)</Badge>}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={st.binary ?? ''}>
          {st.binary ?? 'llama-server not found'}
        </span>
        <Button variant="outline" size="sm" onClick={onDefaults}>
          <SlidersHorizontal /> Default load settings
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!!busy || !st.binary}
          onClick={() =>
            void run('restart', async () => {
              try {
                queryClient.setQueryData(llamaQuery.queryKey, await api<LlamaStatus>('/llama/restart', 'POST'));
                void refreshModels(LLAMA);
              } catch (e) {
                showError((e as Error).message);
              }
            })
          }
        >
          {busy === 'restart' ? <Spinner kind="busy" /> : st.router.running ? <RotateCw /> : <Play />} {st.router.running ? 'Restart' : 'Start'}
        </Button>
      </div>

      {!st.binary && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          Install llama.cpp with <code className="rounded bg-muted px-1">winget install ggml.llamacpp</code> and press Save, or enter the path to <code>llama-server.exe</code> below.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label>Model folders (.gguf)</Label>
          <ul className="space-y-1">
            {draft.modelDirs.map((d) => (
              <li key={d} className="flex items-center gap-1 rounded-md border px-2 py-1">
                <code className="min-w-0 flex-1 truncate text-xs" title={d}>
                  {d}
                </code>
                <Button variant="ghost" size="icon-xs" aria-label={`Remove folder ${d}`} onClick={() => setDraft({ ...draft, modelDirs: draft.modelDirs.filter((x) => x !== d) })}>
                  <X />
                </Button>
              </li>
            ))}
            {!draft.modelDirs.length && <li className="text-xs text-muted-foreground">No folders yet. Add a folder with .gguf files (files downloaded with another app work too).</li>}
          </ul>
          <div className="flex gap-2">
            <Input value={dir} onChange={(e) => setDir(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addDir()} placeholder="Full path of a folder with .gguf files" aria-label="Add model folder" />
            <BrowseButton kind="folder" start={dir || draft.modelDirs.at(-1)} title="A folder with .gguf model files" label="Add folder…" onPick={addDir} />
            {dir.trim() && (
              <Button variant="outline" onClick={() => addDir()}>
                <FolderPlus /> Add
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">Found {st.files} model files. Subfolders are scanned too (author/repo/file.gguf); mmproj files are picked up for vision models.</p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="ll-device">GPU to run on</Label>
            <Select value={draft.device || 'auto'} onValueChange={(v) => setDraft({ ...draft, device: v === 'auto' ? '' : v })}>
              <SelectTrigger id="ll-device" size="sm" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Let llama.cpp decide</SelectItem>
                {st.devices.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="ll-max">Models loaded at once</Label>
            <Input
              id="ll-max"
              type="number"
              min={1}
              max={8}
              className="h-8 w-20 text-right"
              value={draft.modelsMax}
              onChange={(e) => setDraft({ ...draft, modelsMax: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ll-bin">llama-server path (empty = find automatically)</Label>
            <div className="flex gap-2">
              <Input id="ll-bin" value={draft.binary} onChange={(e) => setDraft({ ...draft, binary: e.target.value })} placeholder={st.binary ?? 'C:\\...\\llama-server.exe'} />
              <BrowseButton kind="file" start={draft.binary || st.binary || undefined} title="llama-server.exe" filter="llama-server|llama-server.exe|Programs|*.exe" onPick={(binary) => setDraft({ ...draft, binary })} />
            </div>
          </div>
          <Button disabled={!dirty || !!busy} onClick={() => void run('save', () => saveLlamaSettings(draft))}>
            {busy === 'save' && <Spinner kind="busy" />} Save settings
          </Button>
        </div>
      </div>

      <div className="space-y-2 border-t pt-3">
        <Label htmlFor="ll-hf">Download from Hugging Face</Label>
        <div className="flex gap-2">
          <Input id="ll-hf" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/model-GGUF:quantization" className="font-mono text-xs md:text-xs" />
          <Button
            variant="outline"
            disabled={!repo.trim() || !!busy}
            onClick={() =>
              void run('download', async () => {
                try {
                  await api('/llama/download', 'POST', { model: repo.trim() });
                  toast.success('Downloading, see progress in the table below');
                  setRepo('');
                  void refreshModels(LLAMA);
                } catch (e) {
                  showError((e as Error).message);
                }
              })
            }
          >
            <Download /> Download
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Saved to the llama.cpp cache folder; the mmproj is downloaded too for vision models.</p>
      </div>

      {st.log.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">llama-server log</summary>
          <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-[0.6875rem] whitespace-pre-wrap">{st.log.join('\n')}</pre>
        </details>
      )}
    </section>
  );
}
