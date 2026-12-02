import { Fragment, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  MessageSquare,
  MoreHorizontal,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { modelsQuery, providersQuery, queryClient, refreshModels, removedModelsQuery, usageQuery } from '@/api/queries.ts';
import { loadModels, setHidden, setModel, setProvider, setRemoved } from '@/state/models.ts';
import { guard as runGuarded, showError, useStore } from '@/state/store.ts';
import type { ModelInfo, PaidGuard, Provider, ProviderCategory } from '@/types.ts';
import { guessCategory, isPlainRemote } from '@/lib/location';
import { providerIconFor } from '@/lib/model-icons.ts';
import { modelLabel } from '@/lib/model-name.ts';
import { DEFAULT_PAID_GUARD, dailyQuotaRemaining, formatTokenCount, paidGuardStatus } from '@/lib/paid-guard.ts';
import { PROVIDER_CATALOG } from '@/lib/provider-presets.ts';
import { compact } from '@/lib/usage.ts';
import { cn } from '@/lib/utils';
import { ask } from '@/components/layout/AskDialog.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import ModelIcon, { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import {
  KIND_URL,
  PaidGuardBadge,
  SingleStatusBadge,
  URL_HINT,
  categoryOf,
  displayHost,
  type TestStatus,
} from '@/components/models/ProvidersSettings.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Pager from '@/components/ui/pager.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const PAGE = 20;

const KIND_LABEL: Record<Provider['kind'], string> = {
  openai: 'OpenAI-compatible',
  anthropic: 'Anthropic-compatible',
  gemini: 'Google SDK',
  llamacpp: 'llama.cpp',
};

const CATEGORY_LABEL: Record<ProviderCategory, string> = {
  local: 'Local',
  cloud: 'Cloud',
  paid: 'Paid',
};

type DetailTab = 'connection' | 'models' | 'guardrails';
type CatalogFilter = 'all' | 'visible' | 'hidden' | 'custom' | 'removed';

const loadProviders = () => queryClient.invalidateQueries({ queryKey: providersQuery.queryKey });

const SettingRow = ({ id, title, help, children }: { id: string; title: string; help: ReactNode; children: ReactNode }) => (
  <div className="flex flex-wrap items-start justify-between gap-4 py-4 sm:flex-nowrap">
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{title}</Label>
      <p className="text-xs text-muted-foreground">{help}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

function ProviderUsageStrip({ providerId }: { providerId: string }) {
  const { data: report } = useQuery(usageQuery('30d', 0, { q: '', kind: [], provider: [providerId], model: [] }));
  const totals = report?.totals;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">30-day usage</h2>
        <Link to="/usage" className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
          Open Usage <ArrowUpRight className="size-3.5" />
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border bg-card px-4 py-3 shadow-xs">
          <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Requests</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{(totals?.requests ?? 0).toLocaleString()}</div>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3 shadow-xs">
          <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Input</div>
          <div className="mt-1 text-2xl font-semibold text-orange-600 tabular-nums dark:text-orange-400">{compact(totals?.input ?? 0)}</div>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3 shadow-xs">
          <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Cached</div>
          <div className="mt-1 text-2xl font-semibold text-sky-600 tabular-nums dark:text-sky-400">{compact(totals?.cached ?? 0)}</div>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3 shadow-xs">
          <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Output</div>
          <div className="mt-1 text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">{compact(totals?.output ?? 0)}</div>
        </div>
      </div>
    </section>
  );
}

