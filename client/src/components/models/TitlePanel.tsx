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

export const titleQuery = { queryKey: ['title-model'], queryFn: () => api<{ choice: ModelChoice | null }>('/settings/title') };

// The model that names a chat after its first exchange (server chat/titles.ts). Off: the first line of the first message.
export default function TitlePanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(titleQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const target = choiceTarget(pick, providers);
  const using = choiceTarget(st?.choice, providers);
  const changed = changedFrom(pick, st?.choice);

  // the server tries the model on a sample chat first, and says the title it wrote
  const save = async (choice: ModelChoice | null) => {
    setSaving(true);
    try {
      const r = await api<{ choice: ModelChoice | null; sample: string }>('/settings/title', 'PUT', { choice: choice && { ...choice, model: choice.model.trim() } });
      queryClient.setQueryData(titleQuery.queryKey, { choice: r.choice });
      setDraft(null);
      toast.success(choice ? `Chats are now named by ${choice.model} (a sample: "${r.sample}")` : 'AI titles are off: a chat is named after its first message');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        The model that names a chat once its first reply is done: a few words that sum the chat up, in its language, in place of the first line of your message. A chat you renamed keeps
        its name. A small, fast model is enough; its tokens show on the Usage page as Chat titles. For a key no provider holds, add a sub provider.
      </p>

      <div className="flex flex-wrap items-start gap-2">
        <ModelPicker tab="title" label="Title" value={pick} onChange={setDraft} />
        <Button disabled={!changed || saving} onClick={() => void save(pick)}>
          {saving && <Spinner kind="busy" />} Use this model
        </Button>
        {st?.choice && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Turn off
          </Button>
        )}
      </div>
      {target?.location === 'cloud' && <p className="text-sm text-amber-600">Cloud: the start of each chat&apos;s first message and reply is sent to {target.name}. Chats in a local-only Trev keep their first-line title.</p>}

      <div className="flex max-w-3xl flex-wrap items-center gap-2 rounded-lg border bg-card p-4 text-sm">
        {st?.choice ? (
          <>
            <span className="text-muted-foreground">In use:</span>
            <span className="font-medium">{st.choice.model}</span>
            <Badge variant="secondary">{using?.name ?? 'provider removed'}</Badge>
          </>
        ) : (
          <span className="text-muted-foreground">Off: a chat is named after the first line of its first message.</span>
        )}
      </div>
    </div>
  );
}
