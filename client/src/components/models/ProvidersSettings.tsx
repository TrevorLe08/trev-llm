import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Cloud, Cpu, CreditCard, ExternalLink, Laptop, Play, Plus, Server, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import { loadModels } from '@/state/models.ts';
import { showError, useStore } from '@/state/store.ts';
import type { Provider, ProviderCategory } from '@/types.ts';
import { guessCategory, isPlainRemote } from '@/lib/location';
import { providerIconFor } from '@/lib/model-icons.ts';
import { DEFAULT_PAID_GUARD, formatTokenCount, guardDisabledReasons, paidGuardStatus } from '@/lib/paid-guard.ts';
import { COMPATIBLE_PRESETS, PROVIDER_CATALOG, matchPreset, type ProviderPreset } from '@/lib/provider-presets.ts';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import { IconView, ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const loadProviders = () => queryClient.invalidateQueries({ queryKey: providersQuery.queryKey });

export type TestStatus = { kind: 'busy' } | { kind: 'ok'; count: number; text: string } | { kind: 'error'; text: string };
type GroupFilter = 'all' | ProviderCategory;
type ModalState =
  | null
  | { mode: 'add'; preset: ProviderPreset }
  | { mode: 'list'; preset: ProviderPreset };

const GROUPS = [
  { key: 'cloud', label: 'Cloud Providers', shortLabel: 'Cloud', hint: 'Gateways, tunnels & Colab', Icon: Cloud },
  { key: 'local', label: 'Local Providers', shortLabel: 'Local', hint: 'Runs on this computer', Icon: Laptop },
  { key: 'paid', label: 'API Key Providers', shortLabel: 'Paid', hint: 'Commercial API keys', Icon: CreditCard },
] as const;

export const KIND_URL: Partial<Record<Provider['kind'], string>> = {
  openai: 'http://localhost:20128/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
};

export const URL_HINT: Partial<Record<Provider['kind'], string>> = {
  openai: 'OpenAI-compatible URL, usually ending in /v1.',
  anthropic: "Anthropic Messages API address, without /v1 (Anthropic's own, or a service that speaks the same API).",
  gemini: "Google's API root, without /v1beta. Google's own unless you go through a proxy that speaks Google's API.",
};

export const categoryOf = (p: Provider): ProviderCategory => p.category || guessCategory(p.kind, p.base_url, p.location);

export function displayHost(p: Provider): string {
  if (p.kind === 'llamacpp') return 'Managed locally';
  try {
    return new URL(p.base_url).host || p.base_url;
  } catch {
    return p.base_url;
  }
}

export const isAuthError = (text: string) =>
  /\b(401|403)\b|api[ _-]?key|invalid.*key|unauthorized|unauthenticated|forbidden|refused access|authentication|incorrect api key/i.test(text);

export function ProviderForm({
  p,
  preset,
  status,
  onTest,
  onClearStatus,
  onDone,
  onDeleted,
}: {
  p?: Provider;
  preset?: ProviderPreset;
  status: TestStatus | null;
  onTest?: () => void;
  onClearStatus?: () => void;
  onDone: (saved?: Provider) => void;
  onDeleted?: () => void;
}) {
  const [name, setName] = useState(p?.name ?? (preset?.custom ? '' : preset?.name ?? ''));
  const [kind, setKind] = useState<Provider['kind']>(p?.kind ?? preset?.kind ?? 'openai');
  const [baseUrl, setBaseUrl] = useState(p?.base_url ?? preset?.url ?? 'http://localhost:20128/v1');
  const [key, setKey] = useState('');
  const [icon, setIcon] = useState(p?.icon ?? ''); // '' = guessed from the name and address
  const [category, setCategory] = useState<ProviderCategory | null>(p ? categoryOf(p) : (preset?.category ?? null));
  const resolvedCategory: ProviderCategory = kind === 'llamacpp' ? 'local' : (category ?? guessCategory(kind, baseUrl));
  const where: Provider['location'] = resolvedCategory === 'local' ? 'local' : 'cloud';

  const normalizedUrl = baseUrl.replace(/\/+$/, '');
  const matchedPreset = PROVIDER_CATALOG.find((x) => !x.custom && x.keys && x.kind === kind && x.url === normalizedUrl);

  const save = async (apiKey: string | undefined = key || undefined) => {
    try {
      const saved = await api<Provider>(
        p ? `/providers/${p.id}` : '/providers',
        p ? 'PUT' : 'POST',
        kind === 'llamacpp'
          ? { name, icon, kind }
          : {
              name,
              icon,
              kind,
              base_url: baseUrl,
              api_key: apiKey,
              location: where,
              category: resolvedCategory,
              ...(resolvedCategory === 'paid' && { guard: p?.guard ?? { ...DEFAULT_PAID_GUARD } }),
            },
      );
      setKey('');
      onClearStatus?.();
      toast.success(`Saved ${name}`);
      await loadProviders();
      if (p?.id === useStore.getState().providerId) void loadModels();
      onDone(saved);
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const remove = async () => {
    if (!p || (await ask({ title: `Delete provider "${p.name}"?`, confirm: 'Delete', destructive: true })) === null) return;
    try {
      await api(`/providers/${p.id}`, 'DELETE');
      await loadProviders();
      if (onDeleted) onDeleted();
      else onDone();
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const id = p?.id ?? 'new';

  const connectionFields = (
    <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={`name-${id}`}>Name</Label>
          <div className="flex items-center gap-2">
            <IconPicker
              modal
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
            <Input id={`name-${id}`} autoFocus={!p} value={name} onChange={(e) => setName(e.target.value)} placeholder={preset?.custom ? `e.g. ${preset.name}` : undefined} />
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`kind-${id}`}>Type</Label>
          <Select
            value={kind}
            disabled={p?.kind === 'llamacpp'}
            onValueChange={(v) => {
              const k = v as Provider['kind'];
              setKind(k);
              // the address another type starts with is swapped for this type's; one the user typed stays
              if (k !== 'llamacpp' && (!baseUrl.trim() || Object.values(KIND_URL).includes(normalizedUrl) || PROVIDER_CATALOG.some((x) => x.url && x.url === normalizedUrl))) {
                setBaseUrl(KIND_URL[k]!);
              }
            }}
          >
            <SelectTrigger id={`kind-${id}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="openai">OpenAI-compatible</SelectItem>
              <SelectItem value="anthropic">Anthropic-compatible</SelectItem>
              <SelectItem value="gemini">Google SDK (Gemini)</SelectItem>
              {p?.kind === 'llamacpp' && <SelectItem value="llamacpp">llama.cpp (built-in)</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        {kind === 'llamacpp' ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">
            The app starts llama-server when needed. Choose model folders, GPU and load settings on the{' '}
            <Link to="/models" className="underline">
              Models
            </Link>{' '}
            page.
          </p>
        ) : (
          <>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor={`url-${id}`}>Base URL</Label>
              <Input id={`url-${id}`} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={preset?.placeholderUrl} />
              <p className="text-xs text-muted-foreground">{URL_HINT[kind]}</p>
              {isPlainRemote(baseUrl) && (
                <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> http:// to another machine: the API key and every message cross the network unencrypted. Use https:// if the server supports it.
                </p>
              )}
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor={`category-${id}`}>Category</Label>
              <Select value={resolvedCategory} onValueChange={(v) => setCategory(v as ProviderCategory)}>
                <SelectTrigger id={`category-${id}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="local">Local — runs on this computer (prompts never leave it)</SelectItem>
                  <SelectItem value="cloud">Cloud — gateway, Colab or remote server (sent over the internet)</SelectItem>
                  <SelectItem value="paid">Paid — commercial API with your key (sent over the internet)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Gateways like 9router and Google Colab forward prompts over the internet, so they count as Cloud. Local-only Trevs and mode refuse Cloud and Paid providers.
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
                placeholder={p?.hasKey ? '•••••••• (saved — type to replace)' : matchedPreset ? 'Required' : 'Optional'}
              />
              {matchedPreset?.keys && (
                <p className="text-xs text-muted-foreground">
                  Kept on this computer only, never sent to the browser again.{' '}
                  <a href={matchedPreset.keys} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                    Get an API key from {matchedPreset.name} <ExternalLink className="size-3" />
                  </a>
                </p>
              )}
            </div>
          </>
        )}
      </div>
  );

  const actionsBar = (
    <>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" disabled={!name.trim() || (kind !== 'llamacpp' && !baseUrl.trim())}>
          {p ? 'Save' : 'Add'}
        </Button>
        {p ? (
          <>
            <Button type="button" variant="outline" onClick={onTest} disabled={status?.kind === 'busy'}>
              {status?.kind === 'busy' && <Spinner kind="busy" />} Test connection
            </Button>
            {p.hasKey && (
              <Button type="button" variant="outline" onClick={() => void save('')}>
                Remove API key
              </Button>
            )}
            {p.kind !== 'llamacpp' && (
              <Button type="button" variant="ghost" className="ml-auto text-destructive hover:text-destructive" onClick={() => void remove()}>
                Delete provider
              </Button>
            )}
          </>
        ) : (
          <Button type="button" variant="ghost" onClick={() => onDone()}>
            Cancel
          </Button>
        )}
      </div>
      {status && status.kind !== 'busy' && (
        <p className={`flex items-center gap-1.5 text-sm ${status.kind === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}`}>
          {status.kind === 'ok' ? <CheckCircle2 className="size-4 shrink-0" /> : <XCircle className="size-4 shrink-0" />} <span className="min-w-0 break-words">{status.text}</span>
        </p>
      )}
    </>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && (kind === 'llamacpp' || baseUrl.trim())) void save();
      }}
    >
      <div className="space-y-4">
        {connectionFields}
        {resolvedCategory === 'paid' && (
          <p className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            Default Paid guardrails apply (500K/day, Manual pick only, Agent &amp; loop caps). You can customize all limits right after adding.
          </p>
        )}
        {actionsBar}
      </div>
    </form>
  );
}

