import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Cloud, Database, Folder, List, Loader2, Play, Power, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { embeddingQuery, llamaQuery, privacyQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { EmbedStatus } from '@/types.ts';

const OTHER = '\u0000other'; // the "type a name" entry of the model list

const size = (n: number) => `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;

// The model notebook search uses to find passages by meaning (server rag/embed.ts), beside the keyword search.
export default function EmbeddingPanel() {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: privacy } = useQuery(privacyQuery);
  const { data: st } = useQuery(embeddingQuery);
  const [draft, setDraft] = useState<{ providerId: string; model: string } | null>(null);
  const [typing, setTyping] = useState(false); // a model the provider does not list
  const [saving, setSaving] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const provider = providers.find((p) => p.id === pick.providerId);
  const { data: models = [], error: modelsError, isFetching } = useQuery({
    queryKey: ['embedding-models', pick.providerId],
    queryFn: () => api<string[]>(`/settings/embedding/models?providerId=${encodeURIComponent(pick.providerId)}`),
    enabled: !!pick.providerId,
    staleTime: 60_000,
  });
  const { data: llama } = useQuery({ ...llamaQuery, enabled: provider?.kind === 'llamacpp' });
  const using = st?.choice && providers.find((p) => p.id === st.choice!.providerId);
  const changed = !!pick.model.trim() && (pick.providerId !== st?.choice?.providerId || pick.model.trim() !== st?.choice?.model);
  const pct = st?.passages ? Math.round((100 * st.embedded) / st.passages) : 0;
  // a text box when the provider lists nothing, the user chose to type, or the model in use is not in the list
  const free = typing || (!isFetching && !models.length) || (!!pick.model && !isFetching && !models.includes(pick.model));

  const save = async (choice: { providerId: string; model: string } | null) => {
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
      setTyping(false);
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
        passage that answers it, and the AI searches again less often. Pick a model that knows many languages: bge-m3 or Qwen3-Embedding (local GGUF), gemini-embedding-001 (Gemini or
        9Router). Changing the model makes all the vectors again.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={pick.providerId}
          onValueChange={(v) => {
            setDraft({ providerId: v, model: '' });
            setTyping(false);
          }}
        >
          <SelectTrigger className="w-48" aria-label="Embedding provider">
            <SelectValue placeholder="Provider" />
          </SelectTrigger>
          <SelectContent>
            {providers.map((p) => (
              <SelectItem key={p.id} value={p.id} disabled={privacy?.localOnly && p.location === 'cloud'}>
                <ProviderIcon provider={p} className="size-4" />
                {p.name}
                {p.location === 'cloud' && <Cloud className="size-3.5 text-muted-foreground" aria-label="Cloud" />}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {free ? (
          <>
            <Input className="w-80" placeholder="Model name" value={pick.model} onChange={(e) => setDraft({ ...pick, model: e.target.value })} aria-label="Embedding model" autoFocus={typing} />
            {models.length > 0 && (
              <Button
                variant="ghost"
                size="icon"
                title="Pick from the list"
                aria-label="Pick from the list"
                onClick={() => {
                  setTyping(false);
                  setDraft({ ...pick, model: '' });
                }}
              >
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
            <SelectTrigger className="w-80" aria-label="Embedding model">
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
          {provider?.kind === 'llamacpp'
            ? 'No embedding model in your model folders yet. Put one there (for example bge-m3 or Qwen3-Embedding-0.6B in Q8_0), next to your text models, then come back.'
            : 'This provider lists no embedding model: type its name if it has one.'}
        </p>
      )}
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
      {provider?.kind === 'llamacpp' && models.length > 0 && (
        <p className="max-w-3xl text-sm text-muted-foreground">
          It runs in its own llama-server beside the chat model. To leave the GPU to the chat model, set GPU offload to 0 layers in its Load settings on the Text tab: questions are then
          embedded on the CPU (a fraction of a second each), but embedding whole books takes much longer.
        </p>
      )}

      {st && (
        <div className="max-w-3xl space-y-2 rounded-lg border p-4">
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
                {st.running ? <Loader2 className="animate-spin" /> : <Play />} {st.running ? 'Embedding…' : 'Embed all sources now'}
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
  const { data: privacy } = useQuery(privacyQuery);
  const { data: st } = useQuery({ queryKey: ['rerank'], queryFn: () => api<{ choice: { providerId: string; model: string } | null; error: string }>('/settings/rerank') });
  const [draft, setDraft] = useState<{ providerId: string; model: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const pick = draft ?? st?.choice ?? { providerId: '', model: '' };
  const provider = providers.find((p) => p.id === pick.providerId);
  const { data: models = [] } = useQuery({
    queryKey: ['rerank-models', pick.providerId],
    queryFn: () => api<string[]>(`/settings/rerank/models?providerId=${encodeURIComponent(pick.providerId)}`),
    enabled: !!pick.providerId,
  });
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
        <Select value={pick.providerId} onValueChange={(v) => setDraft({ providerId: v, model: '' })}>
          <SelectTrigger className="w-48" aria-label="Reranker provider">
            <SelectValue placeholder="Provider" />
          </SelectTrigger>
          <SelectContent>
            {providers.map((p) => (
              <SelectItem key={p.id} value={p.id} disabled={privacy?.localOnly && p.location === 'cloud'}>
                <ProviderIcon provider={p} className="size-4" />
                {p.name}
                {p.location === 'cloud' && <Cloud className="size-3.5 text-muted-foreground" aria-label="Cloud" />}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input className="w-80" list="rerank-models" placeholder="Model name" value={pick.model} onChange={(e) => setDraft({ ...pick, model: e.target.value })} aria-label="Reranker model" />
        <datalist id="rerank-models">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <Button disabled={!changed || saving} onClick={() => void save({ providerId: pick.providerId, model: pick.model.trim() })}>
          {saving && <Loader2 className="animate-spin" />} Use this model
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
