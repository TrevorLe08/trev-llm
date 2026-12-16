import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient, rolesSummaryQuery } from '@/api/queries.ts';
import { choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import ModelCard, { EmptyModelCard, RoleHeader } from '@/components/models/ModelCard.tsx';
import RoleModels from '@/components/models/RoleModels.tsx';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Voice } from '@/types.ts';

export const voiceQuery = { queryKey: ['voice-model'], queryFn: () => api<{ choice: ModelChoice | null }>('/settings/voice') };
// The voices a speech model reads with (server chat/speech.ts voicesFor); [] when they are not known.
export const voicesQuery = (model: string) => ({ queryKey: ['voices', model], queryFn: () => api<Voice[]>(`/settings/voice/voices?model=${encodeURIComponent(model)}`), enabled: !!model, staleTime: /^heygen-voice/.test(model) ? 60_000 : Infinity }); // HeyGen's come with the key, which may change
export const voiceLabel = (v: Voice) => `${v.name}${v.lang ? ` (${v.lang === 'vi' ? 'Vietnamese' : 'English'})` : ''}${v.gender ? `, ${v.gender}` : ''}`;

// The model a notebook's podcasts are read aloud with (Studio). Only notebooks speak.
export default function VoicePanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(voiceQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [voice, setVoice] = useState('');
  const [text, setText] = useState('Xin chào, hôm nay chúng ta cùng ôn lại chương ba.');
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const { data: voices = [] } = useQuery(voicesQuery(st?.choice?.model ?? ''));
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);
  const heard = voice && (!voices.length || voices.some((v) => v.id === voice)) ? voice : (voices[0]?.id ?? '');

  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      queryClient.setQueryData(voiceQuery.queryKey, await api<{ choice: ModelChoice | null }>('/settings/voice', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } }));
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      setDraft(null);
      toast.success(choice ? `Podcasts are now read with ${choice.model}` : 'Voices are off: podcasts keep their script only');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  // the sentence typed in its card, read aloud with the model in use (not kept)
  const tryIt = async () => {
    const r = await api<{ url: string }>('/settings/voice/test', 'POST', { choice: st!.choice, voice: heard, text });
    await new Audio(r.url).play();
    return voices.find((v) => v.id === heard)?.name ?? '';
  };

  return (
    <div className="space-y-4">
      <RoleHeader
        summary="Reads notebook podcasts aloud with per-speaker voices."
        details={
          <>
            <p>
              Only notebooks speak (Studio Podcast). Gateways like 9Router list speech models (including free Edge voices), Gemini and OpenAI provide multi-voice models, and HeyGen is supported via sub providers.
            </p>
            {target?.kind === 'llamacpp' && <p>llama.cpp does not speak — pick 9Router, a sub provider, or a local server with an OpenAI speech API.</p>}
          </>
        }
        warning={target?.location === 'cloud' ? <>Cloud: each line of a podcast is sent to {target.name} to be read aloud.</> : undefined}
      />

      {st?.choice ? (
        <ModelCard
          choice={st.choice}
          provider={using?.name}
          busy={saving}
          testTitle="Read the sentence below aloud (not kept)"
          onTest={tryIt}
          onOff={() => void save(null)}
          footer={
            <label className="block space-y-1 text-xs text-muted-foreground">
              <span className="block">Sentence and voice to test with</span>
              <span className="flex flex-wrap items-center gap-2">
                {voices.length ? (
                  <Select value={heard} onValueChange={setVoice}>
                    <SelectTrigger size="sm" className="w-64" aria-label="Voice to test with">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {voices.map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {voiceLabel(v)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input className="h-8 w-48" value={voice} onChange={(e) => setVoice(e.target.value)} placeholder="Voice (optional)" aria-label="Voice to test with" />
                )}
                <Input className="h-8 min-w-0 flex-1" value={text} onChange={(e) => setText(e.target.value)} aria-label="Sentence to test with" />
              </span>
            </label>
          }
        />
      ) : (
        <EmptyModelCard text="Off — podcasts keep their written script only." />
      )}
      <RoleModels
        tab="voice"
        browse={pick}
        onBrowse={setDraft}
        inUse={st?.choice}
        busy={saving}
        onUse={(c) => void save(c)}
        onOff={() => void save(null)}
        // the voice picked in the card belongs to the model in use; another model reads with its own default
        testBody={(c) => ({ text, voice: c.providerId === st?.choice?.providerId && c.model === st?.choice?.model ? heard : '' })}
        shown={(r) => {
          void new Audio(String(r.url)).play();
          return { text: 'Read aloud' };
        }}
      />
    </div>
  );
}