function ConnectionStatusPill({ conns, statuses, requiresKey }: { conns: Provider[]; statuses: Record<string, TestStatus>; requiresKey?: boolean }) {
  if (conns.length === 0) {
    return <span className="text-xs text-muted-foreground">No connections</span>;
  }
  const connStatuses = conns.map((c) => statuses[c.id]).filter(Boolean) as TestStatus[];
  if (connStatuses.some((s) => s.kind === 'busy')) {
    return (
      <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
        <Spinner kind="busy" /> Testing…
      </Badge>
    );
  }
  const err = connStatuses.find((s): s is Extract<TestStatus, { kind: 'error' }> => s.kind === 'error');
  if (err) {
    return (
      <Badge variant="destructive" className="h-5 bg-destructive/15 px-1.5 text-[11px] text-destructive dark:bg-destructive/20" title={err.text}>
        <span className="size-1.5 rounded-full bg-current" /> {isAuthError(err.text) ? 'Invalid key' : 'Error'}
      </Badge>
    );
  }
  if (connStatuses.length === conns.length && connStatuses.every((s) => s.kind === 'ok')) {
    const okList = connStatuses as Extract<TestStatus, { kind: 'ok' }>[];
    const label = conns.length === 1 ? `${okList[0].count} ${okList[0].count === 1 ? 'model' : 'models'}` : 'Connected';
    return (
      <Badge variant="success" className="h-5 px-1.5 text-[11px]">
        <span className="size-1.5 rounded-full bg-current" /> {label}
      </Badge>
    );
  }
  if (conns.length === 1 && conns[0].kind === 'llamacpp') {
    return (
      <Badge variant="success" className="h-5 px-1.5 text-[11px]">
        <span className="size-1.5 rounded-full bg-current" /> Ready
      </Badge>
    );
  }
  if (requiresKey && conns.every((c) => !c.hasKey)) {
    return (
      <Badge variant="warning" className="h-5 px-1.5 text-[11px]">
        <span className="size-1.5 rounded-full bg-current" /> Missing key
      </Badge>
    );
  }
  return (
    <Badge variant="success" className="h-5 px-1.5 text-[11px]">
      <span className="size-1.5 rounded-full bg-current" /> Connected
    </Badge>
  );
}

