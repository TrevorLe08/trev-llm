import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Check, FlaskConical, Globe, SlidersHorizontal, Sparkles, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { modelIconsQuery, modelsQuery, providersQuery, queryClient, rolesSummaryQuery } from '@/api/queries.ts';
import ModelCard, { RoleHeader } from '@/components/models/ModelCard.tsx';
import ModelConfigDialog, { type ConfigTarget } from '@/components/models/ModelConfig.tsx';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import { choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import RoleModels from '@/components/models/RoleModels.tsx';
import TestStatus from '@/components/models/TestStatus.tsx';
import { modelLabel } from '@/lib/model-name.ts';
import { EFFORT_LABEL, PLAN_EFFORTS, type Effort } from '@/types.ts';
import type { TestResult } from '@/state/store.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface AgentModelsConfig {
  plan: ModelChoice | null;
  planEffort?: Exclude<Effort, 'ultra'> | null;
  sub: ModelChoice | null;
  more?: ModelChoice[]; // more subagent models: the run picks one of them all per job
  browser?: ModelChoice | null;
}

export const agentModelsQuery = queryOptions({
  queryKey: ['agent-models'],
  queryFn: () => api<AgentModelsConfig>('/settings/agent-models'),
});

const sameChoice = (a: ModelChoice, b: ModelChoice) => a.providerId === b.providerId && a.model.trim() === b.model.trim();

