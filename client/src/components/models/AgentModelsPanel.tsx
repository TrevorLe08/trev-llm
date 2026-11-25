import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Power } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import ModelPicker, { changedFrom, choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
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

function RoleSection({
  role,
  title,
  description,
  saved,
  note,
}: {
  role: 'plan' | 'sub';
  title: string;
  description: string;
  saved: ModelChoice | null;
  note?: string;
}) {
  const { data: providers = [] } = useQuery(providersQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const pick = draft ?? saved ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(saved, providers);
  const changed = changedFrom(pick, saved);

  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      const payload = choice ? { ...choice, model: choice.model.trim() } : null;
      const res = await api<AgentModelsConfig>('/settings/agent-models', 'PUT', { [role]: payload });
      queryClient.setQueryData(agentModelsQuery.queryKey, res);
      setDraft(null);
      toast.success(payload ? `${title} set to ${payload.model}` : `${title} now uses the run's chat model`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="max-w-3xl space-y-3 rounded-xl border bg-card p-5">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>

      <div className="flex flex-wrap items-start gap-2">
        <ModelPicker
          tab="agent"
          label={title}
          value={pick}
          onChange={setDraft}
          sameModel={{
            selected: !pick.model && !saved,
            onPick: () => {
              if (saving) return;
              if (saved) void save(null);
              else setDraft(null);
            },
          }}
        />
        <Button disabled={!changed || saving} onClick={() => void save(pick)}>
          {saving && <Spinner kind="busy" />} Use this model
        </Button>
        {saved && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Use chat model
          </Button>
        )}
      </div>

      {target?.location === 'cloud' && (
        <p className="text-xs text-amber-600">
          Cloud: prompts for this role are sent to {target.name}. Runs in local-only mode ignore cloud models and fall back to the chat model.
        </p>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-background/60 px-3 py-2 text-xs">
        <span className="text-muted-foreground">Current:</span>
        {saved ? (
          <Badge variant="secondary">
            {using?.name ?? saved.providerId} · {saved.model}
          </Badge>
        ) : (
          <Badge variant="outline">Same as chat model</Badge>
        )}
      </div>
    </section>
  );
}

// Global Agent model settings: planning rounds and read-only subagents, across any provider or sub-provider.
export default function AgentModelsPanel() {
  const { data } = useQuery(agentModelsQuery);

  return (
    <div className="space-y-4">
      <RoleSection
        role="plan"
        title="Plan model"
        description="Used for the first step of an Agent run and after a failed tool call. Pick a stronger reasoning model here, while letting a faster or local model execute the remaining steps."
        saved={data?.plan ?? null}
        note="Cross-provider handoff drops provider-specific thinking signatures and prompt caching on the transition step."
      />
      <RoleSection
        role="sub"
        title="Subagent model"
        description="Used by read-only subagents (searching and inspecting files in parallel) in normal Agent runs."
        saved={data?.sub ?? null}
        note="In Ultracode, worker subagents can edit files and run commands, so Ultracode always uses the run's main model for subagents."
      />
    </div>
  );
}