export function PaidGuardBadge({ conns }: { conns: Provider[] }) {
  const paid = conns.filter((c) => categoryOf(c) === 'paid' && c.guard);
  if (!paid.length) return null;
  if (paid.some((c) => paidGuardStatus(c) === 'unrestricted')) {
    return (
      <Badge variant="destructive" className="h-5 bg-destructive/15 px-1.5 text-[11px] text-destructive dark:bg-destructive/20" title="All Paid API guardrails are turned OFF">
        Unrestricted
      </Badge>
    );
  }
  const reduced = paid.find((c) => paidGuardStatus(c) === 'reduced');
  if (reduced?.guard) {
    return (
      <Badge variant="destructive" className="h-5 bg-destructive/10 px-1.5 text-[11px] text-destructive" title={guardDisabledReasons(reduced.guard).join(' · ')}>
        Guards reduced
      </Badge>
    );
  }
  const topQuota = paid
    .map((c) => c.dailyUsage)
    .filter((u): u is NonNullable<Provider['dailyUsage']> => !!u && u.limit > 0 && u.ratio >= 0.8)
    .sort((a, b) => b.ratio - a.ratio)[0];
  if (topQuota) {
    return (
      <Badge variant={topQuota.ratio >= 1 ? 'destructive' : 'warning'} className="h-5 px-1.5 text-[11px]" title={`${formatTokenCount(topQuota.used)} / ${formatTokenCount(topQuota.limit)} tokens today`}>
        {topQuota.ratio >= 1 ? 'Quota hit' : `Quota ${Math.round(topQuota.ratio * 100)}%`}
      </Badge>
    );
  }
  return null;
}

