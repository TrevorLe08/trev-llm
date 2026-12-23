import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, MoreHorizontal, Pencil, Plus, Square, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router';
import { api } from '@/api/client.ts';
import { modelIconsQuery, queryClient, sdQuery } from '@/api/queries.ts';
import { setModelIcon } from '@/state/models.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import BrowseButton from '@/components/layout/BrowseButton.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import { iconFor } from '@/lib/model-icons.ts';
import { modelLabel } from '@/lib/model-name.ts';
import { SD_FILES, parseSigmas, quantOf, withMainFile, withoutQuant } from '@/lib/sd-models.ts';
import { cn, formatBytes } from '@/lib/utils';
import type { SdFile, SdModel, SdSettings, SdStatus } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const MODEL_FILES = 'Model files|*.gguf;*.safetensors;*.sft;*.ckpt';
const SAMPLERS = ['euler', 'euler_a', 'heun', 'dpm2', 'dpm++2s_a', 'dpm++2m', 'dpm++2mv2', 'ipndm', 'ipndm_v', 'lcm', 'ddim_trailing', 'tcd', 'res_multistep', 'res_2s', 'er_sde', 'dpm++2m_sde', 'lms'];
const SCHEDULERS = ['discrete', 'karras', 'exponential', 'ays', 'gits', 'sgm_uniform', 'simple', 'smoothstep', 'kl_optimal', 'lcm', 'bong_tangent', 'ltx2', 'flux2', 'flux', 'beta'];
const NEW: SdModel = { name: '', kind: 'image', files: { 'diffusion-model': '', llm: '', vae: '' }, lora: '', loraStrength: 1, steps: 20, cfg: 1, sampler: '', scheduler: '', sigmas: [], fps: 16 };

async function save(s: SdSettings) {
  queryClient.setQueryData(sdQuery.queryKey, await api<SdStatus>('/sd/settings', 'PUT', s));
  // the lists the Image and Video roles pick from
  for (const tab of ['image', 'video']) void queryClient.invalidateQueries({ queryKey: [`${tab}-models`, 'sdcpp'] });
}
const tell = (e: unknown) => void toast.error((e as Error).message);

