import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Database, Folder, List, Play, Power, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { embeddingQuery, llamaQuery, modelsQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import ModelDropdown from '@/components/models/ModelDropdown.tsx';
import ModelPicker, { changedFrom, choiceTarget, ProviderSelect, type ModelChoice } from '@/components/models/ModelPicker.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { buildModelOptions } from '@/lib/model-options.ts';
import type { EmbedStatus } from '@/types.ts';

const size = (n: number) => `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;


// The model notebook search uses to find passages by meaning (server rag/embed.ts), beside the keyword search.
export default function EmbeddingPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery(embeddingQuery);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const pick: ModelChoice = draft ?? st?.choice ?? { providerId: '', model: '' };
  const provider = choiceTarget(pick, providers); // a provider, or the endpoint typed on the tab
  const { data: llama } = useQuery({ ...llamaQuery, enabled: provider?.kind === 'llamacpp' });
  const using = choiceTarget(st?.choice, providers);
  const changed = changedFrom(pick, st?.choice);
  const pct = st?.passages ? Math.round((100 * st.embedded) / st.passages) : 0;

  const save = async (choice: ModelChoice | null) => {
    let confirmCloud = false;
    if (choice && provider?.location === 'cloud') {
      const ok = await ask({
        title: `Send your notebooks to ${provider.name}?`,
        description: `To search by meaning, the text of every notebook source (all of each book) is sent to ${provider.name} to be turned into vectors, once, and each question is sent too. Keep a local model if your sources must stay on this computer.`,
        confirm: `Send to ${provider.name}`,
      });
      if (ok === null) return;
      confirmCloud = true;
    }
    setSaving(true);
    try {
      queryClient.setQueryData(embeddingQuery.queryKey, await api<EmbedStatus>('/settings/embedding', 'PUT', { choice, confirmCloud }));
      setDraft(null);
      toast.success(choice ? `Notebook search now uses ${choice.model} too` : 'Notebook search uses keywords only');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (all: boolean) => {
    const what = all ? 'every vector' : 'the vectors of the models not in use';
    const ok = await ask({
      title: all ? 'Delete all vectors?' : 'Delete unused vectors?',
      description: `This deletes ${what} from the database. Notebooks still find passages by their words; using such a model again means making its vectors again${all ? ', the one in use too' : ''}.`,
      confirm: 'Delete',
      destructive: true,
    });
    if (ok === null) return;
    try {
      const r = await api<EmbedStatus & { deleted: number }>(`/settings/embedding/vectors${all ? '?all=1' : ''}`, 'DELETE');
      queryClient.setQueryData(embeddingQuery.queryKey, r);
      toast.success(`${r.deleted.toLocaleString()} vectors deleted`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  const build = async () => {
    try {
      queryClient.setQueryData(embeddingQuery.queryKey, await api<EmbedStatus>('/settings/embedding/build', 'POST'));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Notebook chats find passages of your sources by their words, always. With an embedding model they also find them by meaning, so a question in Vietnamese finds the English
        passage that answers it, and the AI searches again less often. Pick a model that knows many languages, so questions in one language find passages in another: a local GGUF
        embedding model, or a provider's embedding model. Changing the model makes all the vectors again.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <ModelPicker tab="embedding" label="Embedding" value={pick} onChange={setDraft} />
        <Button disabled={!changed || saving} onClick={() => void save({ ...pick, model: pick.model.trim() })}>
          {saving && <Spinner kind="busy" />} Use this model
        </Button>
        {st?.choice && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Turn off
          </Button>
        )}
      </div>
      {provider?.kind === 'llamacpp' && llama && (
        <div className="max-w-3xl space-y-1 text-sm text-muted-foreground">
          <p>
            Embedding and text models share the same model folders; embedding files are recognised from their contents and listed here. Add or remove folders on the{' '}
            <Link to="/models" className="underline underline-offset-2 hover:text-foreground">
              Text tab
            </Link>
            .
          </p>
          <ul className="space-y-0.5">
            {llama.settings.modelDirs.map((d) => (
              <li key={d} className="flex items-center gap-1.5 font-mono text-xs">
                <Folder className="size-3.5 shrink-0" />
                {d}
              </li>
            ))}
            {!llama.settings.modelDirs.length && <li className="text-xs">No model folder yet.</li>}
          </ul>
        </div>
      )}
      {provider?.location === 'cloud' && <p className="text-sm text-amber-600">Cloud: the text of every notebook source will be sent to {provider.name}. You are asked to confirm first.</p>}
      {provider?.kind === 'llamacpp' && (
        <p className="max-w-3xl text-sm text-muted-foreground">
          It runs in its own llama-server beside the chat model. To leave the GPU to the chat model, set GPU offload to 0 layers in its Load settings on the Text tab: questions are then
          embedded on the CPU (a fraction of a second each), but embedding whole books takes much longer.
        </p>
      )}

      {st && (
        <div className="max-w-3xl space-y-2 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {st.choice ? (
              <>
                <span className="text-muted-foreground">In use:</span>
                <span className="font-medium">{st.choice.model}</span>
                <Badge variant="secondary">{using?.name ?? 'provider removed'}</Badge>
              </>
            ) : (
              <span className="text-muted-foreground">Off: notebook search uses keywords only.</span>
            )}
            {st.choice && (
              <Button className="ml-auto" size="sm" variant="outline" disabled={st.running} onClick={() => void build()} title="Embed every notebook source now rather than as questions reach them">
                {st.running ? <Spinner kind="make" /> : <Play />} {st.running ? 'Embedding…' : 'Embed all sources now'}
              </Button>
            )}
          </div>
          {st.choice && (
            <>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Passages embedded">
                <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-sm text-muted-foreground">
                {st.embedded.toLocaleString()} of {st.passages.toLocaleString()} passages embedded ({pct}%)
                {st.unindexed > 0 && `; ${st.unindexed} source${st.unindexed > 1 ? 's' : ''} not read yet`}. Until a passage has its vector, it is found by its words only.
              </p>
            </>
          )}
          {st.error && <p className="text-sm text-destructive">Last error: {st.error}</p>}
          {st.stored.length > 0 && (
            <div className="space-y-1.5 border-t pt-2 text-sm">
              {st.stored.map((v) => (
                <div key={`${v.providerId}:${v.model}`} className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                  <Database className="size-3.5 shrink-0" />
                  Stored: {v.count.toLocaleString()} vectors ({size(v.bytes)}) from
                  <span className="font-medium text-foreground">{v.model}</span>
                  {providers.find((p) => p.id === v.providerId)?.name && <span>({providers.find((p) => p.id === v.providerId)!.name})</span>}
                  <Badge variant={v.inUse ? 'secondary' : 'outline'}>{v.inUse ? 'in use' : 'not in use'}</Badge>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 pt-1">
                {st.stored.some((v) => !v.inUse) && (
                  <Button size="sm" variant="outline" disabled={st.running} onClick={() => void remove(false)} title="Vectors of models you no longer use">
                    <Trash2 /> Delete unused vectors
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={st.running} onClick={() => void remove(true)}>
                  <Trash2 /> Delete all vectors
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <RerankSection />
    </div>
  );
}

// The optional reranker (server rag/rerank.ts): reorders the best passages a notebook search found, reading the question
// and each passage together. A llama.cpp one runs in its own llama-server, like the embedding model.
function RerankSection() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: st } = useQuery({ queryKey: ['rerank'], queryFn: () => api<{ choice: { providerId: string; model: string } | null; error: string }>('/settings/rerank') });
  const [draft, setDraft] = useState<{ providerId: string; model: string } | null>(null);
  const [typing, setTyping] = useState(false);
  const [saving, setSaving] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const provider = providers.find((p) => p.id === pick.providerId);
  const { data: models = [], error: modelsError, isFetching } = useQuery({
    queryKey: ['rerank-models', pick.providerId],
    queryFn: () => api<string[]>(`/settings/rerank/models?providerId=${encodeURIComponent(pick.providerId)}`),
    enabled: !!pick.providerId,
  });
  const infoList = (provider ? queryClient.getQueryData(modelsQuery(pick.providerId).queryKey) : undefined) ?? [];
  const options = buildModelOptions(models, infoList);
  const free = typing || (!!pick.providerId && !isFetching && !models.length);
  const changed = !!pick.model.trim() && (pick.providerId !== st?.choice?.providerId || pick.model.trim() !== st?.choice?.model);

  const save = async (choice: { providerId: string; model: string } | null) => {
    let confirmCloud = false;
    if (choice && provider?.location === 'cloud') {
      const ok = await ask({
        title: `Send your questions to ${provider.name}?`,
        description: `Each notebook question and the passages found for it (about 20) are sent to ${provider.name} to be scored. Keep a local model if your sources must stay on this computer.`,
        confirm: `Send to ${provider.name}`,
      });
      if (ok === null) return;
      confirmCloud = true;
    }
    setSaving(true);
    try {
      queryClient.setQueryData(['rerank'], await api('/settings/rerank', 'PUT', { choice, confirmCloud }));
      setDraft(null);
      toast.success(choice ? `Notebook search is reranked by ${choice.model}` : 'Reranking off');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-3 border-t pt-4">
      <div>
        <h3 className="text-sm font-medium">Reranker (optional)</h3>
        <p className="text-sm text-muted-foreground">
          Reads the question with each of the best ~20 passages found and puts the ones that really answer it first. More exact, a little slower. For example bge-reranker-v2-m3
          (local GGUF, many languages), or a provider with a /rerank endpoint (Jina, Cohere, vLLM…).
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ProviderSelect
          value={pick.providerId}
          label="Reranker provider"
          onChange={(v) => {
            setTyping(false);
            setDraft({ providerId: v, model: '' });
          }}
        />
        {free ? (
          <>
            <Input className="w-80" placeholder="Model name" value={pick.model} onChange={(e) => setDraft({ ...pick, model: e.target.value })} aria-label="Reranker model" autoFocus={typing} />
            {models.length > 0 && (
              <Button variant="ghost" size="icon" title="Pick from the list" aria-label="Pick from the list" onClick={() => (setTyping(false), setDraft({ ...pick, model: '' }))}>
                <List />
              </Button>
            )}
          </>
        ) : (
          <ModelDropdown
            variant="field"
            options={options}
            value={pick.model}
            onChange={(m) => setDraft({ ...pick, model: m })}
            disabled={!pick.providerId || isFetching}
            loading={isFetching}
            error={modelsError ? (modelsError as Error).message : null}
            placeholder="Model"
            ariaLabel="Reranker model"
            allowCustom
            onTypeCustom={() => {
              setTyping(true);
              setDraft({ ...pick, model: '' });
            }}
          />
        )}
        <Button disabled={!changed || saving} onClick={() => void save({ providerId: pick.providerId, model: pick.model.trim() })}>
          {saving && <Spinner kind="busy" />} Use this model
        </Button>
        {st?.choice && (
          <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
            <Power /> Turn off
          </Button>
        )}
      </div>
      {provider?.kind === 'llamacpp' && !models.length && (
        <p className="text-sm text-muted-foreground">No reranker in your model folders yet (a GGUF with "rerank" in its name, for example bge-reranker-v2-m3-Q8_0).</p>
      )}
      <p className="text-sm text-muted-foreground">
        {st?.choice ? (
          <>
            In use: <span className="font-medium text-foreground">{st.choice.model}</span> ({providers.find((p) => p.id === st.choice!.providerId)?.name ?? 'provider removed'})
          </>
        ) : (
          'Off: passages are ranked by their words and meaning only.'
        )}
      </p>
      {st?.error && <p className="text-sm text-destructive">Last error: {st.error}</p>}
    </div>
  );
}
