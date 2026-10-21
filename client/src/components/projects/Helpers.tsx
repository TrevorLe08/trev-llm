import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cloud, Eye, Loader2, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { modelsQuery, privacyQuery, providersQuery } from '@/api/queries.ts';
import { starredFirst, testModel } from '@/state/models.ts';
import { updateProject } from '@/state/projects.ts';
import type { Effort, Helper, ProjectView, Provider } from '@/types.ts';
import { EFFORT_LABEL } from '@/components/chat/EffortPicker.tsx';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import ModelIcon, { ProviderIcon, ProviderModelIcon } from '@/components/models/ModelIcon.tsx';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { fmtDuration } from '@/lib/utils';

// Helpers: fixed models a project's chats may hand work to (the server's chat/helpers.ts runs them).
export const MAX_HELPERS = 5;
const NAME = /^[a-z0-9_-]{1,40}$/;

const Where = ({ p }: { p?: Provider }) =>
  p?.location === 'local' ? (
    <ShieldCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-500" aria-label="Local" />
  ) : (
    <Cloud className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Cloud" />
  );

// Why chats leave this helper out right now (the server skips it the same way), or null.
function problem(h: Helper, providers: Provider[], projectLocalOnly: boolean, appLocalOnly: boolean) {
  const p = providers.find((x) => x.id === h.providerId);
  if (!p) return { label: 'Missing', why: 'Its provider was deleted: pick another model.' };
  if (p.location === 'cloud' && (projectLocalOnly || appLocalOnly))
    return { label: 'Blocked', why: `${p.name} is a cloud provider and Local only is on${projectLocalOnly ? ' for this project' : ' (Settings → Privacy)'}.` };
  return null;
}

