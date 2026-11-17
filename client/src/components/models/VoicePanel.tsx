import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Power, Volume2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import ModelPicker, { changedFrom, choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  const [trying, setTrying] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const { data: voices = [] } = useQuery(voicesQuery(pick.model.trim()));
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);
  const changed = changedFrom(pick, st?.choice);
  const heard = voice && (!voices.length || voices.some((v) => v.id === voice)) ? voice : (voices[0]?.id ?? '');

  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      queryClient.setQueryData(voiceQuery.queryKey, await api<{ choice: ModelChoice | null }>('/settings/voice', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } }));
      setDraft(null);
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
      const r = await api<{ url: string }>('/settings/voice/test', 'POST', { choice: { ...pick, model: pick.model.trim() }, voice: heard, text });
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
        The model that reads a notebook&apos;s podcasts aloud (Studio, Podcast), each speaker with a voice of its own. Only notebooks speak. A gateway such as 9Router lists its speech models (free Edge voices among
        them); Gemini and OpenAI have speech models with many voices. For a key no provider holds, add a sub provider (Google&apos;s own API reads with Gemini&apos;s voices; HeyGen reads with its own, free with heygen-voice-1-turbo-free).
      </p>

      <div className="flex flex-wrap items-start gap-2">
        <ModelPicker tab="voice" label="Voice" value={pick} onChange={setDraft} />
        <Button disabled={!changed || saving} onClick={() => void save(pick)}>
          {saving && <Spinner kind="busy" />} Use this model
        </Button>
        {st?.choice && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Turn off
          </Button>
        )}
      </div>
      {target?.kind === 'llamacpp' && <p className="max-w-3xl text-sm text-muted-foreground">llama.cpp does not speak. Pick 9Router, a sub provider, or a speech server with an OpenAI speech API.</p>}
      {target?.location === 'cloud' && <p className="text-sm text-amber-600">Cloud: each line of a podcast is sent to {target.name} to be read aloud.</p>}

      <div className="max-w-3xl space-y-3 rounded-lg border bg-card p-4">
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
            {trying ? <Spinner kind="make" /> : <Volume2 />} Try
          </Button>
        </div>
      </div>
    </div>
  );
}