function ConnectionTab({ provider, onSaved }: { provider: Provider; onSaved: () => void }) {
  const initialCategory = categoryOf(provider);
  const [name, setName] = useState(provider.name);
  const [kind, setKind] = useState<Provider['kind']>(provider.kind);
  const [baseUrl, setBaseUrl] = useState(provider.base_url);
  const [key, setKey] = useState('');
  const [icon, setIcon] = useState(provider.icon ?? '');
  const [category, setCategory] = useState<ProviderCategory>(initialCategory);
  const [saving, setSaving] = useState(false);

  const resolvedCategory: ProviderCategory = kind === 'llamacpp' ? 'local' : category;
  const where: Provider['location'] = resolvedCategory === 'local' ? 'local' : 'cloud';
  const normalizedUrl = baseUrl.replace(/\/+$/, '');
  const matchedPreset = PROVIDER_CATALOG.find((x) => !x.custom && x.keys && x.kind === kind && x.url === normalizedUrl);

  const isDirty =
    name !== provider.name ||
    kind !== provider.kind ||
    (kind !== 'llamacpp' && baseUrl !== provider.base_url) ||
    (kind !== 'llamacpp' && resolvedCategory !== initialCategory) ||
    key.length > 0;

  const canSave = !!name.trim() && (kind === 'llamacpp' || !!baseUrl.trim()) && !saving && isDirty;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || (kind !== 'llamacpp' && !baseUrl.trim())) return;
    setSaving(true);
    try {
      await api<Provider>(
        `/providers/${provider.id}`,
        'PUT',
        kind === 'llamacpp'
          ? { name: name.trim(), icon, kind }
          : {
              name: name.trim(),
              icon,
              kind,
              base_url: baseUrl.trim(),
              api_key: key || undefined,
              location: where,
              category: resolvedCategory,
              ...(resolvedCategory === 'paid' && { guard: provider.guard ?? { ...DEFAULT_PAID_GUARD } }),
            },
      );
      setKey('');
      onSaved();
      toast.success(`Saved ${name.trim()}`);
      await loadProviders();
      if (provider.id === useStore.getState().providerId) void loadModels();
    } catch (err) {
      showError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={(e) => void save(e)} className="space-y-5 rounded-xl border bg-card p-5 shadow-xs">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="conn-name">Name</Label>
            <div className="flex items-center gap-2">
              <IconPicker
                modal
                name={name || 'provider'}
                icon={icon}
                guess={providerIconFor({ name, base_url: baseUrl, kind })}
                onPick={async (v) => {
                  setIcon(v ?? '');
                  try {
                    await api(`/providers/${provider.id}/icon`, 'PUT', { icon: v });
                    await loadProviders();
                  } catch (err) {
                    showError((err as Error).message);
                  }
                }}
              />
              <Input id="conn-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="conn-kind">Type</Label>
            <Select
              value={kind}
              disabled={provider.kind === 'llamacpp'}
              onValueChange={(v) => {
                const k = v as Provider['kind'];
                setKind(k);
                if (k !== 'llamacpp' && (!baseUrl.trim() || Object.values(KIND_URL).includes(normalizedUrl) || PROVIDER_CATALOG.some((x) => x.url && x.url === normalizedUrl))) {
                  setBaseUrl(KIND_URL[k]!);
                }
                if (k !== 'llamacpp') {
                  setCategory((prev) => prev || guessCategory(k, KIND_URL[k] ?? baseUrl));
                }
              }}
            >
              <SelectTrigger id="conn-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="openai">OpenAI-compatible</SelectItem>
                <SelectItem value="anthropic">Anthropic-compatible</SelectItem>
                <SelectItem value="gemini">Google SDK (Gemini)</SelectItem>
                {provider.kind === 'llamacpp' && <SelectItem value="llamacpp">llama.cpp (built-in)</SelectItem>}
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
                <Label htmlFor="conn-url">Base URL</Label>
                <Input id="conn-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
                <p className="text-xs text-muted-foreground">{URL_HINT[kind]}</p>
                {isPlainRemote(baseUrl) && (
                  <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> http:// to another machine: the API key and every message cross the network unencrypted. Use https:// if the server supports it.
                  </p>
                )}
              </div>

              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="conn-category">Category</Label>
                <Select value={resolvedCategory} onValueChange={(v) => setCategory(v as ProviderCategory)}>
                  <SelectTrigger id="conn-category" className="w-full">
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
                <Label htmlFor="conn-key">API key</Label>
                <Input
                  id="conn-key"
                  type="password"
                  autoComplete="off"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={provider.hasKey ? '•••••••• (saved — type to replace)' : matchedPreset ? 'Required' : 'Optional'}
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

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <span className="text-xs text-muted-foreground">{isDirty ? 'You have unsaved changes.' : 'Changes apply immediately after saving.'}</span>
          <Button type="submit" disabled={!canSave}>
            {saving && <Spinner kind="busy" />} Save changes
          </Button>
        </div>
      </form>

      <ProviderUsageStrip providerId={provider.id} />
    </div>
  );
}

