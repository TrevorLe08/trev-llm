import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient, rolesSummaryQuery } from '@/api/queries.ts';
import { choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import ModelCard, { EmptyModelCard, RoleHeader } from '@/components/models/ModelCard.tsx';
import RoleModels from '@/components/models/RoleModels.tsx';

export const decisionQuery = { queryKey: ['decision-model'], queryFn: () => api<{ choice: ModelChoice | null }>('/settings/decision') };

// The decision model Auto asks what a message needs (server models/decision.ts). Off: Auto guesses from keywords.
export default function DecisionPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(decisionQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);

  // the server asks the model about a sample message first, and says what it answered
  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      const r = await api<{ choice: ModelChoice | null; sample: string }>('/settings/decision', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } });
      queryClient.setQueryData(decisionQuery.queryKey, { choice: r.choice });
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      setDraft(null);
      toast.success(choice ? `Auto now asks ${choice.model} what each message needs (a sample bug fix: "${r.sample}")` : 'Decision model off: Auto guesses from keywords');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // what it answers about a sample message, not kept
  const test = async () => `"${(await api<{ sample: string }>('/settings/decision/test', 'POST', { choice: st!.choice })).sample}"`;

  return (
    <div className="space-y-4">
      <RoleHeader
        summary="Classifies messages for Auto routing, notebook retries, risky commands and secret checks."
        details={
          <>
            <p>
              A decision model (such as Jev) answers with a choice instead of writing prose. Providers are queried at their <code>/systemone</code> endpoint (or add a sub provider for TypeSafe, OpenRouter, Ollama, Vercel, or Google&apos;s decision API). If it fails or takes over 3 seconds, Trev falls back cleanly. Token usage appears on Usage as Decisions.
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>Auto: picks the model and reasoning effort from what the message needs.</li>
              <li>Notebooks: prompts the AI to search again when initial passages don&apos;t answer the question.</li>
              <li>Agent: forces a confirmation prompt for risky commands even when set to Always / Ask nothing.</li>
              <li>Secrets: checks messages for keys or passwords before sending them to cloud models.</li>
            </ul>
          </>
        }
        warning={target?.location === 'cloud' ? <>Cloud: the start of each message sent with Auto goes to {target.name}. In a local-only Trev, Auto keeps guessing from keywords.</> : undefined}
      />

      {st?.choice ? <ModelCard choice={st.choice} provider={using?.name} busy={saving} testTitle="Ask it about a sample bug fix" onTest={test} onOff={() => void save(null)} /> : <EmptyModelCard text="Off — Auto guesses what each message needs from keywords." />}
      <RoleModels tab="decision" browse={pick} onBrowse={setDraft} inUse={st?.choice} busy={saving} onUse={(c) => void save(c)} onOff={() => void save(null)} />
    </div>
  );
}