function SubPoolRow({
  choice,
  provider,
  isDefault,
  busy,
  hasSettings,
  onSetDefault,
  onSettings,
  onRemove,
}: {
  choice: ModelChoice;
  provider?: string;
  isDefault: boolean;
  busy: boolean;
  hasSettings: boolean;
  onSetDefault: () => void;
  onSettings: () => void;
  onRemove: () => void;
}) {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: icons = [] } = useQuery(modelIconsQuery);
  const prov = providers.find((p) => p.id === choice.providerId);
  const { data: listed = [] } = useQuery({ ...modelsQuery(choice.providerId), enabled: !!prov && prov.kind !== 'llamacpp', retry: false });
  const meta = listed.find((m) => m.id === choice.model);
  const icon = icons.find((i) => i.providerId === choice.providerId && i.model === choice.model)?.icon ?? meta?.icon;
  const [testState, setTestState] = useState<TestResult | undefined>();

  const runTest = async () => {
    setTestState({ status: 'busy' });
    const t0 = Date.now();
    try {
      const r = await api<{ sample: string }>('/settings/agent/test', 'POST', { choice });
      setTestState({ status: 'ok', ms: Date.now() - t0, reply: `"${r.sample}"` });
    } catch (err) {
      setTestState({ status: 'error', ms: Date.now() - t0, error: (err as Error).message });
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted/50">
        <ModelIcon model={choice.model} icon={icon} className="size-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">{modelLabel(choice.model, meta?.name)}</span>
          {isDefault && (
            <Badge variant="secondary" className="text-primary">
              <Check /> Default
            </Badge>
          )}
          {provider && (
            <Badge variant="outline" className="text-[11px] font-normal">
              {provider}
            </Badge>
          )}
        </div>
        <div className="truncate font-mono text-xs text-muted-foreground">{choice.model}</div>
        {testState && (
          <div className="pt-0.5">
            <TestStatus r={testState} model={choice.model} />
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {!isDefault && (
          <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={onSetDefault} title="Use this model when no model is explicitly specified">
            <Star className="size-3.5" /> Set default
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" disabled={testState?.status === 'busy'} onClick={() => void runTest()} title="Test this model" aria-label={`Test ${choice.model}`}>
          <FlaskConical />
        </Button>
        {hasSettings && (
          <Button variant="ghost" size="icon-sm" onClick={onSettings} title="Model settings" aria-label={`Settings for ${choice.model}`}>
            <SlidersHorizontal />
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" disabled={busy} onClick={onRemove} className="text-muted-foreground hover:text-destructive" title="Remove from subagent list" aria-label={`Remove ${choice.model}`}>
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}

// Global Agent model settings: the Planning model and the Subagent model pool.
export default function AgentModelsPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data } = useQuery(agentModelsQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const [role, setRole] = useState<'plan' | 'sub' | 'browser'>('plan');

  const plan = data?.[role] ?? null;
  const pick = draft ?? plan ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(plan, providers);
  const settingsOf = providers.find((p) => p.id === plan?.providerId);
  const planProv = providers.find((p) => p.id === data?.plan?.providerId);
  const { data: planListed = [] } = useQuery({ ...modelsQuery(data?.plan?.providerId ?? ''), enabled: role === 'plan' && !!data?.plan && planProv?.kind !== 'llamacpp', retry: false });
  const planMeta = data?.plan ? planListed.find((m) => m.id === data.plan!.model) : undefined;
  const planLevels = planMeta?.reasoning?.length ? PLAN_EFFORTS.filter((e) => planMeta.reasoning!.includes(e)) : PLAN_EFFORTS;

  const save = async (patch: Partial<AgentModelsConfig>, msg: string) => {
    setSaving(true);
    try {
      const payload: Partial<AgentModelsConfig> = {};
      if ('plan' in patch) payload.plan = patch.plan ? { ...patch.plan, model: patch.plan.model.trim() } : null;
      if ('planEffort' in patch) payload.planEffort = patch.planEffort ?? null;
      if ('sub' in patch) payload.sub = patch.sub ? { ...patch.sub, model: patch.sub.model.trim() } : null;
      if ('more' in patch) payload.more = (patch.more ?? []).map((x) => ({ ...x, model: x.model.trim() }));
      if ('browser' in patch) payload.browser = patch.browser ? { ...patch.browser, model: patch.browser.model.trim() } : null;
      const res = await api<AgentModelsConfig>('/settings/agent-models', 'PUT', payload);
      queryClient.setQueryData(agentModelsQuery.queryKey, res);
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      setDraft(null);
      toast.success(msg);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const name = role === 'plan' ? 'Planning model' : role === 'browser' ? 'Browser subagent model' : 'Subagent model';
  const savePlan = (choice: ModelChoice | null) =>
    save(
      { [role]: choice },
      choice
        ? `${name} set to ${choice.model.trim()}`
        : role === 'browser'
          ? 'Browser subagent now uses auto-pick / chat model'
          : `${name} now uses the run's chat model`,
    );
  const more = data?.more ?? [];
  const subCount = (data?.sub ? 1 : 0) + more.length;
  const pool: { choice: ModelChoice; isDefault: boolean }[] = [
    ...(data?.sub ? [{ choice: data.sub, isDefault: true }] : []),
    ...more.map((c) => ({ choice: c, isDefault: false })),
  ];
  const settingsFor = (c: ModelChoice) => setConfig({ providerId: c.providerId, model: c.model, title: `Settings: ${c.model}`, llama: providers.find((p) => p.id === c.providerId)?.kind === 'llamacpp' });

  const addSub = (c: ModelChoice) => {
    const clean = { ...c, model: c.model.trim() };
    if ((data?.sub && sameChoice(data.sub, clean)) || more.some((x) => sameChoice(x, clean))) {
      toast.info(`${clean.model} is already in the subagent list`);
      return;
    }
    if (!data?.sub) {
      void save({ sub: clean }, `Added ${clean.model} as default subagent model`);
    } else {
      void save({ more: [...more, clean] }, `Added ${clean.model} to subagent list`);
    }
  };

  const removeSub = (c: ModelChoice) => {
    if (data?.sub && sameChoice(data.sub, c)) {
      const nextSub = more[0] ?? null;
      const nextMore = more.slice(1);
      void save({ sub: nextSub, more: nextMore }, nextSub ? `Removed ${c.model} (default is now ${nextSub.model})` : `Removed ${c.model} (subagents now use the chat model)`);
      return;
    }
    void save({ more: more.filter((x) => !sameChoice(x, c)) }, `Removed ${c.model} from subagent list`);
  };

  const setDefaultSub = (c: ModelChoice) => {
    const clean = { ...c, model: c.model.trim() };
    const nextMore = [...(data?.sub && !sameChoice(data.sub, clean) ? [data.sub] : []), ...more.filter((x) => !sameChoice(x, clean))];
    void save({ sub: clean, more: nextMore }, `Default subagent model set to ${clean.model}`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(['plan', 'sub', 'browser'] as const).map((r) => (
          <Button key={r} size="sm" variant={role === r ? 'default' : 'outline'} aria-pressed={role === r} onClick={() => (setRole(r), setDraft(null))}>
            {r === 'plan' ? 'Planning' : r === 'sub' ? 'Subagents' : 'Browser'}
            {r === 'plan' && data?.plan && <Badge variant="secondary">{data.plan.model}</Badge>}
            {r === 'sub' && subCount > 0 && <Badge variant="secondary">{subCount === 1 ? data?.sub?.model ?? more[0]?.model : `${subCount} models`}</Badge>}
            {r === 'browser' && data?.browser && <Badge variant="secondary">{data.browser.model}</Badge>}
          </Button>
        ))}
      </div>
      {role === 'plan' ? (
        <RoleHeader
          summary="Plans read-only first, then hands off to the chat model for execution (2-phase Plan → Execute). Runs normally in one phase when set to Same as chat model or matching the active chat model."
          details={
            <p>
              Pick a stronger reasoning model here to investigate read-only, lock cross-file contracts, and call <code>exit_plan_mode</code> so the chat model can execute continuously with full prompt caching. The execution model only calls <code>enter_plan_mode</code> back to the planner when blocked or when a plan assumption breaks. If left as Same as chat model or matching the active chat model, 2-phase handoff is skipped automatically.
            </p>
          }
          warning={
            target?.location === 'cloud'
              ? <>Cloud: prompts for planning rounds are sent to {target.name}. Runs in local-only mode ignore cloud models and fall back to the chat model.</>
              : undefined
          }
        />
      ) : role === 'browser' ? (
        <RoleHeader
          summary='Dedicated vision model for UI, web, and game testing subagents (sub_agent mode: "browser"). Defaults to auto-picking a vision-capable model from your Subagents pool (or the chat model).'
          details={
            <p>
              Browser-testing runs take screenshots and inspect live pages across multiple rounds. Pin a cheaper vision-capable model here to keep the main model context clean while still streaming every step and screenshot live to the Browser view.
            </p>
          }
          warning={target?.location === 'cloud' ? <>Cloud: browser screenshots and test prompts are sent to {target.name}.</> : undefined}
        />
      ) : (
        <RoleHeader
          summary="Models configured for subagents (sub_agent). The main agent may only pick from this list (or use the chat model when empty)."
          details={
            <p>
              Use the + Add buttons below to build your subagent pool. The default model runs whenever the agent omits `model`; any additional models in the pool can be picked per job. When no models are added, subagents use the chat model by default.
            </p>
          }
          warning={target?.location === 'cloud' ? <>Cloud: subagents' jobs and the files they read are sent to {target.name}.</> : undefined}
        />
      )}

      {role === 'plan' ? (
        plan ? (
          <div className="space-y-3">
            <ModelCard
              choice={plan}
              provider={using?.name}
              busy={saving}
              offLabel="Use same model"
              testTitle="Send a short prompt to see that it answers"
              onTest={async () => `"${(await api<{ sample: string }>('/settings/agent/test', 'POST', { choice: plan })).sample}"`}
              onSettings={settingsOf ? () => setConfig({ providerId: plan.providerId, model: plan.model, title: `Settings: ${plan.model}`, llama: settingsOf.kind === 'llamacpp' }) : undefined}
              onOff={() => void savePlan(null)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 shadow-xs">
              <div className="space-y-0.5">
                <div className="text-xs font-medium">Planning effort</div>
                <div className="text-xs text-muted-foreground">Separate reasoning level used for planning rounds (independent of execution effort).</div>
              </div>
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Planning effort">
                <Button
                  size="sm"
                  variant={!data?.planEffort ? 'default' : 'outline'}
                  className="h-7 px-2.5 text-xs"
                  disabled={saving}
                  onClick={() => void save({ planEffort: null }, 'Planning effort now follows the run effort')}
                >
                  Same as run
                </Button>
                {planLevels.map((lvl) => (
                  <Button
                    key={lvl}
                    size="sm"
                    variant={data?.planEffort === lvl ? 'default' : 'outline'}
                    className="h-7 px-2.5 text-xs"
                    disabled={saving}
                    onClick={() => void save({ planEffort: lvl }, `Planning effort set to ${EFFORT_LABEL[lvl]}`)}
                  >
                    {EFFORT_LABEL[lvl]}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center gap-3 rounded-xl border bg-card p-5 shadow-xs">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Sparkles className="size-5 text-primary" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium">
                Same as chat model
                <Badge variant="secondary" className="text-primary">
                  <Check /> In use
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">Planning rounds use whichever model the run is running on.</p>
            </div>
          </div>
        )
      ) : role === 'browser' ? (
        plan ? (
          <ModelCard
            choice={plan}
            provider={using?.name}
            busy={saving}
            offLabel="Use auto / chat model"
            testTitle="Send a short prompt to see that it answers"
            onTest={async () => `"${(await api<{ sample: string }>('/settings/agent/test', 'POST', { choice: plan })).sample}"`}
            onSettings={settingsOf ? () => setConfig({ providerId: plan.providerId, model: plan.model, title: `Settings: ${plan.model}`, llama: settingsOf.kind === 'llamacpp' }) : undefined}
            onOff={() => void savePlan(null)}
          />
        ) : (
          <div className="flex w-full items-center gap-3 rounded-xl border bg-card p-5 shadow-xs">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Globe className="size-5 text-primary" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium">
                Auto (vision subagent / chat model)
                <Badge variant="secondary" className="text-primary">
                  <Check /> In use
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">Automatically picks a vision-capable model from Subagents, or falls back to the active chat model.</p>
            </div>
          </div>
        )
      ) : (
        <section className="overflow-hidden rounded-xl border bg-card shadow-xs" aria-label="Configured subagent models">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2.5">
            <div className="flex items-center gap-2 text-sm font-medium">
              <span>Subagent model pool</span>
              <Badge variant="secondary" className="tabular-nums">
                {subCount === 0 ? 'Same as chat model' : `${subCount} configured`}
              </Badge>
            </div>
            {subCount > 0 && (
              <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground hover:text-destructive" disabled={saving} onClick={() => void save({ sub: null, more: [] }, 'Subagents reset to use the chat model')}>
                Reset to same as chat
              </Button>
            )}
          </div>
          {pool.length === 0 ? (
            <div className="flex items-center gap-3 px-4 py-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                <Sparkles className="size-4 text-primary" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-medium">
                  Same as chat model
                  <Badge variant="secondary" className="text-primary">
                    <Check /> Default
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">Subagents run on the active chat model (lower effort for read jobs). Click + Add below to pin specific models.</p>
              </div>
            </div>
          ) : (
            <div className="divide-y">
              {!data?.sub && (
                <div className="flex items-center gap-3 bg-muted/10 px-4 py-2.5 text-xs text-muted-foreground">
                  <Sparkles className="size-4 shrink-0 text-primary" />
                  <span>
                    <strong className="font-medium text-foreground">Default when omitted:</strong> Same as chat model (or pick Set default on one below).
                  </span>
                </div>
              )}
              {pool.map(({ choice, isDefault }) => (
                <SubPoolRow
                  key={`${choice.providerId}:${choice.model}`}
                  choice={choice}
                  provider={choiceTarget(choice, providers)?.name}
                  isDefault={isDefault}
                  busy={saving}
                  hasSettings={providers.some((p) => p.id === choice.providerId)}
                  onSetDefault={() => setDefaultSub(choice)}
                  onSettings={() => settingsFor(choice)}
                  onRemove={() => removeSub(choice)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      <RoleModels
        tab="agent"
        browse={pick}
        onBrowse={setDraft}
        inUse={plan}
        busy={saving}
        sameModel={{
          label: role === 'browser' ? 'Auto (vision subagent / chat model)' : 'Same as chat model',
          description:
            role === 'sub'
              ? 'Uses the run chat model when no default is picked'
              : role === 'browser'
                ? 'Picks a vision model from Subagents, else the active chat model'
                : 'Uses whichever model the run is running on',
          selected: !plan,
          onPick: () => void savePlan(null),
        }}
        onUse={(c) => (role === 'sub' ? setDefaultSub(c) : void savePlan(c))}
        onOff={() => void savePlan(null)}
        onSettings={settingsFor}
        {...(role === 'sub' && { added: more, onAdd: addSub, onRemove: removeSub })}
      />

      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
    </div>
  );
}
