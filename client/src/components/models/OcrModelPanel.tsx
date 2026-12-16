import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient, rolesSummaryQuery } from '@/api/queries.ts';
import { choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import ModelCard, { EmptyModelCard, RoleHeader } from '@/components/models/ModelCard.tsx';
import RoleModels from '@/components/models/RoleModels.tsx';
import ModelConfigDialog, { type ConfigTarget } from '@/components/models/ModelConfig.tsx';

export const ocrModelQuery = queryOptions({
  queryKey: ['ocr-model'],
  queryFn: () => api<{ choice: ModelChoice | null }>('/settings/ocr-model'),
});

/** Dedicated model for re-reading low-confidence scanned pages; null defaults to "Same as chat". */
export default function OcrModelPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(ocrModelQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);

  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      const r = await api<{ choice: ModelChoice | null }>('/settings/ocr-model', 'PUT', {
        choice: choice && { ...choice, model: choice.model.trim() },
      });
      queryClient.setQueryData(ocrModelQuery.queryKey, r);
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      setDraft(null);
      toast.success(choice ? `Vision OCR now uses ${choice.model}` : 'Vision OCR set to Same as chat');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const settingsOf = providers.find((p) => p.id === st?.choice?.providerId);
  const test = async () => `"${(await api<{ sample: string }>('/settings/ocr/test', 'POST', { choice: st!.choice })).sample}"`;

  return (
    <div className="space-y-4">
      <RoleHeader
        summary="Vision model used when you click Re-read with vision on low-confidence OCR pages (defaults to Same as chat)."
        details={
          <p>
            When left on Same as chat, re-reading poor scanned pages uses whatever model is selected in the top bar. Pick a dedicated vision model here if you chat with a small text-only local model and want a vision model on standby for hard scans. Token usage appears on Usage under Vision OCR.
          </p>
        }
        warning={
          target?.location === 'cloud' ? (
            <>Cloud: page images of poor scans are sent to {target.name} when you click Re-read with vision.</>
          ) : undefined
        }
      />

      {st?.choice ? (
        <ModelCard
          choice={st.choice}
          provider={using?.name}
          busy={saving}
          testTitle="Send a tiny test image to verify vision support"
          onTest={test}
          offLabel="Use same as chat"
          onSettings={
            settingsOf
              ? () =>
                  setConfig({
                    providerId: st.choice!.providerId,
                    model: st.choice!.model,
                    title: `Settings: ${st.choice!.model}`,
                    llama: settingsOf.kind === 'llamacpp',
                  })
              : undefined
          }
          onOff={() => void save(null)}
        />
      ) : (
        <EmptyModelCard text="Same as chat — uses the active chat model when re-reading poor OCR pages." />
      )}

      <RoleModels
        tab="ocr"
        browse={pick}
        onBrowse={setDraft}
        inUse={st?.choice}
        busy={saving}
        sameModel={{
          label: 'Same as chat',
          description: 'uses the active chat model',
          selected: !st?.choice,
          onPick: () => void save(null),
        }}
        onUse={(c) => void save(c)}
        onOff={() => void save(null)}
        onSettings={(c) =>
          setConfig({
            providerId: c.providerId,
            model: c.model,
            title: `Settings: ${c.model}`,
            llama: providers.find((p) => p.id === c.providerId)?.kind === 'llamacpp',
          })
        }
      />
      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
    </div>
  );
}