// stable-diffusion.cpp's Models tab: where sd-server is, and the models put together from their files. The app starts
// and stops sd-server itself (server models/sd.ts).
export default function SdPanel() {
  const { data: st } = useQuery({ ...sdQuery, refetchInterval: (q) => (q.state.data?.install.progress ? 1_000 : 5_000) });
  const { data: icons = [] } = useQuery(modelIconsQuery);
  const [editing, setEditing] = useState<{ at: number; model: SdModel } | null>(null); // at -1: a new one
  const [typed, setTyped] = useState<string | null>(null);
  if (!st) return <Spinner className="size-4 text-muted-foreground" />;
  const { settings, install } = st;
  const setInstall = (method: 'POST' | 'DELETE') => void api<SdStatus>('/sd/install', method).then((r) => queryClient.setQueryData(sdQuery.queryKey, r), tell);
  const binary = typed ?? settings.binary;
  const setBinary = (path: string) =>
    save({ ...settings, binary: path.trim() }).then(() => {
      setTyped(null);
      toast.success('Saved');
    }, tell);
  const remove = async (m: SdModel) => {
    if ((await ask({ title: `Remove "${m.name}"?`, description: 'Its files stay on the disk.', confirm: 'Remove', destructive: true })) === null) return;
    await save({ ...settings, models: settings.models.filter((x) => x.name !== m.name) }).catch(tell);
  };

  return (
    <>
      <section className="space-y-4 rounded-xl border bg-card p-4 text-sm shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">stable-diffusion.cpp</h2>
          {st.running ? <Badge variant="success">Running: {st.running}</Badge> : <Badge variant="outline">Not running (starts when needed)</Badge>}
          <span className="flex-1" />
          {st.running && (
            <Button variant="outline" size="sm" title="Stops sd-server and what it is making, and frees its memory" onClick={() => void api<SdStatus>('/sd/stop', 'POST').then((r) => queryClient.setQueryData(sdQuery.queryKey, r), tell)}>
              <Square /> Stop
            </Button>
          )}
        </div>

        <InstallRow install={install} own={!!settings.binary} onStart={() => setInstall('POST')} onCancel={() => setInstall('DELETE')} />

        <details open={!!settings.binary || !install.can} className="space-y-1">
          <summary className="cursor-pointer text-xs text-muted-foreground">Use a build of my own</summary>
          <Label htmlFor="sd-bin" className="pt-2">
            sd-server path
          </Label>
          <div className="flex gap-2">
            <Input id="sd-bin" value={binary} onChange={(e) => setTyped(e.target.value)} placeholder="C:\...\sd-server.exe" />
            <BrowseButton kind="file" start={binary || undefined} title="sd-server.exe" filter="sd-server|sd-server.exe|Programs|*.exe" onPick={(p) => void setBinary(p)} />
            {typed !== null && typed !== settings.binary && <Button onClick={() => void setBinary(typed)}>Save</Button>}
          </div>
          <p className="text-xs text-muted-foreground">
            Empty: the one the app installed. Other builds are on{' '}
            <a href="https://github.com/leejet/stable-diffusion.cpp/releases" target="_blank" rel="noreferrer" className="underline">
              stable-diffusion.cpp's releases
            </a>
            .
          </p>
        </details>

        {st.log.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">sd-server log</summary>
            <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-[0.6875rem] whitespace-pre-wrap">{st.log.join('\n')}</pre>
          </details>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs" aria-label="Models">
        <div className="flex items-center justify-between gap-2 border-b bg-muted/20 px-4 py-3">
          <h3 className="text-sm font-medium">
            Models <span className="text-muted-foreground tabular-nums">{settings.models.length}</span>
          </h3>
          <Button variant="outline" size="sm" onClick={() => setEditing({ at: -1, model: NEW })}>
            <Plus /> Add a model
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Model</TableHead>
              <TableHead>Quant</TableHead>
              <TableHead className="text-right" title="All its files together: a text encoder or VAE used by two models counts in both">
                Size
              </TableHead>
              <TableHead>Makes</TableHead>
              <TableHead>Sampling</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {settings.models.map((m, at) => {
              const files = [...Object.values(m.files), m.lora].filter(Boolean);
              const gone = files.filter((f) => st.sizes[f] === null);
              const label = modelLabel(withoutQuant(m.name));
              return (
                <TableRow key={m.name} className={cn(gone.length > 0 && 'text-muted-foreground')}>
                  <TableCell className="pl-4">
                    <div className="flex items-center gap-2">
                      <IconPicker name={m.name} icon={icons.find((i) => i.providerId === 'sdcpp' && i.model === m.name)?.icon} guess={iconFor(m.name)} onPick={(icon) => void setModelIcon(m.name, icon, 'sdcpp')} />
                      <div className="min-w-0">
                        <div className="font-medium">{label}</div>
                        {label !== m.name && <div className="truncate text-xs text-muted-foreground">{m.name}</div>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>{quantOf(m)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatBytes(files.reduce((n, f) => n + (st.sizes[f] ?? 0), 0))}</TableCell>
                  <TableCell>{m.kind === 'image' ? 'Pictures' : 'Videos'}</TableCell>
                  <TableCell>
                    {m.steps} steps · CFG {m.cfg}
                    {m.lora && ' · LoRA'}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {gone.length > 0 ? (
                      <span className="text-xs text-destructive" title={gone.join('\n')}>
                        Not on the disk: {gone.map((f) => f.split(/[\\/]/).at(-1)).join(', ')}
                      </span>
                    ) : st.running === m.name ? (
                      <Badge variant="success">Running</Badge>
                    ) : (
                      <span className="text-muted-foreground">Starts when needed</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`More for ${m.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setEditing({ at, model: m })}>
                            <Pencil /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => void remove(m)}>
                            <Trash2 /> Remove from this app
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!settings.models.length && (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center whitespace-normal text-muted-foreground">
                  No models yet. A model is usually three files you download: the model, its text encoder and its VAE.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {settings.models.length > 0 && (
          <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
            Pick the one to use under{' '}
            <Link to="/models?tab=image" className="underline">
              Roles
            </Link>
            , Image or Video. One model runs at a time; its memory is freed after 5 minutes without work.
          </p>
        )}
      </section>
      {editing && (
        <ModelDialog
          model={editing.model}
          onClose={() => setEditing(null)}
          onSave={async (m) => {
            await save({ ...settings, models: editing.at < 0 ? [...settings.models, m] : settings.models.map((x, i) => (i === editing.at ? m : x)) });
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);

// The build itself: downloaded into the data folder, or replaced when this version of the app comes with a newer one.
function InstallRow({ install: i, own, onStart, onCancel }: { install: SdStatus['install']; own: boolean; onStart: () => void; onCancel: () => void }) {
  if (!i.can || own) return null;
  if (i.progress) {
    const pct = Math.floor((i.progress.done / i.progress.total) * 100);
    return (
      <div className="space-y-1" role="status" aria-live="polite">
        <div className="flex items-center gap-2">
          <span className="flex-1 tabular-nums">{i.progress.unpacking ? 'Unpacking…' : `Downloading… ${mb(i.progress.done)} of ${mb(i.progress.total)} (${pct}%)`}</span>
          <Button variant="outline" size="sm" onClick={onCancel}>
            <X /> Cancel
          </Button>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  if (i.latest && !i.error) return <p className="text-xs break-all text-muted-foreground">Installed: {i.installed}</p>;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{i.installed ? 'A newer build is ready' : 'Not installed yet'}</p>
        <p className="text-xs text-muted-foreground">
          The {i.gpu} build from its GitHub releases, {mb(i.size)} to download, kept in the app's data folder.
        </p>
        {i.error && <p className="text-xs text-destructive">It could not be installed: {i.error}</p>}
      </div>
      <Button size="sm" onClick={onStart}>
        <Download /> {i.error ? 'Try again' : i.installed ? 'Update' : 'Install'}
      </Button>
    </div>
  );
}

function ModelDialog({ model, onClose, onSave }: { model: SdModel; onClose: () => void; onSave: (m: SdModel) => Promise<void> }) {
  const [m, setM] = useState(model);
  const [sigmas, setSigmas] = useState(model.sigmas.join(', '));
  const [busy, setBusy] = useState(false);
  const set = (c: Partial<SdModel>) => setM((v) => ({ ...v, ...c }));
  const isMain = (k: SdFile) => k === 'diffusion-model' || k === 'model';
  const setFile = (k: SdFile, path: string) => set({ files: { ...m.files, [k]: path } });
  const pickFile = (k: SdFile, path: string) => {
    if (!isMain(k) || !/\.(gguf|safetensors|sft|ckpt)$/i.test(path)) return setFile(k, path); // a path still being typed
    const next = withMainFile(m, k, path);
    setM(next);
    setSigmas(next.sigmas.join(', '));
  };
  const shown = (Object.keys(SD_FILES) as SdFile[]).filter((k) => m.files[k] !== undefined);
  const lastFile = Object.values(m.files).findLast(Boolean);
  const parsed = parseSigmas(sigmas);
  const ready = !!m.name.trim() && !!(m.files['diffusion-model'] || m.files.model) && !!parsed;
  const number = (id: string, label: string, key: 'steps' | 'cfg' | 'fps' | 'loraStrength', step = 1) => (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" step={step} value={m[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} />
    </div>
  );
  const choice = (label: string, key: 'sampler' | 'scheduler', options: string[]) => (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Select value={m[key] || 'auto'} onValueChange={(v) => set({ [key]: v === 'auto' ? '' : v })}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">The model's own</SelectItem>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{model.name ? `Edit ${model.name}` : 'Add a model'}</DialogTitle>
          <DialogDescription>Pick its files; the model's page on Hugging Face says which text encoder and VAE it needs. Steps and CFG are filled in for models the app knows.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            const files = Object.fromEntries(Object.entries(m.files).filter(([, f]) => f?.trim()));
            void onSave({ ...m, files, sigmas: parsed ?? [] })
              .catch(tell)
              .finally(() => setBusy(false));
          }}
        >
          <div className="space-y-2">
            {shown.map((k) => (
              <div key={k} className="space-y-1">
                <Label htmlFor={`sd-${k}`}>{SD_FILES[k]}</Label>
                <div className="flex gap-2">
                  <Input id={`sd-${k}`} value={m.files[k]} onChange={(e) => pickFile(k, e.target.value)} placeholder="Full path of a .gguf or .safetensors file" />
                  <BrowseButton kind="file" start={m.files[k] || lastFile} title={SD_FILES[k]} filter={MODEL_FILES} onPick={(p) => pickFile(k, p)} />
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${SD_FILES[k]}`} onClick={() => set({ files: Object.fromEntries(Object.entries(m.files).filter(([x]) => x !== k)) })}>
                    <X />
                  </Button>
                </div>
              </div>
            ))}
            <Select value="" onValueChange={(k) => setFile(k as SdFile, '')}>
              <SelectTrigger size="sm" className="w-56" aria-label="Add a file">
                <SelectValue placeholder="Add a file…" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SD_FILES) as SdFile[])
                  .filter((k) => m.files[k] === undefined)
                  .map((k) => (
                    <SelectItem key={k} value={k}>
                      {SD_FILES[k]}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="sd-name">Name</Label>
              <Input id="sd-name" value={m.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Makes</Label>
              <Select value={m.kind} onValueChange={(v) => set({ kind: v as SdModel['kind'] })}>
                <SelectTrigger className="w-full" aria-label="Makes">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="image">Pictures</SelectItem>
                  <SelectItem value="video">Videos</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {number('sd-steps', 'Steps', 'steps')}
            {number('sd-cfg', 'CFG (1 for turbo models)', 'cfg', 0.1)}
            {choice('Sampler', 'sampler', SAMPLERS)}
            {choice('Scheduler', 'scheduler', SCHEDULERS)}
            {m.kind === 'video' && number('sd-fps', 'Frames per second', 'fps')}
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <div className="space-y-1">
              <Label htmlFor="sd-lora">LoRA (optional, e.g. a turbo one)</Label>
              <div className="flex gap-2">
                <Input id="sd-lora" value={m.lora} onChange={(e) => set({ lora: e.target.value })} />
                <BrowseButton kind="file" start={m.lora || lastFile} title="LoRA" filter={MODEL_FILES} onPick={(lora) => set({ lora })} />
              </div>
            </div>
            {number('sd-lora-strength', 'Strength', 'loraStrength', 0.05)}
          </div>
          <div className="space-y-1">
            <Label htmlFor="sd-sigmas">Sigmas (optional: a turbo model's own schedule, used instead of the steps)</Label>
            <Input id="sd-sigmas" value={sigmas} aria-invalid={!parsed} onChange={(e) => setSigmas(e.target.value)} placeholder="1, 0.757, 0.522, 0" className="font-mono text-xs md:text-xs" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || busy}>
              {busy && <Spinner kind="busy" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