function GuardrailsTab({ provider }: { provider: Provider }) {
  const [draft, setDraft] = useState<PaidGuard>(() => provider.guard ?? { ...DEFAULT_PAID_GUARD });
  const [saving, setSaving] = useState(false);

  const patch = (v: Partial<PaidGuard>) => setDraft((g) => ({ ...g, ...v }));
  const nonNeg = (v: string, max: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0;
  };

  const toggleUnrestricted = async (on: boolean) => {
    if (!on) return patch({ unrestricted: false });
    const ok = await ask({
      title: 'Enable Unrestricted mode?',
      description:
        'All Paid API protections will be turned OFF: no daily token limit, no Agent default caps, no large-prompt confirmation, no burst/loop guard, and background/Auto calls allowed. A red warning banner will stay visible whenever this key is selected.',
      confirm: 'Enable Unrestricted',
      destructive: true,
    });
    if (ok !== null) patch({ unrestricted: true });
  };

  const isDirty = JSON.stringify(draft) !== JSON.stringify(provider.guard ?? DEFAULT_PAID_GUARD);
  const quota = provider.dailyUsage ? dailyQuotaRemaining(provider.dailyUsage.used, draft.dailyTokenLimit) : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api<Provider>(`/providers/${provider.id}`, 'PUT', {
        name: provider.name,
        icon: provider.icon ?? '',
        kind: provider.kind,
        base_url: provider.base_url,
        location: provider.location,
        category: categoryOf(provider),
        guard: draft,
      });
      toast.success('Saved guardrails');
      await loadProviders();
      if (provider.id === useStore.getState().providerId) void loadModels();
    } catch (err) {
      showError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-5">
      {quota && !draft.unrestricted && draft.dailyTokenLimit > 0 && (
        <div className="space-y-2 rounded-xl border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Today&apos;s remaining tokens</span>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span
                className={cn(
                  'text-base font-semibold',
                  quota.state === 'exhausted' ? 'text-destructive' : quota.state === 'warn' ? 'text-amber-500' : 'text-foreground',
                )}
              >
                {formatTokenCount(quota.remaining)}
              </span>
              <span className="text-xs text-muted-foreground">
                / {formatTokenCount(quota.limit)} left ({quota.remainingPct}%)
              </span>
            </div>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                'h-full rounded-full transition-[width]',
                quota.state === 'exhausted' ? 'bg-destructive' : quota.state === 'warn' ? 'bg-amber-500' : 'bg-primary',
              )}
              style={{ width: `${quota.remainingPct}%` }}
            />
          </div>
          {quota.used > 0 && (
            <p className="text-[11px] text-muted-foreground tabular-nums">Used today: {formatTokenCount(quota.used)}</p>
          )}
        </div>
      )}

      <div className={cn('divide-y rounded-xl border bg-card px-5 shadow-xs', draft.unrestricted && 'pointer-events-none opacity-50')}>
        <SettingRow
          id="guard-manual"
          title="Manual pick only"
          help="Blocks Auto and silent background tasks (chat titles, source summaries, search rewrites, implicit subagents)."
        >
          <Switch id="guard-manual" checked={draft.manualOnly} onCheckedChange={(v) => patch({ manualOnly: v })} />
        </SettingRow>

        <SettingRow
          id="guard-daily-on"
          title="Daily token limit"
          help="Uncached input + output per day. Warns at 80%; stops at 100% with a one-time override option. Set 0 or switch off for unlimited."
        >
          <div className="flex items-center gap-3">
            <Input
              id="guard-daily-limit"
              aria-label="Daily token limit"
              type="number"
              min={0}
              step={50_000}
              value={draft.dailyTokenLimit}
              onChange={(e) => patch({ dailyTokenLimit: nonNeg(e.target.value, 1_000_000_000) })}
              className="h-8 w-32 text-right text-xs tabular-nums"
            />
            <Switch
              id="guard-daily-on"
              aria-label="Enable daily token limit"
              checked={draft.dailyTokenLimit > 0}
              onCheckedChange={(on) => patch({ dailyTokenLimit: on ? DEFAULT_PAID_GUARD.dailyTokenLimit : 0 })}
            />
          </div>
        </SettingRow>

        <SettingRow
          id="guard-agent-steps"
          title="Default Agent limits"
          help="Default step and token caps applied when Agent mode starts on this Paid key (0 disables a cap)."
        >
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="guard-agent-steps" className="text-xs font-normal text-muted-foreground">
                Steps
              </Label>
              <Input
                id="guard-agent-steps"
                type="number"
                min={0}
                max={100}
                value={draft.agentDefaultMaxSteps}
                onChange={(e) => patch({ agentDefaultMaxSteps: nonNeg(e.target.value, 100) })}
                className="h-8 w-20 text-right text-xs tabular-nums"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Label htmlFor="guard-agent-tokens" className="text-xs font-normal text-muted-foreground">
                Tokens
              </Label>
              <Input
                id="guard-agent-tokens"
                type="number"
                min={0}
                step={50_000}
                value={draft.agentDefaultMaxTokens}
                onChange={(e) => patch({ agentDefaultMaxTokens: nonNeg(e.target.value, 10_000_000) })}
                className="h-8 w-28 text-right text-xs tabular-nums"
              />
            </div>
          </div>
        </SettingRow>

        <SettingRow
          id="guard-prompt-cap"
          title="Large prompt confirmation"
          help="Asks you to confirm before sending a single prompt larger than this many tokens (0 disables)."
        >
          <div className="flex items-center gap-1.5">
            <Input
              id="guard-prompt-cap"
              type="number"
              min={0}
              step={10_000}
              value={draft.largePromptThreshold}
              onChange={(e) => patch({ largePromptThreshold: nonNeg(e.target.value, 10_000_000) })}
              className="h-8 w-32 text-right text-xs tabular-nums"
            />
            <span className="text-xs text-muted-foreground">tokens</span>
          </div>
        </SettingRow>

        <SettingRow
          id="guard-burst"
          title="Loop & burst guard"
          help="Stops runaway loops automatically after too many requests per minute or consecutive tool errors (0 disables)."
        >
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="guard-burst" className="text-xs font-normal text-muted-foreground">
                Req/min
              </Label>
              <Input
                id="guard-burst"
                type="number"
                min={0}
                max={500}
                value={draft.burstPerMinute}
                onChange={(e) => patch({ burstPerMinute: nonNeg(e.target.value, 500) })}
                className="h-8 w-20 text-right text-xs tabular-nums"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Label htmlFor="guard-errors" className="text-xs font-normal text-muted-foreground">
                Errors
              </Label>
              <Input
                id="guard-errors"
                type="number"
                min={0}
                max={50}
                value={draft.consecutiveToolErrors}
                onChange={(e) => patch({ consecutiveToolErrors: nonNeg(e.target.value, 50) })}
                className="h-8 w-20 text-right text-xs tabular-nums"
              />
            </div>
          </div>
        </SettingRow>
      </div>

      <div className="overflow-hidden rounded-xl border border-destructive/50 bg-card shadow-xs">
        <div className="space-y-2.5 bg-destructive/12 px-5 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="guard-unrestricted" className="font-semibold text-destructive">
                Unrestricted mode
              </Label>
              <p className="text-xs text-foreground/85">Disable all token, Agent, prompt, loop, and Auto/background protections for this Paid key.</p>
            </div>
            <Switch id="guard-unrestricted" checked={draft.unrestricted} onCheckedChange={(v) => void toggleUnrestricted(v)} />
          </div>
          {draft.unrestricted && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
              <AlertTriangle className="size-3.5 shrink-0" />
              All protections are OFF — red warning banners stay active whenever this Paid API key is used.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-5 py-3 shadow-xs">
        <span className="text-xs text-muted-foreground">{isDirty ? 'You have unsaved guardrail changes.' : 'All guardrails saved.'}</span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setDraft({ ...DEFAULT_PAID_GUARD })} disabled={saving}>
            Reset defaults
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner kind="busy" />} Save guardrails
          </Button>
        </div>
      </div>
    </form>
  );
}

