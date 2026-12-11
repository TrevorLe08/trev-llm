import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Check, Sparkles } from 'lucide-react';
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
  more?: ModelChoice[]; // more subagent models: the run picks one of them all per job
}

export const agentModelsQuery = queryOptions({
  queryKey: ['agent-models'],
  queryFn: () => api<AgentModelsConfig>('/settings/agent-models'),
});

// Global Agent model settings: the Planning model and the Subagent model, one picker switched between the two (each
// with a Same as chat model option). Only a Planning picker here once got a subagent model saved as the planner.
export default function AgentModelsPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data } = useQuery(agentModelsQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const [role, setRole] = useState<'plan' | 'sub'>('plan');

  const plan = data?.[role] ?? null;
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
      if (patch.more) payload.more = patch.more;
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

  const name = role === 'plan' ? 'Planning model' : 'Subagent model';
  const savePlan = (choice: ModelChoice | null) =>
    save({ [role]: choice }, choice ? `${name} set to ${choice.model.trim()}` : `${name} now uses the run's chat model`);
  const more = data?.more ?? [];
  const setMore = (list: ModelChoice[], msg: string) => save({ more: list }, msg);
  const settingsFor = (c: ModelChoice) => setConfig({ providerId: c.providerId, model: c.model, title: `Settings: ${c.model}`, llama: providers.find((p) => p.id === c.providerId)?.kind === 'llamacpp' });

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(['plan', 'sub'] as const).map((r) => (
          <Button key={r} size="sm" variant={role === r ? 'default' : 'outline'} aria-pressed={role === r} onClick={() => (setRole(r), setDraft(null))}>
            {r === 'plan' ? 'Planning' : 'Subagents'}
            {data?.[r] && <Badge variant="secondary">{data[r]!.model}</Badge>}
            {r === 'sub' && more.length > 0 && <Badge variant="secondary">+{more.length}</Badge>}
          </Button>
        ))}
      </div>
      {role === 'plan' ? (
        <RoleHeader
          summary="Model that thinks the run's planning rounds: step 1, after a failed tool call, and every few steps. The run's model does the steps between."
          details={
            <p>
              Pick a stronger reasoning model here while letting a faster or local model execute the remaining steps, or keep Same as chat model. This is not the subagent model: it takes turns with the run's model in the same conversation. Cross-provider handoff drops provider-specific thinking signatures and prompt caching on the transition step.
            </p>
          }
          warning={
            target?.location === 'cloud'
              ? <>Cloud: prompts for planning rounds are sent to {target.name}. Runs in local-only mode ignore cloud models and fall back to the chat model.</>
              : undefined
          }
        />
      ) : (
        <RoleHeader
          summary="Model for the subagents the run gives jobs to (sub_agent), each in a context of its own."
          details={
            <p>
              A cheaper or free model can do the searching (and in Ultracode, scoped edits) while the run's model plans and checks the work. Same as chat model runs them on the run's model, one effort level lower for reading. Add more models (⋯ → Add as another one) and the run picks one of them for each job, by what the job needs. Naming a model in your message (&quot;use gemini flash for the subagents&quot;) overrides this for that run.
            </p>
          }
          warning={target?.location === 'cloud' ? <>Cloud: subagents' jobs and the files they read are sent to {target.name}.</> : undefined}
        />
      )}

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
            <p className="text-xs text-muted-foreground">{role === 'plan' ? 'Planning rounds' : 'Subagents'} use whichever model the run is running on.</p>
          </div>
        </div>
      )}

      {role === 'sub' &&
        more.map((c) => (
          <ModelCard
            key={`${c.providerId}:${c.model}`}
            choice={c}
            provider={choiceTarget(c, providers)?.name}
            busy={saving}
            offLabel="Remove"
            testTitle="Send a short prompt to see that it answers"
            onTest={async () => `"${(await api<{ sample: string }>('/settings/agent/test', 'POST', { choice: c })).sample}"`}
            onSettings={providers.some((p) => p.id === c.providerId) ? () => settingsFor(c) : undefined}
            onOff={() => void setMore(more.filter((x) => x !== c), `${c.model} removed from the subagent models`)}
          />
        ))}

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
        onSettings={settingsFor}
        {...(role === 'sub' && { added: more, onAdd: (c: ModelChoice) => void setMore([...more, c], `${c.model.trim()} added: the run picks a subagent model per job`) })}
      />

      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
    </div>
  );
}
