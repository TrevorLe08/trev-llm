import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Check, RotateCcw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import ModelCard, { RoleHeader } from '@/components/models/ModelCard.tsx';
import ModelConfigDialog, { type ConfigTarget } from '@/components/models/ModelConfig.tsx';
import { choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import RoleModels from '@/components/models/RoleModels.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface AgentModelsConfig {
  plan: ModelChoice | null;
  sub: ModelChoice | null;
}

export const agentModelsQuery = queryOptions({
  queryKey: ['agent-models'],
  queryFn: () => api<AgentModelsConfig>('/settings/agent-models'),
});

// Global Agent model settings: Plan model (with explicit Same model option) and flexible AI-driven Subagents.
export default function AgentModelsPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data } = useQuery(agentModelsQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);

  const plan = data?.plan ?? null;
  const pick = draft ?? plan ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(plan, providers);
  const settingsOf = providers.find((p) => p.id === plan?.providerId);

  const save = async (patch: Partial<AgentModelsConfig>, msg: string) => {
    setSaving(true);
    try {
      const payload: Partial<AgentModelsConfig> = {};
      if ('plan' in patch) payload.plan = patch.plan ? { ...patch.plan, model: patch.plan.model.trim() } : null;
      if ('sub' in patch) payload.sub = patch.sub ? { ...patch.sub, model: patch.sub.model.trim() } : null;
      const res = await api<AgentModelsConfig>('/settings/agent-models', 'PUT', payload);
      queryClient.setQueryData(agentModelsQuery.queryKey, res);
      setDraft(null);
      toast.success(msg);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const savePlan = (choice: ModelChoice | null) =>
    save({ plan: choice }, choice ? `Plan model set to ${choice.model.trim()}` : "Plan model now uses the run's chat model");

  return (
    <div className="space-y-4">
      <RoleHeader
        summary="Model used for Agent planning rounds (step 1 and after a failed tool call)."
        details={
          <p>
            Pick a stronger reasoning model here while letting a faster or local model execute the remaining steps, or keep Same as chat model. Cross-provider handoff drops provider-specific thinking signatures and prompt caching on the transition step.
          </p>
        }
        warning={
          target?.location === 'cloud'
            ? <>Cloud: prompts for planning rounds are sent to {target.name}. Runs in local-only mode ignore cloud models and fall back to the chat model.</>
            : undefined
        }
      />

      {plan ? (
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
      )}

      <RoleModels
        tab="agent"
        browse={pick}
        onBrowse={setDraft}
        inUse={plan}
        busy={saving}
        sameModel={{
          label: 'Same as chat model',
          description: 'Uses whichever model the run is running on',
          selected: !plan,
          onPick: () => void savePlan(null),
        }}
        onUse={(c) => void savePlan(c)}
        onOff={() => void savePlan(null)}
        onSettings={(c) => setConfig({ providerId: c.providerId, model: c.model, title: `Settings: ${c.model}`, llama: providers.find((p) => p.id === c.providerId)?.kind === 'llamacpp' })}
      />

      <div className="w-full space-y-2 rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">Subagents</h3>
            <Badge variant="secondary">Flexible</Badge>
          </div>
          {data?.sub && (
            <Button variant="outline" size="sm" disabled={saving} onClick={() => void save({ sub: null }, 'Subagents set back to flexible')}>
              <RotateCcw /> Reset to flexible ({data.sub.model})
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Chosen dynamically per task by the AI. By default, subagents run on the same model as the main run (at the same reasoning effort or one level lower). If you ask for a specific model in your prompt, the AI calls that model directly.
        </p>
      </div>

      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
    </div>
  );
}
