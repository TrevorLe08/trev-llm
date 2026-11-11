import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ImageIcon, List, Loader2, Power } from 'lucide-react';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient } from '@/api/queries.ts';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import { ProviderSelect } from '@/components/models/EmbeddingPanel.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const OTHER = '\u0000other'; // the "type a name" entry of the model list
const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;
type Choice = { providerId: string; model: string };
const imageQuery = { queryKey: ['image-model'], queryFn: () => api<{ choice: Choice | null }>('/settings/image') };

// The model the AI draws with when a chat, a Trev or an agent asks for a picture (server chat/images.ts). Notebooks
// have none: what an AI draws is not a source.
export default function ImagePanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(imageQuery);
  const [draft, setDraft] = useState<Choice | null>(null);
  const [typing, setTyping] = useState(false); // a model the provider does not list
  const [saving, setSaving] = useState(false);
  const [prompt, setPrompt] = useState('A red fox sitting in fresh snow, soft morning light, photo');
  const [aspect, setAspect] = useState<(typeof ASPECTS)[number]>('1:1');
  const [trying, setTrying] = useState(false);
  const [tried, setTried] = useState<{ url: string; ms: number } | null>(null);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const provider = providers.find((p) => p.id === pick.providerId);
  const { data: models = [], error: modelsError, isFetching } = useQuery({
    queryKey: ['image-models', pick.providerId],
    queryFn: () => api<string[]>(`/settings/image/models?providerId=${encodeURIComponent(pick.providerId)}`),
    enabled: !!pick.providerId,
    staleTime: 60_000,
  });
  const using = st?.choice && providers.find((p) => p.id === st.choice!.providerId);
  const changed = !!pick.model.trim() && (pick.providerId !== st?.choice?.providerId || pick.model.trim() !== st?.choice?.model);
  const free = typing || (!isFetching && !models.length) || (!!pick.model && !isFetching && !models.includes(pick.model));

  const save = async (choice: Choice | null) => {
    setSaving(true);
    try {
      queryClient.setQueryData(imageQuery.queryKey, await api<{ choice: Choice | null }>('/settings/image', 'PUT', { choice }));
      setDraft(null);
      setTyping(false);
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
      const r = await api<{ url: string }>('/settings/image/test', 'POST', { choice: { providerId: pick.providerId, model: pick.model.trim() }, prompt, aspect });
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
        do not draw. Without a model here the AI is not offered pictures at all. 9Router lists its image models (Flux, Stable Diffusion, Gemini); Google Gemini draws with its image
        models (Nano Banana); a local image server with an OpenAI images API can be added as a provider.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <ProviderSelect value={pick.providerId} label="Image provider" onChange={(v) => (setDraft({ providerId: v, model: '' }), setTyping(false))} />
        {free ? (
          <>
            <Input className="w-80" placeholder="Model name" value={pick.model} onChange={(e) => setDraft({ ...pick, model: e.target.value })} aria-label="Image model" autoFocus={typing} />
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
            <SelectTrigger className="w-80" aria-label="Image model">
              {isFetching ? <span className="text-muted-foreground">Loading models…</span> : <SelectValue placeholder="Model" />}
            </SelectTrigger>
            <SelectContent>
              {models.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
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
          {provider?.kind === 'llamacpp' ? 'llama.cpp cannot draw. Add a local image server (one with an OpenAI images API) as a provider, then pick it here.' : 'This provider lists no image model: type its name if it has one.'}
        </p>
      )}
      {provider?.location === 'cloud' && <p className="text-sm text-amber-600">Cloud: each prompt, and the pictures it starts from, are sent to {provider.name}, and each picture may cost money (see Usage).</p>}

      <div className="max-w-3xl space-y-3 rounded-lg border p-4">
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
            {trying ? <Loader2 className="animate-spin" /> : <ImageIcon />} Try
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
