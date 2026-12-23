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
import { fmtUsd } from '@/lib/cost.ts';

export const RESOLUTIONS = ['360p', '480p', '720p', '1080p', '4k'] as const; // as server chat/videos.ts
const ASPECTS = ['16:9', '9:16', '1:1'] as const;
const SECONDS = ['3', '5', '8', '10', '15'] as const;
export const videoQuery = { queryKey: ['video-model'], queryFn: () => api<{ choice: ModelChoice | null }>('/settings/video') };

const Clip = ({ url }: { url: string }) => <video src={url} controls className="mt-2 max-h-64 max-w-xs rounded-lg border" />;

// The model the AI makes short clips with when a chat, a Trev or an agent asks for one (server chat/videos.ts).
export default function VideoPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(videoQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [prompt, setPrompt] = useState('A glass marble rolling down a wooden track, close-up, soft daylight');
  const [resolution, setResolution] = useState<(typeof RESOLUTIONS)[number]>('360p');
  const [aspect, setAspect] = useState<(typeof ASPECTS)[number]>('16:9');
  const [seconds, setSeconds] = useState<(typeof SECONDS)[number]>('3');
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);
  const body = () => ({ prompt, resolution, aspect, seconds: Number(seconds) });

  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      queryClient.setQueryData(videoQuery.queryKey, await api<{ choice: ModelChoice | null }>('/settings/video', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } }));
      void queryClient.invalidateQueries({ queryKey: rolesSummaryQuery.queryKey });
      setDraft(null);
      toast.success(choice ? `The AI now makes videos with ${choice.model}` : 'Videos are off: the AI is not offered video_create');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  // one clip with the model in use and the settings in its card (kept as an upload, not in any chat)
  const tryIt = async () => {
    const r = await api<{ url: string; usd: number | null }>('/settings/video/test', 'POST', { choice: st!.choice, ...body() });
    if (r.usd != null) toast.message(`That clip cost about ${fmtUsd(r.usd)}`);
    return <Clip url={r.url} />;
  };
  const choose = <T extends string>(options: readonly T[], value: T, onChange: (v: T) => void, label: string, suffix = '') => (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger size="sm" className="w-24" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((a) => (
          <SelectItem key={a} value={a}>
            {a}
            {suffix}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-4">
      <RoleHeader
        summary="Makes short video clips (with sound; how long depends on the model) in chats, Trevs and agent runs (video_create)."
        details={
          <>
            <p>Without a model here the AI is not offered videos. Google providers make them with Gemini Omni (priced by Google's rate per second for each resolution unless you type your own). 9Router and xAI make them with their video models: type the name under the list (9Router keeps them off its model list), e.g. xai/grok-imagine-video.</p>
            <p>Each clip costs money: more for a longer or sharper one. Google takes 360p–4k and 16:9 or 9:16; xAI takes 480p–1080p.</p>
          </>
        }
        warning={target?.location === 'cloud' ? <>Cloud: each prompt and starting picture is sent to {target.name}, and each clip costs money (tracked on Usage).</> : undefined}
      />

      {st?.choice ? (
        <ModelCard
          choice={st.choice}
          provider={using?.name}
          busy={saving}
          per="second"
          testTitle="Make the clip below once (it costs money)"
          onTest={tryIt}
          onOff={() => void save(null)}
          footer={
            <label className="block space-y-1 text-xs text-muted-foreground">
              <span className="block">Clip to test with</span>
              <span className="flex flex-wrap items-center gap-2">
                <Input className="h-8 min-w-0 flex-1" value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Prompt to test with" placeholder="What happens in the clip" />
                {choose(RESOLUTIONS, resolution, setResolution, 'Resolution to test with')}
                {choose(SECONDS, seconds, setSeconds, 'Length to test with', ' s')}
                {choose(ASPECTS, aspect, setAspect, 'Shape to test with')}
              </span>
            </label>
          }
        />
      ) : (
        <EmptyModelCard text="Off — the AI is not offered video generation." />
      )}
      <RoleModels
        tab="video"
        browse={pick}
        onBrowse={setDraft}
        inUse={st?.choice}
        busy={saving}
        onUse={(c) => void save(c)}
        onOff={() => void save(null)}
        per="second"
        testBody={body}
        shown={(r) => ({ text: '', extra: <video src={String(r.url)} className="h-10 rounded border" /> })}
      />
    </div>
  );
}