export function SingleStatusBadge({ provider, status }: { provider: Provider; status?: TestStatus }) {
  if (status?.kind === 'busy') {
    return (
      <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
        <Spinner kind="busy" /> Testing…
      </Badge>
    );
  }
  if (status?.kind === 'ok') {
    return (
      <Badge variant="success" className="h-5 px-1.5 text-[11px]">
        <span className="size-1.5 rounded-full bg-current" /> {status.count} {status.count === 1 ? 'model' : 'models'}
      </Badge>
    );
  }
  if (status?.kind === 'error') {
    return (
      <Badge variant="destructive" className="h-5 bg-destructive/15 px-1.5 text-[11px] text-destructive dark:bg-destructive/20" title={status.text}>
        <span className="size-1.5 rounded-full bg-current" /> {isAuthError(status.text) ? 'Invalid key' : 'Error'}
      </Badge>
    );
  }
  if (provider.kind === 'llamacpp') {
    return (
      <Badge variant="success" className="h-5 px-1.5 text-[11px]">
        <span className="size-1.5 rounded-full bg-current" /> Ready
      </Badge>
    );
  }
  return (
    <Badge variant={provider.hasKey ? 'secondary' : 'outline'} className={cn('h-5 px-1.5 text-[11px]', !provider.hasKey && 'text-muted-foreground')}>
      {provider.hasKey ? 'Key saved' : 'No key'}
    </Badge>
  );
}

