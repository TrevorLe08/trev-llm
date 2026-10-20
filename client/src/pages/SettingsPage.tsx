import { useState } from 'react';
import { CheckCircle2, Loader2, Moon, Plus, Sun, XCircle } from 'lucide-react';
import { api } from '@/api/client.ts';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, NavLink, useParams } from 'react-router';
import { setTheme, showError, useStore } from '@/state/store.ts';
import { loadModels } from '@/state/models.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';

const loadProviders = () => queryClient.invalidateQueries({ queryKey: providersQuery.queryKey });
import type { Provider } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ask } from '@/components/layout/AskDialog.tsx';
import { ToolPermissions } from '@/components/skills/ToolPermissions.tsx';
import { ProfileSettings } from '@/components/profile/Profile.tsx';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type Status = { kind: 'busy' } | { kind: 'ok' | 'error'; text: string } | null;

function ProviderForm({ p, onDone }: { p?: Provider; onDone?: () => void }) {
  const [name, setName] = useState(p?.name ?? '');
  const [kind, setKind] = useState<Provider['kind']>(p?.kind ?? 'openai');
  const [baseUrl, setBaseUrl] = useState(p?.base_url ?? 'http://localhost:20128/v1');
  const [key, setKey] = useState('');
  const [status, setStatus] = useState<Status>(null);
  const id = p?.id ?? 'new';

  const save = async (apiKey: string | undefined = key || undefined) => {
    try {
      await api(p ? `/providers/${p.id}` : '/providers', p ? 'PUT' : 'POST', kind === 'llamacpp' ? { name, kind } : { name, kind, base_url: baseUrl, api_key: apiKey });
      setKey('');
      toast.success(`Saved ${name}`);
      await loadProviders();
      if (p?.id === useStore.getState().providerId) void loadModels();
      onDone?.();
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const test = async () => {
    if (!p) return;
    setStatus({ kind: 'busy' });
    type Result = { ok: boolean; count?: number; error?: string };
    const r = await api<Result>(`/providers/${p.id}/test`, 'POST').catch((e: Error): Result => ({ ok: false, error: e.message }));
    setStatus(r.ok ? { kind: 'ok', text: `Connected, ${r.count} models` } : { kind: 'error', text: r.error ?? 'Error' });
  };

  const remove = async () => {
    if (!p || (await ask({ title: `Delete provider "${p.name}"?`, confirm: 'Delete', destructive: true })) === null) return;
    await api(`/providers/${p.id}`, 'DELETE').catch((e: Error) => showError(e.message));
    await loadProviders();
  };

  return (
    <div className="space-y-4 rounded-xl border bg-card p-5 shadow-xs">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={`name-${id}`}>Name</Label>
          <Input id={`name-${id}`} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`kind-${id}`}>Type</Label>
          <Select value={kind} onValueChange={(v) => setKind(v as Provider['kind'])}>
            <SelectTrigger id={`kind-${id}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="lmstudio">LM Studio</SelectItem>
              <SelectItem value="openai">OpenAI-compatible (9router…)</SelectItem>
              <SelectItem value="llamacpp">llama.cpp (run by this app)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {kind === 'llamacpp' ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">
            The app starts llama-server when needed. Choose model folders, GPU and load settings on the <Link to="/models" className="underline">Models</Link> page.
          </p>
        ) : (
        <>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor={`url-${id}`}>Base URL</Label>
          <Input id={`url-${id}`} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          <p className="text-xs text-muted-foreground">OpenAI-compatible URL, usually ending in /v1.</p>
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor={`key-${id}`}>API key</Label>
          <Input
            id={`key-${id}`}
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={p?.hasKey ? '•••••••• (saved — type to replace)' : 'Optional'}
          />
        </div>
        </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void save()} disabled={!name.trim() || (kind !== 'llamacpp' && !baseUrl.trim())}>
          {p ? 'Save' : 'Add'}
        </Button>
        {p ? (
          <>
            <Button variant="outline" onClick={() => void test()} disabled={status?.kind === 'busy'}>
              {status?.kind === 'busy' && <Loader2 className="animate-spin" />} Test connection
            </Button>
            {p.hasKey && (
              <Button variant="outline" onClick={() => void save('')}>
                Remove API key
              </Button>
            )}
            <Button variant="ghost" className="ml-auto text-destructive hover:text-destructive" onClick={() => void remove()}>
              Delete provider
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
      {status && status.kind !== 'busy' && (
        <p className={`flex items-center gap-1.5 text-sm ${status.kind === 'ok' ? 'text-emerald-600' : 'text-destructive'}`}>
          {status.kind === 'ok' ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />} {status.text}
        </p>
      )}
    </div>
  );
}

const TABS = [
  ['providers', 'Providers'],
  ['permissions', 'Tool permissions'],
  ['profile', 'Profile'],
] as const;

export default function SettingsPage() {
  const { data: providers = [] } = useQuery(providersQuery);
  const dark = useStore((s) => s.dark);
  const [adding, setAdding] = useState(false);
  const { tab } = useParams();
  if (!TABS.some(([id]) => id === tab)) return <Navigate to="/settings/providers" replace />;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">Settings</h1>
            <p className="text-sm text-muted-foreground">Model connections, tool permissions and appearance.</p>
          </div>
          <Button variant="outline" onClick={() => setTheme(dark ? 'light' : 'dark')}>
            {dark ? <Sun /> : <Moon />} {dark ? 'Light mode' : 'Dark mode'}
          </Button>
        </div>
        <div role="tablist" className="inline-flex gap-1 rounded-lg bg-muted p-1">
          {TABS.map(([id, label]) => (
            <NavLink
              key={id}
              to={`/settings/${id}`}
              role="tab"
              aria-selected={tab === id}
              className={cn('rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors', tab === id && 'bg-background text-foreground shadow-sm')}
            >
              {label}
            </NavLink>
          ))}
        </div>
        {tab === 'permissions' && <ToolPermissions />}
        {tab === 'profile' && <ProfileSettings />}
        {tab === 'providers' && <section className="space-y-3">
          <h2 className="font-medium">Providers</h2>
          {providers.map((p) => (
            <ProviderForm key={`${p.id}-${p.base_url}-${p.hasKey}`} p={p} />
          ))}
          {adding ? (
            <ProviderForm onDone={() => setAdding(false)} />
          ) : (
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Add provider
            </Button>
          )}
        </section>}
      </div>
    </div>
  );
}
