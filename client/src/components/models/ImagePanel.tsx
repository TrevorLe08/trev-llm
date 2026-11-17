import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ImageIcon, Power } from 'lucide-react';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import ModelPicker, { changedFrom, choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;
export const imageQuery = { queryKey: ['image-model'], queryFn: () => api<{ choice: ModelChoice | null }>('/settings/image') };

// The model the AI draws with when a chat, a Trev or an agent asks for a picture (server chat/images.ts). Notebooks
// have none: what an AI draws is not a source.
export default function ImagePanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(imageQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [prompt, setPrompt] = useState('A red fox sitting in fresh snow, soft morning light, photo');
  const [aspect, setAspect] = useState<(typeof ASPECTS)[number]>('1:1');
  const [trying, setTrying] = useState(false);
  const [tried, setTried] = useState<{ url: string; ms: number } | null>(null);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);
  const changed = changedFrom(pick, st?.choice);

  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      queryClient.setQueryData(imageQuery.queryKey, await api<{ choice: ModelChoice | null }>('/settings/image', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } }));
      setDraft(null);
      toast.success(choice ? `The AI now draws with ${choice.model}` : 'Pictures are off: the AI is not offered image_create');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const tryIt = async () => {
    setTrying(true);
    setTried(null);
    const t0 = Date.now();
    try {
      const r = await api<{ url: string }>('/settings/image/test', 'POST', { choice: { ...pick, model: pick.model.trim() }, prompt, aspect });
      setTried({ url: r.url, ms: Date.now() - t0 });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTrying(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        The model the AI draws with when you ask for a picture in a chat, a Trev or an agent run (the tool image_create). It can also change a picture you sent or one it made. Notebooks
        do not draw. Without a model here the AI is not offered pictures at all. A gateway such as 9Router lists its image models; Google SDK providers draw with Gemini and Imagen
        models; for a key no provider holds, add a sub provider.
      </p>

      <div className="flex flex-wrap items-start gap-2">
        <ModelPicker tab="image" label="Image" value={pick} onChange={setDraft} />
        <Button disabled={!changed || saving} onClick={() => void save(pick)}>
          {saving && <Spinner kind="busy" />} Use this model
        </Button>
        {st?.choice && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Turn off
          </Button>
        )}
      </div>
      {target?.kind === 'llamacpp' && <p className="max-w-3xl text-sm text-muted-foreground">llama.cpp cannot draw. Add a local image server (one with an OpenAI images API) as a provider or a sub provider.</p>}
      {target?.location === 'cloud' && <p className="text-sm text-amber-600">Cloud: each prompt, and the pictures it starts from, are sent to {target.name}, and each picture may cost money (see Usage).</p>}

      <div className="max-w-3xl space-y-3 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {st?.choice ? (
            <>
              <span className="text-muted-foreground">In use:</span>
              <span className="font-medium">{st.choice.model}</span>
              <Badge variant="secondary">{using?.name ?? 'provider removed'}</Badge>
            </>
          ) : (
            <span className="text-muted-foreground">Off: the AI cannot draw.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="min-w-0 flex-1" value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Prompt to try" placeholder="What to draw" />
          <Select value={aspect} onValueChange={(v) => setAspect(v as typeof aspect)}>
            <SelectTrigger className="w-24" aria-label="Shape">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASPECTS.map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" disabled={!pick.providerId || !pick.model.trim() || !prompt.trim() || trying} onClick={() => void tryIt()} title="Draw one picture with the model picked above (not kept)">
            {trying ? <Spinner kind="make" /> : <ImageIcon />} Try
          </Button>
        </div>
        {tried && (
          <div className="space-y-1">
            <ZoomImage src={tried.url} alt={prompt} className="max-h-64 max-w-xs rounded-lg border" />
            <p className="text-xs text-muted-foreground">{(tried.ms / 1000).toFixed(1)} s</p>
          </div>
        )}
      </div>
    </div>
  );
}
