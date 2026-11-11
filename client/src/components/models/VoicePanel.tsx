import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { List, Loader2, Power, Volume2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import { ProviderSelect } from '@/components/models/EmbeddingPanel.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Voice } from '@/types.ts';

const OTHER = '\u0000other'; // the "type a name" entry of the model list
type Choice = { providerId: string; model: string };
export const voiceQuery = { queryKey: ['voice-model'], queryFn: () => api<{ choice: Choice | null }>('/settings/voice') };
// The voices a speech model reads with (server chat/speech.ts voicesFor); [] when they are not known.
export const voicesQuery = (model: string) => ({ queryKey: ['voices', model], queryFn: () => api<Voice[]>(`/settings/voice/voices?model=${encodeURIComponent(model)}`), enabled: !!model, staleTime: Infinity });
export const voiceLabel = (v: Voice) => `${v.name}${v.lang ? ` (${v.lang === 'vi' ? 'Vietnamese' : 'English'})` : ''}${v.gender ? `, ${v.gender}` : ''}`;

// The model a notebook's podcasts are read aloud with (Studio). Only notebooks speak.
export default function VoicePanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(voiceQuery);
  const [draft, setDraft] = useState<Choice | null>(null);
  const [typing, setTyping] = useState(false);
  const [saving, setSaving] = useState(false);
  const [voice, setVoice] = useState('');
  const [text, setText] = useState('Xin chào, hôm nay chúng ta cùng ôn lại chương ba.');
  const [trying, setTrying] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const provider = providers.find((p) => p.id === pick.providerId);
  const { data: models = [], error: modelsError, isFetching } = useQuery({
    queryKey: ['voice-models', pick.providerId],
    queryFn: () => api<string[]>(`/settings/voice/models?providerId=${encodeURIComponent(pick.providerId)}`),
    enabled: !!pick.providerId,
    staleTime: 60_000,
  });
  const { data: voices = [] } = useQuery(voicesQuery(pick.model.trim()));
  const using = st?.choice && providers.find((p) => p.id === st.choice!.providerId);
  const changed = !!pick.model.trim() && (pick.providerId !== st?.choice?.providerId || pick.model.trim() !== st?.choice?.model);
  const free = typing || (!isFetching && !models.length) || (!!pick.model && !isFetching && !models.includes(pick.model));
  const heard = voice && (!voices.length || voices.some((v) => v.id === voice)) ? voice : (voices[0]?.id ?? '');

  const save = async (choice: Choice | null) => {
    setSaving(true);
    try {
      queryClient.setQueryData(voiceQuery.queryKey, await api<{ choice: Choice | null }>('/settings/voice', 'PUT', { choice }));
      setDraft(null);
      setTyping(false);
      toast.success(choice ? `Podcasts are now read with ${choice.model}` : 'Voices are off: podcasts keep their script only');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const tryIt = async () => {
    setTrying(true);
    try {
      const r = await api<{ url: string }>('/settings/voice/test', 'POST', { choice: { providerId: pick.providerId, model: pick.model.trim() }, voice: heard, text });
      await new Audio(r.url).play();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTrying(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        The model that reads a notebook&apos;s podcasts aloud (Studio, Podcast), each speaker with a voice of its own. Only notebooks speak. 9Router lists its speech models: Edge (free, two
        Vietnamese voices: Hoài My and Nam Minh), Gemini (30 voices that speak Vietnamese too) and OpenAI.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <ProviderSelect value={pick.providerId} label="Voice provider" onChange={(v) => (setDraft({ providerId: v, model: '' }), setTyping(false))} />
        {free ? (
          <>
            <Input className="w-80" placeholder="Model name" value={pick.model} onChange={(e) => setDraft({ ...pick, model: e.target.value })} aria-label="Voice model" autoFocus={typing} />
            {models.length > 0 && (
              <Button variant="ghost" size="icon" title="Pick from the list" aria-label="Pick from the list" onClick={() => (setTyping(false), setDraft({ ...pick, model: '' }))}>
                <List />
              </Button>
            )}
          </>
        ) : (
          <Select
            value={pick.model}
            disabled={!pick.providerId || isFetching}
            onValueChange={(v) => {
              if (v === OTHER) {
                setTyping(true);
                setDraft({ ...pick, model: '' });
              } else setDraft({ ...pick, model: v });
            }}
          >
            <SelectTrigger className="w-80" aria-label="Voice model">
              {isFetching ? <span className="text-muted-foreground">Loading models…</span> : <SelectValue placeholder="Model" />}
            </SelectTrigger>
            <SelectContent>
              {models.map((m) => (
                <SelectItem key={m} value={m}>
                  {m === 'edge-tts' ? 'edge-tts (free)' : m}
                </SelectItem>
              ))}
              <SelectItem value={OTHER} className="text-muted-foreground">
                Another model (type its name)…
              </SelectItem>
            </SelectContent>
          </Select>
        )}
        <Button disabled={!changed || saving} onClick={() => void save({ providerId: pick.providerId, model: pick.model.trim() })}>
          {saving && <Loader2 className="animate-spin" />} Use this model
        </Button>
        {st?.choice && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Turn off
          </Button>
        )}
      </div>
      {modelsError && <p className="text-sm text-destructive">{(modelsError as Error).message}</p>}
      {pick.providerId && !isFetching && !models.length && !modelsError && (
        <p className="max-w-3xl text-sm text-muted-foreground">
          {provider?.kind === 'llamacpp' ? 'llama.cpp does not speak. Pick 9Router, or a speech server with an OpenAI speech API added as a provider.' : 'This provider lists no speech model: type its name if it has one.'}
        </p>
      )}
      {provider?.location === 'cloud' && <p className="text-sm text-amber-600">Cloud: each line of a podcast is sent to {provider.name} to be read aloud.</p>}

      <div className="max-w-3xl space-y-3 rounded-lg border p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {st?.choice ? (
            <>
              <span className="text-muted-foreground">In use:</span>
              <span className="font-medium">{st.choice.model}</span>
              <Badge variant="secondary">{using?.name ?? 'provider removed'}</Badge>
            </>
          ) : (
            <span className="text-muted-foreground">Off: podcasts are written but not read aloud.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {voices.length ? (
            <Select value={heard} onValueChange={setVoice}>
              <SelectTrigger className="w-64" aria-label="Voice to try">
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
            <Input className="w-48" value={voice} onChange={(e) => setVoice(e.target.value)} placeholder="Voice (optional)" aria-label="Voice to try" />
          )}
          <Input className="min-w-0 flex-1" value={text} onChange={(e) => setText(e.target.value)} aria-label="Sentence to try" />
          <Button variant="outline" disabled={!pick.providerId || !pick.model.trim() || !text.trim() || trying} onClick={() => void tryIt()} title="Read the sentence aloud with this voice (not kept)">
            {trying ? <Loader2 className="animate-spin" /> : <Volume2 />} Try
          </Button>
        </div>
      </div>
    </div>
  );
}
