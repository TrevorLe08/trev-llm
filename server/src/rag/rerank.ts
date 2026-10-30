import { get, type ProviderRow } from '../core/db.ts';
import { friendlyError } from '../core/http.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { isEmbeddingModel } from '../models/gguf.ts';
import { rerankRouterKey, scanModels } from '../models/llama.ts';
import type { Passage } from './chunks.ts';
import { EmbedChoice } from './embed.ts';

// A reranker reads the question and each passage together and scores how well the passage answers it: more exact
// than the keyword and meaning rankings, which look at each side alone, but slower, so it only reorders their best
// POOL. Optional, picked on the Models page beside the embedding model; without one, or while it fails, the fused
// ranking stands.
export function rerankChoice(): EmbedChoice | null {
  try {
    return EmbedChoice.parse(JSON.parse(getSetting('rerank') ?? 'null'));
  } catch {
    return null;
  }
}
export const setRerankChoice = (c: EmbedChoice | null) => setSetting('rerank', c && JSON.stringify(c));

const POOL = 20; // passages reordered
const WAIT = 15_000; // ms; the first question may wait for a local model to load
export const status = { error: '' };

// Scores of `docs` against `query`, in their order, from llama.cpp's /v1/rerank or a provider's /rerank (the same shape
// at Jina, Cohere, vLLM and others: results of index and relevance_score). Refused for a cloud provider in local-only mode.
export async function rerank(c: EmbedChoice, query: string, docs: string[], signal?: AbortSignal): Promise<number[]> {
  const p = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', c.providerId);
  if (!p) throw new Error('The reranking provider no longer exists');
  assertMayUse(p);
  const { baseURL, apiKey } = p.kind === 'llamacpp' ? await rerankRouterKey() : { baseURL: p.base_url, apiKey: p.api_key };
  const res = await fetch(`${baseURL.replace(/\/$/, '')}/rerank`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey || 'none'}` },
    body: JSON.stringify({ model: c.model, query, documents: docs, top_n: docs.length }),
    signal,
  });
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`), { status: res.status });
  const { results } = (await res.json()) as { results?: { index: number; relevance_score: number }[] };
  if (!Array.isArray(results)) throw new Error('The reranker answered without results');
  const scores = docs.map(() => -Infinity);
  for (const r of results) if (Number.isInteger(r.index) && r.index >= 0 && r.index < docs.length) scores[r.index] = r.relevance_score;
  return scores;
}

// Scores as 0..1, best first being the largest, so "a share of the best one" still means something: some rerankers
// give probabilities already, others raw logits.
export const toUnit = (scores: number[]) => (scores.every((s) => s >= 0 && s <= 1) ? scores : scores.map((s) => 1 / (1 + Math.exp(-s))));

// The best POOL of `hits` reordered by the reranker against `query` (the rest dropped: they ranked below those already);
// `hits` as they were when there is none or it fails.
export async function rerankHits(query: string, hits: Passage[]): Promise<Passage[]> {
  const c = rerankChoice();
  if (!c || hits.length < 2) return hits;
  const top = hits.slice(0, POOL);
  try {
    const s = toUnit(await rerank(c, query, top.map((p) => p.text), AbortSignal.timeout(WAIT)));
    status.error = '';
    return top.map((p, i) => ({ ...p, score: s[i] })).sort((a, b) => b.score - a.score);
  } catch (err) {
    status.error = friendlyError(err, 'Reranker');
    return hits;
  }
}

// What can be picked: llama.cpp's GGUF files named like a reranker; other providers' rerankers are typed by name.
export const rerankModels = (p: ProviderRow) => (p.kind === 'llamacpp' ? scanModels().filter((m) => /rerank/i.test(m.id) && isEmbeddingModel(m.path)).map((m) => m.id) : []);
