import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient, rolesSummaryQuery } from '@/api/queries.ts';
import { choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import ModelCard, { EmptyModelCard, RoleHeader } from '@/components/models/ModelCard.tsx';
import RoleModels from '@/components/models/RoleModels.tsx';
import ModelConfigDialog, { type ConfigTarget } from '@/components/models/ModelConfig.tsx';

export const titleQuery = { queryKey: ['title-model'], queryFn: () => api<{ choice: ModelChoice | null }>('/settings/title') };

// The model that names a chat after its first exchange (server chat/titles.ts). Off: the first line of the first message.
export default function TitlePanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(titleQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);

  // the server tries the model on a sample chat first, and says the title it wrote
  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      const r = await api<{ choice: ModelChoice | null; sample: string }>('/settings/title', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } });
      queryClient.setQueryData(titleQuery.queryKey, { choice: r.choice });
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      setDraft(null);
      toast.success(choice ? `Chats are now named by ${choice.model} (a sample: "${r.sample}")` : 'AI titles are off: a chat is named after its first message');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const settingsOf = providers.find((p) => p.id === st?.choice?.providerId);
  // a sample title written with it, not kept
  const test = async () => `"${(await api<{ sample: string }>('/settings/title/test', 'POST', { choice: st!.choice })).sample}"`;

  return (
    <div className="space-y-4">
      <RoleHeader
        summary="Names each chat automatically after its first exchange."
        details={
          <p>
            Writes a short summary title in the chat&apos;s language once its first reply finishes, replacing the first line of your message. Any chat you rename manually keeps its name. A small, fast model is enough; token usage appears on Usage under Chat titles. Add a sub provider for keys your main providers don&apos;t hold.
          </p>
        }
        warning={target?.location === 'cloud' ? <>Cloud: the start of each chat&apos;s first message and reply is sent to {target.name}. Chats in a local-only Trev keep their first-line title.</> : undefined}
      />

      {st?.choice ? (
        <ModelCard
          choice={st.choice}
          provider={using?.name}
          busy={saving}
          testTitle="Name a sample chat with it"
          onTest={test}
          // a provider's model has its own settings (system prompt, parameters) the title is written with; a sub provider's does not
          onSettings={settingsOf ? () => setConfig({ providerId: st.choice!.providerId, model: st.choice!.model, title: `Settings: ${st.choice!.model}`, llama: settingsOf.kind === 'llamacpp' }) : undefined}
          onOff={() => void save(null)}
        />
      ) : (
        <EmptyModelCard text="Off — chats are named after the first line of your first message." />
      )}
      <RoleModels
        tab="title"
        browse={pick}
        onBrowse={setDraft}
        inUse={st?.choice}
        busy={saving}
        onUse={(c) => void save(c)}
        onOff={() => void save(null)}
        onSettings={(c) => setConfig({ providerId: c.providerId, model: c.model, title: `Settings: ${c.model}`, llama: providers.find((p) => p.id === c.providerId)?.kind === 'llamacpp' })}
      />
      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
    </div>
  );
}
