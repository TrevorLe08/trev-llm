import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Power } from 'lucide-react';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import ModelPicker, { changedFrom, choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const decisionQuery = { queryKey: ['decision-model'], queryFn: () => api<{ choice: ModelChoice | null }>('/settings/decision') };

// The decision model Auto asks what a message needs (server models/decision.ts). Off: Auto guesses from keywords.
export default function DecisionPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(decisionQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);
  const changed = changedFrom(pick, st?.choice);

  // the server asks the model about a sample message first, and says what it answered
  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      const r = await api<{ choice: ModelChoice | null; sample: string }>('/settings/decision', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } });
      queryClient.setQueryData(decisionQuery.queryKey, { choice: r.choice });
      setDraft(null);
      toast.success(choice ? `Auto now asks ${choice.model} what each message needs (a sample bug fix: "${r.sample}")` : 'Decision model off: Auto guesses from keywords');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        A decision model, such as Jev, answers with a choice instead of writing text. When a chat&apos;s model is Auto, it reads your message first and says what it needs: code,
        careful reasoning, a quick answer or anything else, and Auto picks the model for that. A provider is asked at its /systemone endpoint (9Router has one); for TypeSafe, OpenRouter, Ollama, Vercel or
        Google&apos;s own decision API, add a sub provider. If it fails or takes over 3 seconds, Trev does what it did without one. Its tokens show on the Usage page as Decisions.
      </p>
      <ul className="max-w-3xl list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Auto: what the message needs picks the model; how hard it is picks the reasoning effort, when you left it unset.</li>
        <li>Notebooks: when the passages found do not answer the question, the AI is told to search again before saying the sources do not cover it.</li>
        <li>Agent: a command it rates risky (deletes, overwrites, reaches outside the folder) asks you once, even with Always or &quot;Ask nothing&quot;.</li>
        <li>Secrets: before a message goes to a cloud model, a key or password in it makes Trev ask first. Keys are found by their shape; a decision model on this computer (Ollama) checks the rest too.</li>
      </ul>

      <div className="flex flex-wrap items-start gap-2">
        <ModelPicker tab="decision" label="Decision" value={pick} onChange={setDraft} />
        <Button disabled={!changed || saving} onClick={() => void save(pick)}>
          {saving && <Spinner kind="busy" />} Use this model
        </Button>
        {st?.choice && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Turn off
          </Button>
        )}
      </div>
      {target?.location === 'cloud' && <p className="text-sm text-amber-600">Cloud: the start of each message sent with Auto goes to {target.name}. In a local-only Trev, Auto keeps guessing from keywords.</p>}

      <div className="flex max-w-3xl flex-wrap items-center gap-2 rounded-lg border bg-card p-4 text-sm">
        {st?.choice ? (
          <>
            <span className="text-muted-foreground">In use:</span>
            <span className="font-medium">{st.choice.model}</span>
            <Badge variant="secondary">{using?.name ?? 'provider removed'}</Badge>
          </>
        ) : (
          <span className="text-muted-foreground">Off: Auto guesses what a message needs from its keywords.</span>
        )}
      </div>
    </div>
  );
}