export function HelperList({ v, onEdit }: { v: ProjectView; onEdit: (index: number) => void }) {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: privacy } = useQuery(privacyQuery);
  if (!v.helpers.length)
    return <p className="text-xs text-muted-foreground">Models the AI can hand work to, e.g. a local model that reads long files. They only read the sources and never write files.</p>;
  return (
    <ul className="-mx-2">
      {v.helpers.map((h, i) => {
        const bad = problem(h, providers, !!v.project.local_only, !!privacy?.localOnly);
        return (
          <li key={h.name}>
            <button className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent/50" onClick={() => onEdit(i)} title={bad?.why ?? h.when}>
              <ProviderModelIcon providerId={h.providerId} model={h.model} className="size-4" />
              <span className="shrink-0 font-medium">{h.name}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{h.model}</span>
              {bad && <span className="shrink-0 text-xs text-destructive">{bad.label}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// Adds (index null) or edits one helper; the whole list is saved at once.
export function HelperDialog({ v, index, onClose }: { v: ProjectView; index: number | null; onClose: () => void }) {
  const { data: providers = [] } = useQuery(providersQuery);
  const localOnly = !!v.project.local_only;
  const [h, setH] = useState<Helper>(
    () => (index !== null && v.helpers[index]) || { name: '', providerId: providers.find((p) => p.location === 'local')?.id ?? '', model: '', when: '', instructions: '' },
  );
  const set = (patch: Partial<Helper>) => setH((x) => ({ ...x, ...patch }));
  const { data: models = [], isFetching, error: modelsError } = useQuery(modelsQuery(h.providerId));
  const chatModels = starredFirst(models.filter((m) => m.type !== 'embedding'));
  const missing = h.model && !chatModels.some((m) => m.id === h.model); // saved earlier, no longer listed (or provider down)
  // Off is offered for every thinking model, as in the chat box; hidden when the model can't think (or isn't listed).
  const own = models.find((m) => m.id === h.model.trim())?.reasoning;
  const efforts: Effort[] = own?.length ? ['none', ...own.filter((e) => e !== 'none')] : [];
  const [test, setTest] = useState<{ ok: boolean; text: string } | 'busy' | null>(null);
  const taken = v.helpers.some((x, i) => i !== index && x.name === h.name);
  const ready = NAME.test(h.name) && !taken && h.providerId && h.model.trim();
  const save = async (helpers: Helper[]) => (await updateProject(v.project.id, { helpers })) && onClose();

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void save(index === null ? [...v.helpers, h] : v.helpers.with(index, h));
          }}
        >
          <DialogHeader>
            <DialogTitle>{index === null ? 'Add helper' : `Helper ${v.helpers[index].name}`}</DialogTitle>
            <DialogDescription>
              A fixed model the AI in this project can hand tasks to. It reads the sources and sends text back; it never creates or changes files.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="helper-name">Name</Label>
            <Input
              id="helper-name"
              autoFocus={index === null}
              value={h.name}
              maxLength={40}
              placeholder="reader"
              onChange={(e) => set({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-') })}
              aria-invalid={taken}
            />
            {taken && <p className="text-xs text-destructive">Another helper has this name.</p>}
          </div>
          <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-2">
            <Label htmlFor="helper-provider">Provider</Label>
            <Label htmlFor="helper-model">Model</Label>
            <Select value={h.providerId} onValueChange={(providerId) => set({ providerId, model: '' })}>
              <SelectTrigger id="helper-provider" className="w-full">
                <SelectValue placeholder="Pick one" />
              </SelectTrigger>
              <SelectContent>
                {providers.map((p) => (
                  <SelectItem key={p.id} value={p.id} disabled={localOnly && p.location === 'cloud'} title={localOnly && p.location === 'cloud' ? 'This project is local only' : undefined}>
                    <ProviderIcon provider={p} className="size-4" />
                    <Where p={p} /> {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* the same list as the chat's model picker (TopBar), without Auto: a helper is one fixed model */}
            <Select
              value={h.model}
              onValueChange={(model) => {
                set({ model });
                setTest(null);
              }}
              disabled={!h.providerId || (!chatModels.length && !missing)}
            >
              <SelectTrigger id="helper-model" className="w-full">
                <SelectValue placeholder={isFetching ? 'Loading models…' : modelsError ? 'Could not load models' : chatModels.length ? 'Pick a model' : 'No models'} />
              </SelectTrigger>
              <SelectContent className="max-h-[min(20rem,var(--radix-select-content-available-height))]">
                {missing && (
                  <SelectItem value={h.model} className="py-1 text-[13px]">
                    {h.model}
                    <span className="text-xs text-muted-foreground">not listed now</span>
                  </SelectItem>
                )}
                {chatModels.map((m) => (
                  <SelectItem key={m.id} value={m.id} className="py-1 text-[13px]">
                    <span className={`size-2 rounded-full ${m.loaded.length ? 'bg-emerald-500' : 'bg-muted-foreground/30'}`} />
                    <ModelIcon model={m.id} icon={m.icon} className="size-3.5" />
                    {m.starred && <Star className="size-3.5 fill-amber-400 text-amber-400" aria-label="Starred" />}
                    {m.name ?? m.id}
                    {(m.params || m.quant) && <span className="text-xs text-muted-foreground">{[m.params, m.quant].filter(Boolean).join(' · ')}</span>}
                    {m.vision && <Eye className="size-3.5 text-emerald-600" />}
                    <ModelErrorBadge error={m.error} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {efforts.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor="helper-effort">Thinking</Label>
              <Select value={h.effort && efforts.includes(h.effort) ? h.effort : 'default'} onValueChange={(e) => set({ effort: e === 'default' ? undefined : (e as Effort) })}>
                <SelectTrigger id="helper-effort" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default (model's settings)</SelectItem>
                  {efforts.map((e) => (
                    <SelectItem key={e} value={e}>
                      {EFFORT_LABEL[e]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Less thinking makes a helper faster and cheaper; more helps with hard reading.</p>
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor="helper-when">When to use it</Label>
            <Input id="helper-when" value={h.when} maxLength={300} placeholder="Read and summarize long documents" onChange={(e) => set({ when: e.target.value })} />
            <p className="text-xs text-muted-foreground">The main AI reads this to decide which helper gets a task.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="helper-instructions">Instructions for the helper (optional)</Label>
            <Textarea id="helper-instructions" value={h.instructions} maxLength={2000} className="min-h-20" onChange={(e) => set({ instructions: e.target.value })} />
          </div>
          {test && (
            <p className={test === 'busy' ? 'text-xs text-muted-foreground' : test.ok ? 'text-xs text-emerald-700 dark:text-emerald-400' : 'text-xs text-destructive'}>
              {test === 'busy' ? 'Testing…' : test.text}
            </p>
          )}
          <DialogFooter className="sm:justify-between">
            <div className="flex gap-2">
              {index !== null && (
                <Button type="button" variant="ghost" className="text-destructive" onClick={() => void save(v.helpers.filter((_, i) => i !== index))}>
                  <Trash2 /> Delete
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={!h.providerId || !h.model.trim() || test === 'busy'}
                onClick={async () => {
                  setTest('busy');
                  const r = await testModel(h.model.trim(), h.providerId);
                  setTest(r.status === 'ok' ? { ok: true, text: `Answered in ${fmtDuration(r.ms)}.` } : { ok: false, text: r.status === 'error' ? r.error : 'Error' });
                }}
              >
                {test === 'busy' && <Loader2 className="animate-spin" />} Test
              </Button>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!ready}>
                Save
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