function ModelsTab({
  provider,
  models,
  removed,
  modelsError,
  modelsLoading,
  refreshCatalog,
}: {
  provider: Provider;
  models: ModelInfo[];
  removed: string[];
  modelsError: Error | null;
  modelsLoading: boolean;
  refreshCatalog: () => void;
}) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [pg, setPg] = useState({ key: '', n: 0 });
  const [importing, setImporting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [customId, setCustomId] = useState('');
  const [customName, setCustomName] = useState('');
  const [addingCustom, setAddingCustom] = useState(false);

  const importAll = async () => {
    setImporting(true);
    const res = await runGuarded(() => api<{ ok: boolean; restoredRemoved: number; unhidden: number }>(`/providers/${provider.id}/import-all`, 'POST'));
    setImporting(false);
    if (!res) return;
    refreshCatalog();
    toast.success(`Imported all models (${res.restoredRemoved} restored, ${res.unhidden} unhidden)`);
  };

  const addCustomModel = async (e: FormEvent) => {
    e.preventDefault();
    const id = customId.trim();
    if (!id) return;
    setAddingCustom(true);
    const ok = await runGuarded(() =>
      api(`/providers/${provider.id}/custom-models`, 'POST', {
        model: id,
        ...(customName.trim() && { name: customName.trim() }),
      }),
    );
    setAddingCustom(false);
    if (!ok) return;
    setCustomId('');
    setCustomName('');
    setAddOpen(false);
    refreshCatalog();
    toast.success(`Added ${id}`);
  };

  const deleteCustomModel = async (model: string) => {
    const ok = await runGuarded(() => api(`/providers/${provider.id}/custom-models`, 'DELETE', { model }));
    if (ok) refreshCatalog();
  };

  const words = useMemo(() => q.toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const matchesQuery = (text: string) => {
    const hay = text.toLowerCase();
    return words.every((w) => (w.startsWith('-') && w.length > 1 ? !hay.includes(w.slice(1)) : hay.includes(w)));
  };

  const visibleModels = useMemo(() => models.filter((m) => !m.hidden), [models]);
  const hiddenModels = useMemo(() => models.filter((m) => !!m.hidden), [models]);
  const customModels = useMemo(() => models.filter((m) => !!m.custom), [models]);

  const filteredModels = useMemo(() => {
    if (filter === 'removed') return [] as ModelInfo[];
    const base =
      filter === 'visible' ? visibleModels
      : filter === 'hidden' ? hiddenModels
      : filter === 'custom' ? customModels
      : [...models].sort((a, b) => +!!a.hidden - +!!b.hidden);
    return base.filter((m) => matchesQuery(`${m.id} ${m.name ?? ''}`));
  }, [filter, models, visibleModels, hiddenModels, customModels, words]);

  const filteredRemoved = useMemo(
    () => (filter === 'removed' ? removed.filter((id) => matchesQuery(id)) : []),
    [filter, removed, words],
  );

  const filterKey = `${provider.id}\n${q}\n${filter}`;
  const totalItems = filter === 'removed' ? filteredRemoved.length : filteredModels.length;
  const pages = Math.max(1, Math.ceil(totalItems / PAGE));
  const safePage = pg.key === filterKey ? Math.min(pg.n, pages - 1) : 0;
  const pageModels = filteredModels.slice(safePage * PAGE, (safePage + 1) * PAGE);
  const pageRemoved = filteredRemoved.slice(safePage * PAGE, (safePage + 1) * PAGE);

  const toHide = filteredModels.filter((m) => !m.hidden).map((m) => m.id);
  const toShow = filteredModels.filter((m) => m.hidden).map((m) => m.id);

  const filters: [CatalogFilter, string, number][] = [
    ['all', 'All', models.length],
    ['visible', 'Not hidden', visibleModels.length],
    ['hidden', 'Hidden', hiddenModels.length],
    ...(customModels.length > 0 || filter === 'custom' ? ([['custom', 'Custom', customModels.length]] as [CatalogFilter, string, number][]) : []),
    ...(removed.length > 0 || filter === 'removed' ? ([['removed', 'Removed', removed.length]] as [CatalogFilter, string, number][]) : []),
  ];

  return (
    <>
      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="space-y-2.5 border-b bg-muted/20 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64 sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter: words to match, -word to leave out…"
                aria-label="Filter provider models"
                className="pl-8"
              />
            </div>
            <Button variant="outline" size="icon" onClick={refreshCatalog} disabled={modelsLoading} aria-label="Reload model catalog" title="Reload model catalog">
              <RefreshCw className={cn(modelsLoading && 'animate-spin')} />
            </Button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void importAll()} disabled={importing || (!removed.length && !hiddenModels.length)}>
                {importing ? <Spinner kind="busy" /> : <Download />} Import all
              </Button>
              {provider.kind !== 'llamacpp' && (
                <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
                  <Plus /> Add model
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-sm" aria-label="Bulk model actions" title="Bulk model actions">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {filter === 'removed' ? (
                    <DropdownMenuItem disabled={!filteredRemoved.length} onSelect={() => void setRemoved(filteredRemoved, false, provider.id)}>
                      <Undo2 /> Restore shown ({filteredRemoved.length})
                    </DropdownMenuItem>
                  ) : (
                    <>
                      <DropdownMenuItem disabled={!toHide.length} onSelect={() => void setHidden(toHide, true, provider.id)}>
                        <EyeOff /> Hide shown ({toHide.length})
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={!toShow.length} onSelect={() => void setHidden(toShow, false, provider.id)}>
                        <Eye /> Show hidden ({toShow.length})
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={!filteredModels.length}
                        onSelect={async () => {
                          const ok = await ask({
                            title: `Remove ${filteredModels.length} model${filteredModels.length === 1 ? '' : 's'}?`,
                            description: 'They leave every picker and list in this app, Auto included. You can restore them anytime from the Removed filter or with Import all.',
                            confirm: 'Remove',
                            destructive: true,
                          });
                          if (ok !== null) void setRemoved(filteredModels.map((m) => m.id), true, provider.id);
                        }}
                      >
                        <Trash2 /> Remove shown ({filteredModels.length})
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Catalog filter">
              {filters.map(([k, label, count]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={filter === k}
                  onClick={() => setFilter(k)}
                  className={cn(
                    'filter-pill cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
                    filter === k ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground/80 hover:text-foreground',
                  )}
                >
                  {label} <span className="tabular-nums opacity-80">{count}</span>
                </button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {visibleModels.length} visible · {hiddenModels.length} hidden
              {removed.length > 0 ? ` · ${removed.length} removed` : ''}
            </span>
          </div>

          {modelsError && <p className="text-sm text-destructive">{modelsError.message}</p>}
          {modelsLoading && !models.length && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Spinner className="size-3.5" /> Loading models…
            </div>
          )}
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Model</TableHead>
              {filter !== 'removed' && (
                <>
                  <TableHead className="text-right">Context</TableHead>
                  <TableHead>Status</TableHead>
                </>
              )}
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filter === 'removed' ? (
              pageRemoved.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={2} className="py-8 text-center text-muted-foreground">
                    No removed models{q ? ' matching the filter' : ''}
                  </TableCell>
                </TableRow>
              ) : (
                pageRemoved.map((id) => (
                  <TableRow key={id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-2.5">
                        <ModelIcon model={id} className="size-4 shrink-0" />
                        <span className="truncate font-mono text-xs">{id}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <Button variant="outline" size="sm" onClick={() => void setRemoved([id], false, provider.id)}>
                          <Undo2 /> Restore
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )
            ) : pageModels.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  {models.length ? 'No models match the filter' : 'No models'}
                </TableCell>
              </TableRow>
            ) : (
              pageModels.map((m, i) => {
                const label = modelLabel(m.id, m.name);
                return (
                  <Fragment key={m.id}>
                    {filter === 'all' && m.hidden && !pageModels[i - 1]?.hidden && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={4} className="bg-muted/60 py-1.5 pl-4 text-xs font-medium text-muted-foreground">
                          <EyeOff className="mr-1.5 inline size-3.5" /> Hidden: not offered when you chat, Auto skips them
                        </TableCell>
                      </TableRow>
                    )}
                    <TableRow className={cn('group', m.hidden && 'text-muted-foreground [&_img]:opacity-50')}>
                      <TableCell className="pl-4">
                        <div className="flex items-center gap-2.5">
                          <ModelIcon model={m.id} icon={m.icon} className="size-4 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 font-medium">
                              <span>{label}</span>
                              {m.vision && <Eye className="size-3.5 text-emerald-600" aria-label="Vision" />}
                              {m.custom && (
                                <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                                  Custom
                                </Badge>
                              )}
                              <ModelErrorBadge error={m.error} />
                            </div>
                            {label !== m.id && <div className="truncate font-mono text-xs text-muted-foreground">{m.id}</div>}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{m.maxContext ? m.maxContext.toLocaleString() : ''}</TableCell>
                      <TableCell>
                        {m.hidden ? (
                          <Badge variant="outline" className="h-5 px-1.5 text-[11px] text-muted-foreground">
                            Hidden
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">Visible</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                            aria-label={m.hidden ? `Show ${m.id}` : `Hide ${m.id}`}
                            title={m.hidden ? 'Show in model list' : 'Hide from model list'}
                            onClick={() => void setHidden([m.id], !m.hidden, provider.id)}
                          >
                            {m.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`More for ${m.id}`}>
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onSelect={() => {
                                  setProvider(provider.id);
                                  setModel(m.id);
                                  navigate('/');
                                }}
                              >
                                <MessageSquare /> Chat with it
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => {
                                  setProvider(provider.id);
                                  navigate('/models');
                                }}
                              >
                                <SlidersHorizontal /> Open in Models
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onSelect={() => void setHidden([m.id], !m.hidden, provider.id)}>
                                {m.hidden ? <Eye /> : <EyeOff />} {m.hidden ? 'Show in model list' : 'Hide from model list'}
                              </DropdownMenuItem>
                              {m.custom ? (
                                <DropdownMenuItem variant="destructive" onSelect={() => void deleteCustomModel(m.id)}>
                                  <Trash2 /> Delete custom model
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem variant="destructive" onSelect={() => void setRemoved([m.id], true, provider.id)}>
                                  <Trash2 /> Remove from this app
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>

        {pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {safePage * PAGE + 1}–{Math.min((safePage + 1) * PAGE, totalItems)} of {totalItems}
            </span>
            <Pager page={safePage} pages={pages} onPage={(n) => setPg({ key: filterKey, n })} label="Provider models pages" />
          </div>
        )}
      </div>

      <Dialog open={addOpen} onOpenChange={(o) => !addingCustom && setAddOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add custom model</DialogTitle>
            <DialogDescription>Add a model ID directly to {provider.name} even if it is missing from the upstream catalog.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void addCustomModel(e)} className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor="custom-model-id">Model ID</Label>
              <Input
                id="custom-model-id"
                autoFocus
                value={customId}
                onChange={(e) => setCustomId(e.target.value)}
                placeholder="e.g. gpt-5-mini or vendor/model"
                className="font-mono text-xs"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="custom-model-name">Display name (optional)</Label>
              <Input
                id="custom-model-name"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Friendly label shown in pickers"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAddOpen(false)} disabled={addingCustom}>
                Cancel
              </Button>
              <Button type="submit" disabled={!customId.trim() || addingCustom}>
                {addingCustom && <Spinner kind="busy" />} Add model
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function ProviderDetailPage() {
  const { providerId = '' } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: providers, isLoading: providersLoading } = useQuery(providersQuery);
  const provider = providers?.find((p) => p.id === providerId);
  const [status, setStatus] = useState<TestStatus | null>(null);

  const { data: models = [], error: modelsError, isFetching: modelsLoading } = useQuery({
    ...modelsQuery(providerId),
    enabled: !!provider,
  });
  const { data: removed = [] } = useQuery({
    ...removedModelsQuery(providerId),
    enabled: !!provider,
  });

  const refreshCatalog = () => {
    void refreshModels(providerId);
    void queryClient.invalidateQueries({ queryKey: removedModelsQuery(providerId).queryKey });
  };

  const testConnection = async () => {
    setStatus({ kind: 'busy' });
    type Result = { ok: boolean; count?: number; error?: string };
    const r = await api<Result>(`/providers/${providerId}/test`, 'POST').catch((e: Error): Result => ({ ok: false, error: e.message }));
    setStatus(r.ok ? { kind: 'ok', count: r.count ?? 0, text: `Connected, ${r.count ?? 0} models` } : { kind: 'error', text: r.error ?? 'Error' });
    if (r.ok) refreshCatalog();
  };

  const removeApiKey = async () => {
    if (!provider) return;
    try {
      await api<Provider>(`/providers/${provider.id}`, 'PUT', {
        name: provider.name,
        icon: provider.icon ?? '',
        kind: provider.kind,
        base_url: provider.base_url,
        api_key: '',
        location: provider.location,
        category: categoryOf(provider),
        ...(categoryOf(provider) === 'paid' && provider.guard && { guard: provider.guard }),
      });
      setStatus(null);
      toast.success('Removed API key');
      await loadProviders();
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const deleteProvider = async () => {
    if (!provider) return;
    const ok = await ask({ title: `Delete provider "${provider.name}"?`, confirm: 'Delete', destructive: true });
    if (ok === null) return;
    try {
      await api(`/providers/${provider.id}`, 'DELETE');
      await loadProviders();
      navigate('/settings/providers');
    } catch (e) {
      showError((e as Error).message);
    }
  };

  if (providersLoading) return <Spinner className="m-auto size-5 text-muted-foreground" />;

  if (!provider) {
    return (
      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl space-y-4">
          <Link to="/settings/providers" className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-sm text-muted-foreground shadow-xs transition-colors hover:text-foreground">
            <ArrowLeft className="size-4" /> Providers
          </Link>
          <p className="text-sm text-muted-foreground">Provider not found. It may have been deleted.</p>
        </div>
      </div>
    );
  }

  const cat = categoryOf(provider);
  const rawTab = params.get('tab');
  const tab: DetailTab = rawTab === 'models' ? 'models' : rawTab === 'guardrails' && cat === 'paid' ? 'guardrails' : 'connection';
  const guardStatus = cat === 'paid' ? paidGuardStatus(provider) : 'off';
  const guardDotClass =
    guardStatus === 'unrestricted' || guardStatus === 'reduced'
      ? 'bg-destructive'
      : provider.dailyUsage && provider.dailyUsage.limit > 0 && provider.dailyUsage.ratio >= 0.8
        ? 'bg-amber-500'
        : null;

  const tabs: { id: DetailTab; label: string; dotClass?: string | null }[] = [
    { id: 'connection', label: 'Connection' },
    { id: 'models', label: `Models · ${models.length}` },
    ...(cat === 'paid' ? [{ id: 'guardrails' as const, label: 'Guardrails', dotClass: guardDotClass }] : []),
  ];

  const showMenu = (provider.hasKey && provider.kind !== 'llamacpp') || provider.kind !== 'llamacpp';

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <Link to="/settings/providers" className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-sm text-muted-foreground shadow-xs transition-colors hover:text-foreground">
          <ArrowLeft className="size-4" /> Providers
        </Link>

        <div className={cn('flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4 shadow-xs', guardStatus === 'unrestricted' && 'border-destructive/50')}>
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border bg-muted">
            {provider.kind === 'llamacpp' && !provider.icon ? (
              <Cpu className="size-6 text-muted-foreground" />
            ) : (
              <ProviderIcon provider={provider} className="size-6" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-lg font-semibold">{provider.name}</h1>
              <PaidGuardBadge conns={[provider]} />
              <SingleStatusBadge provider={provider} status={status ?? undefined} />
            </div>
            <p className="truncate text-sm text-muted-foreground">
              {displayHost(provider)} · {KIND_LABEL[provider.kind]} · {CATEGORY_LABEL[cat]}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void testConnection()} disabled={status?.kind === 'busy'}>
              {status?.kind === 'busy' ? <Spinner kind="busy" /> : <Play className="size-3.5" />} Test connection
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setProvider(provider.id);
                navigate('/models');
              }}
            >
              <SlidersHorizontal /> Open in Models
            </Button>
            {showMenu && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Provider options">
                    <MoreVertical />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
                  {provider.hasKey && provider.kind !== 'llamacpp' && (
                    <DropdownMenuItem onSelect={() => void removeApiKey()}>
                      <KeyRound /> Remove API key
                    </DropdownMenuItem>
                  )}
                  {provider.kind !== 'llamacpp' && (
                    <DropdownMenuItem variant="destructive" onSelect={() => void deleteProvider()}>
                      <Trash2 /> Delete provider
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {status && status.kind !== 'busy' && (
          <div
            role="status"
            className={cn(
              'flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs',
              status.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-destructive/30 bg-destructive/10 text-destructive',
            )}
          >
            {status.kind === 'ok' ? <CheckCircle2 className="size-4 shrink-0" /> : <XCircle className="size-4 shrink-0" />}
            <span className="min-w-0 flex-1 break-words">{status.text}</span>
            <button type="button" onClick={() => setStatus(null)} aria-label="Dismiss test status" className="cursor-pointer rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/5">
              <X className="size-3.5" />
            </button>
          </div>
        )}

        <div role="tablist" aria-label="Provider sections" className="inline-flex gap-1 rounded-lg bg-muted p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setParams(t.id === 'connection' ? {} : { tab: t.id }, { replace: true })}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                tab === t.id && 'bg-background text-foreground shadow-sm',
              )}
            >
              <span>{t.label}</span>
              {t.dotClass && <span className={cn('size-1.5 rounded-full', t.dotClass)} />}
            </button>
          ))}
        </div>

        {tab === 'connection' ? (
          <ConnectionTab
            key={`${provider.id}:${provider.name}:${provider.kind}:${provider.base_url}:${cat}:${provider.hasKey}`}
            provider={provider}
            onSaved={() => setStatus(null)}
          />
        ) : tab === 'guardrails' && cat === 'paid' ? (
          <GuardrailsTab key={`${provider.id}:${JSON.stringify(provider.guard ?? null)}`} provider={provider} />
        ) : (
          <ModelsTab
            provider={provider}
            models={models}
            removed={removed}
            modelsError={modelsError}
            modelsLoading={modelsLoading}
            refreshCatalog={refreshCatalog}
          />
        )}
      </div>
    </div>
  );
}
