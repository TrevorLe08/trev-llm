import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { providersQuery, queryClient, rolesSummaryQuery } from '@/api/queries.ts';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import { choiceTarget, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import ModelCard, { EmptyModelCard, RoleHeader } from '@/components/models/ModelCard.tsx';
import RoleModels from '@/components/models/RoleModels.tsx';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;
const SIZES = ['1K', '2K', '4K', '8K'] as const; // Google's picture sizes (server chat/images.ts); others draw at their own
export const imageQuery = { queryKey: ['image-model'], queryFn: () => api<ImageSettings>('/settings/image') };
type ImageSettings = { choice: ModelChoice | null; aspect: (typeof ASPECTS)[number] };

// The model the AI draws with when a chat, a Trev or an agent asks for a picture (server chat/images.ts). Notebooks
// have none: what an AI draws is not a source.
export default function ImagePanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(imageQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [prompt, setPrompt] = useState('A red fox sitting in fresh snow, soft morning light, photo');
  const [aspect, setAspect] = useState<(typeof ASPECTS)[number]>('1:1');
  const [size, setSize] = useState<(typeof SIZES)[number]>('1K');
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);

  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      queryClient.setQueryData(imageQuery.queryKey, await api<ImageSettings>('/settings/image', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } }));
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      setDraft(null);
      toast.success(choice ? `The AI now draws with ${choice.model}` : 'Pictures are off: the AI is not offered image_create');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const saveAspect = async (aspect: ImageSettings['aspect']) => {
    try {
      queryClient.setQueryData(imageQuery.queryKey, await api<ImageSettings>('/settings/image/aspect', 'PUT', { aspect }));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  // one picture with the model in use, the prompt and shape typed in its card (not kept)
  const tryIt = async () => {
    const r = await api<{ url: string }>('/settings/image/test', 'POST', { choice: st!.choice, prompt, aspect, size });
    return <ZoomImage src={r.url} alt={prompt} className="mt-2 max-h-64 max-w-xs rounded-lg border" />;
  };
  const choose = <T extends string>(options: readonly T[], value: T, onChange: (v: T) => void, label: string) => (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger size="sm" className="w-24" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((a) => (
          <SelectItem key={a} value={a}>
            {a}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-4">
      <RoleHeader
        summary="Draws and edits pictures in chats, Trevs and agent runs (image_create)."
        details={
          <>
            <p>
              Without a model here the AI is not offered pictures at all (notebooks never draw). Gateways like 9Router list image models, Google SDK providers draw with Gemini and Imagen models, or you can add a sub provider.
            </p>
            {target?.kind === 'llamacpp' && <p>llama.cpp cannot draw — add a local image server with an OpenAI images API as a provider or sub provider.</p>}
          </>
        }
        warning={target?.location === 'cloud' ? <>Cloud: each prompt and starting image is sent to {target.name}, and each picture may incur cost (tracked on Usage).</> : undefined}
      />

      {st?.choice ? (
        <ModelCard
          choice={st.choice}
          provider={using?.name}
          busy={saving}
          per="picture"
          testTitle="Draw the prompt below once (not kept)"
          onTest={tryIt}
          onOff={() => void save(null)}
          footer={
            <label className="block space-y-1 text-xs text-muted-foreground">
              <span className="block">Prompt to test with</span>
              <span className="flex flex-wrap items-center gap-2">
                <Input className="h-8 min-w-0 flex-1" value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Prompt to test with" placeholder="What to draw" />
                {choose(ASPECTS, aspect, setAspect, 'Shape to test with')}
                {using?.kind === 'gemini' && choose(SIZES, size, setSize, 'Size to test with')}
              </span>
            </label>
          }
        >
          <label className="space-y-1 text-xs text-muted-foreground">
            <span className="block">Shape when the AI names none</span>
            {choose(ASPECTS, st.aspect, (a) => void saveAspect(a), 'Default shape')}
          </label>
        </ModelCard>
      ) : (
        <EmptyModelCard text="Off — the AI is not offered image generation." />
      )}
      <RoleModels
        tab="image"
        browse={pick}
        onBrowse={setDraft}
        inUse={st?.choice}
        busy={saving}
        onUse={(c) => void save(c)}
        onOff={() => void save(null)}
        per="picture"
        testBody={() => ({ prompt, aspect, size })}
        shown={(r) => ({ text: '', extra: <ZoomImage src={String(r.url)} alt={prompt} className="h-10 rounded border" /> })}
      />
    </div>
  );
}
