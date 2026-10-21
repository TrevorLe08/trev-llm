import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Moon, Plus, Sun, XCircle } from 'lucide-react';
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
import { PersonalizationSettings } from '@/components/profile/Personalization.tsx';
import { cn } from '@/lib/utils';
import { guessLocation, isPlainRemote } from '@/lib/location';
import { PrivacySettings } from '@/components/privacy/PrivacySettings.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import { providerIconFor } from '@/lib/model-icons.ts';
import { toast } from 'sonner';

type Status = { kind: 'busy' } | { kind: 'ok' | 'error'; text: string } | null;

// AI companies used directly with your own API key. All take OpenAI-style requests; the server smooths over the
// differences (server/src/models/vendors.ts) and knows them by address.
const PRESETS = [
  { name: 'OpenAI', url: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  { name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey' },
  { name: 'Anthropic Claude', url: 'https://api.anthropic.com/v1', keys: 'https://platform.claude.com/settings/keys' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/keys' },
];
const OTHER = 'Other'; // any OpenAI-compatible server; starts at 9router's address

function ProviderForm({ p, onDone }: { p?: Provider; onDone?: () => void }) {
  const [name, setName] = useState(p?.name ?? '');
  const [kind, setKind] = useState<Provider['kind']>(p?.kind ?? 'openai');
  const [baseUrl, setBaseUrl] = useState(p?.base_url ?? 'http://localhost:20128/v1');
  const [key, setKey] = useState('');
  const [icon, setIcon] = useState(p?.icon ?? ''); // '' = guessed from the name and address
  const [location, setLocation] = useState<Provider['location'] | null>(p?.location ?? null); // null: follow the guess
  const where = kind === 'llamacpp' ? 'local' : (location ?? guessLocation(kind, baseUrl));
  const [status, setStatus] = useState<Status>(null);
  const preset = kind === 'openai' ? PRESETS.find((x) => x.url === baseUrl.replace(/\/+$/, '')) : undefined;
  const id = p?.id ?? 'new';

  const save = async (apiKey: string | undefined = key || undefined) => {
    try {
      await api(p ? `/providers/${p.id}` : '/providers', p ? 'PUT' : 'POST', kind === 'llamacpp' ? { name, icon, kind } : { name, icon, kind, base_url: baseUrl, api_key: apiKey, location: where });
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
      {!p && (
        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="service-new">Service</Label>
          <Select
            value={preset?.name ?? OTHER}
            onValueChange={(v) => {
              const x = PRESETS.find((y) => y.name === v);
              setName(x?.name ?? '');
              setKind('openai');
              setBaseUrl(x?.url ?? 'http://localhost:20128/v1');
              setLocation(x ? 'cloud' : null);
            }}
          >
            <SelectTrigger id="service-new" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESETS.map((x) => (
                <SelectItem key={x.name} value={x.name}>
                  {x.name}
                </SelectItem>
              ))}
              <SelectItem value={OTHER}>Other (9router or another server)</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Pick a company to use your own API key with it; Other fills in 9router's address.</p>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={`name-${id}`}>Name</Label>
          <div className="flex items-center gap-2">
            <IconPicker
              name={name || 'new provider'}
              icon={icon}
              guess={providerIconFor({ name, base_url: baseUrl, kind })}
              onPick={async (v) => {
                setIcon(v ?? '');
                if (!p) return; // a new provider saves it with Add
                try {
                  await api(`/providers/${p.id}/icon`, 'PUT', { icon: v });
                  await loadProviders();
                } catch (e) {
                  showError((e as Error).message);
                }
              }}
            />
            <Input id={`name-${id}`} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`kind-${id}`}>Type</Label>
          <Select value={kind} onValueChange={(v) => setKind(v as Provider['kind'])}>
            <SelectTrigger id={`kind-${id}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="openai">OpenAI-compatible</SelectItem>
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
          {isPlainRemote(baseUrl) && (
            <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> http:// to another machine: the API key and every message cross the network unencrypted. Use https:// if the server supports it.
            </p>
          )}
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor={`where-${id}`}>Where it runs</Label>
          <Select value={where} onValueChange={(v) => setLocation(v as Provider['location'])}>
            <SelectTrigger id={`where-${id}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="local">This computer (local): prompts never leave it</SelectItem>
              <SelectItem value="cloud">Internet (cloud): messages and files are sent out</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Gateways like 9router run on this computer but forward to online models, so they count as cloud. Local-only projects and mode refuse cloud providers.
          </p>
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor={`key-${id}`}>API key</Label>
          <Input
            id={`key-${id}`}
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={p?.hasKey ? '•••••••• (saved — type to replace)' : preset ? 'Required' : 'Optional'}
          />
          {preset && (
            <p className="text-xs text-muted-foreground">
              Kept on this computer only, never sent to the browser again.{' '}
              <a href={preset.keys} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                Get an API key from {preset.name} <ExternalLink className="size-3" />
              </a>
            </p>
          )}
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
  ['privacy', 'Privacy'],
  ['profile', 'Profile'],
  ['personalization', 'Personalization'],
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
        {tab === 'privacy' && <PrivacySettings />}
        {tab === 'profile' && <ProfileSettings />}
        {tab === 'personalization' && <PersonalizationSettings />}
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