export function ProvidersSettings() {
  const navigate = useNavigate();
  const { data: providers = [] } = useQuery(providersQuery);
  const [statuses, setStatuses] = useState<Record<string, TestStatus>>({});
  const [testingGroup, setTestingGroup] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<GroupFilter>('all');
  const [modal, setModal] = useState<ModalState>(null);

  const grouped: Record<ProviderCategory, Provider[]> = { cloud: [], local: [], paid: [] };
  for (const p of providers) grouped[categoryOf(p)].push(p);

  const testOne = async (id: string) => {
    setStatuses((s) => ({ ...s, [id]: { kind: 'busy' } }));
    type Result = { ok: boolean; count?: number; error?: string };
    const r = await api<Result>(`/providers/${id}/test`, 'POST').catch((e: Error): Result => ({ ok: false, error: e.message }));
    setStatuses((s) => ({
      ...s,
      [id]: r.ok ? { kind: 'ok', count: r.count ?? 0, text: `Connected, ${r.count ?? 0} models` } : { kind: 'error', text: r.error ?? 'Error' },
    }));
  };

  const testGroup = async (key: ProviderCategory) => {
    const list = grouped[key];
    if (!list.length || testingGroup[key]) return;
    setTestingGroup((g) => ({ ...g, [key]: true }));
    try {
      await Promise.allSettled(list.map((p) => testOne(p.id)));
    } finally {
      setTestingGroup((g) => ({ ...g, [key]: false }));
    }
  };

  const openPreset = (preset: ProviderPreset, conns: Provider[]) => {
    if (conns.length === 0) setModal({ mode: 'add', preset });
    else if (conns.length === 1) navigate(`/settings/providers/${conns[0].id}`);
    else setModal({ mode: 'list', preset });
  };

  const renderPresetCard = (preset: ProviderPreset) => {
    const conns = providers.filter((p) => matchPreset(p) === preset.id && categoryOf(p) === preset.category);
    const single = conns.length === 1 ? conns[0] : null;
    const isBusy = conns.some((c) => statuses[c.id]?.kind === 'busy');
    const cardErr = conns.map((c) => statuses[c.id]).find((s): s is Extract<TestStatus, { kind: 'error' }> => s?.kind === 'error');
    const title = single && single.name !== preset.name ? single.name : preset.name;
    const showGenericServer = preset.genericIcon && (!single || !single.icon);
    const showBuiltinCpu = preset.kind === 'llamacpp' && (!single || !single.icon);
    const hasUnrestricted = conns.some((c) => paidGuardStatus(c) === 'unrestricted');

    return (
      <div
        key={preset.id}
        role="button"
        tabIndex={0}
        onClick={() => openPreset(preset, conns)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPreset(preset, conns);
          }
        }}
        className={cn(
          'group relative flex cursor-pointer items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-left shadow-xs transition-colors hover:border-foreground/25 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
          (cardErr || hasUnrestricted) && 'border-destructive/50',
        )}
      >
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
          {showBuiltinCpu ? (
            <Cpu className="size-4 text-muted-foreground" />
          ) : showGenericServer ? (
            <Server className="size-4 text-muted-foreground" />
          ) : (
            <ProviderIcon
              provider={single ?? { name: preset.name, base_url: preset.url, kind: preset.kind, icon: '' }}
              className="size-5"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium leading-tight">{title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <ConnectionStatusPill conns={conns} statuses={statuses} requiresKey={Boolean(preset.keys)} />
            <PaidGuardBadge conns={conns} />
            {preset.tag && (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal text-muted-foreground">
                {preset.tag}
              </Badge>
            )}
          </div>
          {cardErr && (
            <p className="mt-1 truncate text-[11px] text-destructive" title={cardErr.text}>
              {cardErr.text}
            </p>
          )}
        </div>
        {conns.length > 0 && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
            disabled={isBusy}
            aria-label={`Test ${title}`}
            title="Test connection"
            onClick={(e) => {
              e.stopPropagation();
              void Promise.allSettled(conns.map((c) => testOne(c.id)));
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {isBusy ? <Spinner kind="busy" /> : <Play className="size-3.5" />}
          </Button>
        )}
      </div>
    );
  };

  const renderCustomCard = (p: Provider) => {
    const st = statuses[p.id];
    const isBusy = st?.kind === 'busy';
    const cardErr = st?.kind === 'error' ? st : undefined;
    const hasUnrestricted = paidGuardStatus(p) === 'unrestricted';
    return (
      <div
        key={p.id}
        role="button"
        tabIndex={0}
        onClick={() => navigate(`/settings/providers/${p.id}`)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigate(`/settings/providers/${p.id}`);
          }
        }}
        className={cn(
          'group relative flex cursor-pointer items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-left shadow-xs transition-colors hover:border-foreground/25 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
          (cardErr || hasUnrestricted) && 'border-destructive/50',
        )}
      >
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
          <ProviderIcon provider={p} className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium leading-tight">{p.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <ConnectionStatusPill conns={[p]} statuses={statuses} />
            <PaidGuardBadge conns={[p]} />
          </div>
          {cardErr && (
            <p className="mt-1 truncate text-[11px] text-destructive" title={cardErr.text}>
              {cardErr.text}
            </p>
          )}
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
          disabled={isBusy}
          aria-label={`Test ${p.name}`}
          title="Test connection"
          onClick={(e) => {
            e.stopPropagation();
            void testOne(p.id);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {isBusy ? <Spinner kind="busy" /> : <Play className="size-3.5" />}
        </Button>
      </div>
    );
  };

  const visibleGroups = filter === 'all' ? GROUPS : GROUPS.filter((g) => g.key === filter);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-baseline gap-2">
            <h2 className="font-medium">Providers</h2>
            <span className="text-xs text-muted-foreground">{providers.length} configured</span>
          </div>
          <div role="tablist" aria-label="Filter providers" className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              onClick={() => setFilter('all')}
              className={cn(
                'cursor-pointer rounded-md px-2.5 py-1 font-medium text-muted-foreground transition-colors',
                filter === 'all' && 'bg-background text-foreground shadow-xs',
              )}
            >
              All ({providers.length})
            </button>
            {GROUPS.map(({ key, shortLabel }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={cn(
                  'cursor-pointer rounded-md px-2.5 py-1 font-medium text-muted-foreground transition-colors',
                  filter === key && 'bg-background text-foreground shadow-xs',
                )}
              >
                {shortLabel} ({grouped[key].length})
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          onClick={() => setModal({ mode: 'add', preset: COMPATIBLE_PRESETS.anthropic })}
          className="h-9 gap-2 rounded-lg border border-transparent bg-[#d97757] px-3.5 font-medium text-white shadow-xs hover:bg-[#c86646]"
        >
          <Plus className="size-4" />
          <IconView icon={{ logo: 'anthropic' }} className="size-4" />
          <span>Add Anthropic Compatible</span>
        </Button>
        <Button
          type="button"
          onClick={() => setModal({ mode: 'add', preset: COMPATIBLE_PRESETS.openai })}
          className="h-9 gap-2 rounded-lg border border-border bg-white px-3.5 font-medium text-zinc-950 shadow-xs hover:bg-zinc-100 dark:border-transparent"
        >
          <Plus className="size-4" />
          <IconView icon={{ logo: 'openai' }} className="size-4" />
          <span>Add OpenAI Compatible</span>
        </Button>
        <Button
          type="button"
          onClick={() => setModal({ mode: 'add', preset: COMPATIBLE_PRESETS.gemini })}
          className="h-9 gap-2 rounded-lg border border-transparent bg-[#1a73e8] px-3.5 font-medium text-white shadow-xs hover:bg-[#1557b0]"
        >
          <Plus className="size-4" />
          <span className="flex size-5 items-center justify-center rounded-full bg-white">
            <IconView icon={{ logo: 'gemini' }} className="size-3.5" />
          </span>
          <span>Add Google Compatible</span>
        </Button>
      </div>

      <div className="space-y-7">
        {visibleGroups.map(({ key, label, hint, Icon }) => {
          const catalog = PROVIDER_CATALOG.filter((p) => p.category === key);
          const customs = grouped[key].filter((p) => {
            const matched = matchPreset(p);
            const preset = matched ? PROVIDER_CATALOG.find((x) => x.id === matched) : undefined;
            return !preset || preset.category !== key;
          });
          const hasConfigured = grouped[key].length > 0;
          const isTesting = !!testingGroup[key];

          return (
            <div key={key} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon className="size-4 text-muted-foreground" />
                  <h3 className="text-base font-semibold tracking-tight">{label}</h3>
                  <span className="text-xs text-muted-foreground">· {hint}</span>
                </div>
                <Button variant="outline" size="sm" onClick={() => void testGroup(key)} disabled={!hasConfigured || isTesting}>
                  {isTesting ? <Spinner kind="busy" /> : <Play className="size-3.5" />} Test All
                </Button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {catalog.map(renderPresetCard)}
                {customs.map(renderCustomCard)}
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={modal !== null} onOpenChange={(o) => !o && setModal(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {modal?.mode === 'list' && (() => {
            const conns = providers.filter((p) => matchPreset(p) === modal.preset.id && categoryOf(p) === modal.preset.category);
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2.5">
                    {modal.preset.genericIcon ? (
                      <Server className="size-5 text-muted-foreground" />
                    ) : (
                      <ProviderIcon provider={{ name: modal.preset.name, base_url: modal.preset.url, kind: modal.preset.kind, icon: '' }} className="size-5" />
                    )}
                    <span>{modal.preset.name} connections</span>
                  </DialogTitle>
                  <DialogDescription>Select a connection to edit or test, or add another one.</DialogDescription>
                </DialogHeader>
                <div className="space-y-2">
                  {conns.map((c) => {
                    const st = statuses[c.id];
                    return (
                      <div
                        key={c.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setModal(null);
                          navigate(`/settings/providers/${c.id}`);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setModal(null);
                            navigate(`/settings/providers/${c.id}`);
                          }
                        }}
                        className="flex cursor-pointer items-center gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:border-foreground/25 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        <ProviderIcon provider={c} className="size-5 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{c.name}</div>
                          <div className="truncate text-xs text-muted-foreground">{displayHost(c)}</div>
                        </div>
                        <PaidGuardBadge conns={[c]} />
                        <SingleStatusBadge provider={c} status={st} />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                          disabled={st?.kind === 'busy'}
                          aria-label={`Test ${c.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void testOne(c.id);
                          }}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          {st?.kind === 'busy' ? <Spinner kind="busy" /> : <Play className="size-3.5" />}
                        </Button>
                      </div>
                    );
                  })}
                </div>
                {modal.preset.kind !== 'llamacpp' && (
                  <div className="flex justify-end pt-1">
                    <Button type="button" size="sm" onClick={() => setModal({ mode: 'add', preset: modal.preset })}>
                      <Plus className="size-3.5" /> Add connection
                    </Button>
                  </div>
                )}
              </>
            );
          })()}

          {modal?.mode === 'add' && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5">
                  {modal.preset.genericIcon ? (
                    <Server className="size-5 text-muted-foreground" />
                  ) : (
                    <ProviderIcon provider={{ name: modal.preset.name, base_url: modal.preset.url, kind: modal.preset.kind, icon: '' }} className="size-5" />
                  )}
                  <span>Add {modal.preset.name}</span>
                </DialogTitle>
                <DialogDescription className="sr-only">Configure and add {modal.preset.name} provider.</DialogDescription>
              </DialogHeader>
              <ProviderForm
                key={modal.preset.id}
                preset={modal.preset}
                status={null}
                onDone={(created) => {
                  setModal(null);
                  if (created) navigate(`/settings/providers/${created.id}`);
                }}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
