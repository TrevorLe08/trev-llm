import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Moon, Plus, Sun, XCircle } from 'lucide-react';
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
import { AppearanceSettings } from '@/components/profile/Appearance.tsx';
import { StorageSettings } from '@/components/profile/StorageSettings.tsx';
import { cn } from '@/lib/utils';
import { guessLocation, isPlainRemote } from '@/lib/location';
import { PrivacySettings } from '@/components/privacy/PrivacySettings.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import { providerIconFor } from '@/lib/model-icons.ts';
import { toast } from 'sonner';

type Status = { kind: 'busy' } | { kind: 'ok' | 'error'; text: string } | null;

// AI companies used directly with your own API key, each through the API it speaks best: Claude through Anthropic's
// own, Gemini through Google's SDK, the rest OpenAI-style (server/src/models/anthropic.ts, gemini.ts, vendors.ts).
const PRESETS: { name: string; kind: Provider['kind']; url: string; keys: string }[] = [
  { name: 'OpenAI', kind: 'openai', url: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  { name: 'Google Gemini', kind: 'gemini', url: 'https://generativelanguage.googleapis.com', keys: 'https://aistudio.google.com/apikey' },
  { name: 'Anthropic Claude', kind: 'anthropic', url: 'https://api.anthropic.com', keys: 'https://platform.claude.com/settings/keys' },
  { name: 'OpenRouter', kind: 'openai', url: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/keys' },
];
const OTHER = 'Other'; // any OpenAI-compatible server; starts at 9router's address
// Each type's usual address, filled in when the type is picked over another type's usual address; and what to type
const KIND_URL: Partial<Record<Provider['kind'], string>> = { openai: 'http://localhost:20128/v1', anthropic: 'https://api.anthropic.com', gemini: 'https://generativelanguage.googleapis.com' };
const URL_HINT: Partial<Record<Provider['kind'], string>> = {
  openai: 'OpenAI-compatible URL, usually ending in /v1.',
  anthropic: "Anthropic Messages API address, without /v1 (Anthropic's own, or a service that speaks the same API).",
  gemini: "Google's API root, without /v1beta. Google's own unless you go through a proxy that speaks Google's API.",
};

function ProviderForm({ p, onDone }: { p?: Provider; onDone?: () => void }) {
  const [name, setName] = useState(p?.name ?? '');
  const [kind, setKind] = useState<Provider['kind']>(p?.kind ?? 'openai');
  const [baseUrl, setBaseUrl] = useState(p?.base_url ?? 'http://localhost:20128/v1');
  const [key, setKey] = useState('');
  const [icon, setIcon] = useState(p?.icon ?? ''); // '' = guessed from the name and address
  const [location, setLocation] = useState<Provider['location'] | null>(p?.location ?? null); // null: follow the guess
  const where = kind === 'llamacpp' ? 'local' : (location ?? guessLocation(kind, baseUrl));
  const [status, setStatus] = useState<Status>(null);
  const preset = PRESETS.find((x) => x.kind === kind && x.url === baseUrl.replace(/\/+$/, ''));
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
              setKind(x?.kind ?? 'openai');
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
          <Select
            value={kind}
            onValueChange={(v) => {
              const k = v as Provider['kind'];
              setKind(k);
              // the address another type starts with is swapped for this type's; one the user typed stays
              if (k !== 'llamacpp' && (!baseUrl.trim() || Object.values(KIND_URL).includes(baseUrl.replace(/\/+$/, '')) || PRESETS.some((x) => x.url === baseUrl.replace(/\/+$/, '')))) setBaseUrl(KIND_URL[k]!);
            }}
          >
            <SelectTrigger id={`kind-${id}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="openai">OpenAI-compatible</SelectItem>
              <SelectItem value="anthropic">Anthropic-compatible</SelectItem>
              <SelectItem value="gemini">Google SDK (Gemini)</SelectItem>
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
          <p className="text-xs text-muted-foreground">{URL_HINT[kind]}</p>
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
            Gateways like 9router run on this computer but forward to online models, so they count as cloud. Local-only Trevs and mode refuse cloud providers.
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
              {status?.kind === 'busy' && <Spinner kind="busy" />} Test connection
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
  ['appearance', 'Appearance'],
  ['storage', 'Storage'],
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
            <p className="text-sm text-muted-foreground">Model connections, tool permissions, appearance and where your data is kept.</p>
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
        {tab === 'appearance' && <AppearanceSettings />}
        {tab === 'storage' && <StorageSettings />}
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
