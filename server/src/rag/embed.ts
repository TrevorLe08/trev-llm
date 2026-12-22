import OpenAI from 'openai';
import { all, db, get, run, tx, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { friendlyError, HttpError, transient } from '../core/http.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { logUsage } from '../core/usage.ts';
import { estTokens } from '../chat/context.ts';
import { assertMayUse, localOnlyMode, mayUseHelper } from '../chat/privacy.ts';
import { checkPaidRequest } from '../chat/paid-guard.ts';
import { isEmbeddingModel } from '../models/gguf.ts';
import { embedRouterKey, scanModels } from '../models/llama.ts';
import { apiOf, asSaved, choiceProvider, resolveChoice, geminiEmbed, geminiModels, ModelChoice, publicChoice } from '../models/endpoint.ts';
import { openaiClient } from '../models/providers.ts';
import { modelId, vendorOf } from '../models/vendors.ts';
import { ensureIndexed, searchChunks, type Passage } from './chunks.ts';

// Search by meaning beside the keyword search: each passage of rag_fts gets a vector from the embedding model picked on
// the Models tab of the provider, a question gets one too, and the passages nearest to it are ranked together with BM25's. A question
// in Vietnamese then finds the English passage that says the same. Without a model, or while it fails or has not got to
// a source yet, the keyword search alone answers, as before.
export const EmbedChoice = ModelChoice; // a provider's model, or one at an endpoint typed on the tab (models/endpoint.ts)
export type EmbedChoice = ModelChoice;

export function embedChoice(): EmbedChoice | null {
  try {
    return resolveChoice(EmbedChoice.parse(JSON.parse(getSetting('embedding') ?? 'null')));
  } catch {
    return null;
  }
}
export const setEmbedChoice = (c: EmbedChoice | null) => setSetting('embedding', c && JSON.stringify(asSaved(c)));
const tag = (c: EmbedChoice) => `${c.providerId}:${c.model}`; // kept with each vector: another model's do not compare

const BATCH = 32; // passages per request
const MAX_DIMS = 1024; // shortcut: longer vectors are cut to 1024 (fine for Matryoshka models: Gemini, OpenAI, Qwen3); keep them whole if a model without that ever needs more
const QUERY_WAIT = 20_000; // ms; the first question may wait for a local model to load

export const unit = (v: number[]) => {
  const out = Float32Array.from(v.slice(0, MAX_DIMS));
  if (!out.length || !out.every(Number.isFinite)) throw new Error('The embedding model sent a broken vector (empty, NaN or Infinity)');
  const n = Math.hypot(...out) || 1;
  return out.map((x) => x / n);
};
// Vectors of another length come from another model (or a cut-off row): never similar, rather than compared half-way.
export const dot = (a: Float32Array, b: Float32Array) => {
  if (a.length !== b.length) return -1;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

// Refused (privacy.ts) for a cloud provider in local-only mode, like every other request to a model.
export async function embed(
  c: EmbedChoice,
  input: string[],
  signal?: AbortSignal,
  opts: { explicit?: boolean; conv?: Pick<ConversationRow, 'id' | 'project_id'> } = {},
): Promise<Float32Array[]> {
  const p = choiceProvider(c);
  assertMayUse(p, opts.conv);
  checkPaidRequest(p, {
    kind: 'embed',
    conversationId: opts.conv?.id,
    isExplicit: opts.explicit ?? true,
    consumeBypass: true,
    recordBurst: true,
  });
  if (apiOf(p, c) === 'gemini') {
    const vectors = await geminiEmbed(p, c.model, input, signal);
    logUsage({ kind: 'embed' }, c.providerId, c.model, { input: Math.round(input.reduce((a, s) => a + estTokens(s), 0)), output: 0 });
    return vectors.map(unit);
  }
  const client = p.kind === 'llamacpp' ? new OpenAI({ ...(await embedRouterKey()), maxRetries: 0 }) : await openaiClient(p);
  const res = await client.embeddings.create({ model: c.model, input, encoding_format: 'float' }, { signal });
  // Gemini (directly or through 9Router) reports no usage for embeddings: estimate it rather than log 0
  const tokens = res.usage?.prompt_tokens || res.usage?.total_tokens || Math.round(input.reduce((a, s) => a + estTokens(s), 0));
  logUsage({ kind: 'embed' }, c.providerId, c.model, { input: tokens, output: 0 });
  return res.data.sort((a, b) => a.index - b.index).map((d) => unit(d.embedding));
}

// What can be picked: llama.cpp's GGUF files that are embedding models, 9Router's own list of embedding models (its
// usual list leaves them out), else the models of the provider's list named like one.
export async function embeddingModels(p: ProviderRow, c?: Pick<EmbedChoice, 'custom'>): Promise<string[]> {
  if (p.kind === 'llamacpp') return scanModels().filter((m) => isEmbeddingModel(m.path)).map((m) => m.id);
  if (apiOf(p, c) === 'gemini') return geminiModels(p, 'embed');
  const vendor = vendorOf(p);
  if (vendor === 'anthropic') return []; // no embedding API
  if (!vendor) {
    const res = await fetch(`${p.base_url.replace(/\/$/, '')}/models/embedding`, { headers: { Authorization: `Bearer ${p.api_key || 'none'}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const list = res?.ok ? ((await res.json().catch(() => ({}))) as { data?: { id: string }[] }).data : undefined;
    if (list?.length) return list.map((m) => m.id);
  }
  return (await (await openaiClient(p)).models.list()).data.map((m) => modelId(m.id)).filter((id) => /embed/i.test(id));
}

// ---------- making the vectors, in the background ----------
const queue = new Map<string, boolean>(); // uploads with passages still to embed -> whether explicitly triggered
export const job = { running: false, error: '' };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function embedPatiently(c: EmbedChoice, input: string[], explicit: boolean) {
  for (let t = 0; ; t++) {
    try {
      return await embed(c, input, undefined, { explicit });
    } catch (err) {
      if (t >= 4 || !transient(err) || (err as { status?: number }).status !== 429) throw err;
      await wait(15_000 * (t + 1)); // rate limited (a free tier): wait it out
    }
  }
}

// Embeds the passages of these uploads that have no vector from the current model (none yet, or another model's).
export function queueEmbedding(ids: string[], explicit = false) {
  if (!embedChoice()) return;
  for (const id of ids) queue.set(id, (queue.get(id) ?? false) || explicit);
  if (!job.running) void drain();
}

async function drain() {
  job.running = true;
  job.error = '';
  try {
    for (let c = embedChoice(); c && queue.size; c = embedChoice()) {
      const [id, explicit] = queue.entries().next().value!;
      const model = tag(c);
      const todo = all<{ id: number; text: string; heading: string }>(
        'SELECT rowid AS id, text, heading FROM rag_fts f WHERE attachment_id = ? AND NOT EXISTS (SELECT 1 FROM rag_vec v WHERE v.chunk_id = f.rowid AND v.model = ?)',
        id, model,
      );
      let stale = false;
      for (let i = 0; i < todo.length && embedChoice() && tag(embedChoice()!) === model; i += BATCH) {
        const part = todo.slice(i, i + BATCH);
        const vecs = await embedPatiently(c, part.map((p) => (p.heading ? `${p.heading}\n${p.text}` : p.text)), explicit);
        if (vecs.length !== part.length) throw new Error(`The embedding model sent ${vecs.length} vectors for ${part.length} passages`);
        tx(() => {
          if (!get('SELECT 1 FROM attachments WHERE id = ?', id)) {
            stale = true;
            return;
          }
          part.forEach((p, j) => {
            const cur = get<{ text: string }>('SELECT text FROM rag_fts WHERE rowid = ? AND attachment_id = ?', p.id, id);
            if (!cur || cur.text !== p.text) {
              stale = true;
              return;
            }
            run('INSERT OR REPLACE INTO rag_vec (chunk_id, attachment_id, model, vec) VALUES (?, ?, ?, ?)', p.id, id, model, new Uint8Array(vecs[j].buffer));
          });
        });
        if (stale) break;
      }
      // the model changed half-way, or the source was re-indexed/dropped while awaiting embeddings: keep queued if still indexed
      const now = embedChoice();
      if (!now || (tag(now) === model && !stale)) queue.delete(id);
    }
  } catch (err) {
    job.error = friendlyError(err, 'Embedding');
    queue.clear(); // asked again by the next question, or by Build on the Models tab of the provider
  } finally {
    job.running = false;
  }
}

// Every source of every notebook, or of one: cut into passages first if no question has done it yet.
export async function embedAllSources(notebookId?: string, explicit = true) {
  const ids = all<{ id: string }>(
    `SELECT DISTINCT a.id FROM notebook_sources s JOIN attachments a ON a.id = s.attachment_id WHERE a.text IS NOT NULL${notebookId ? ' AND s.notebook_id = ?' : ''}`,
    ...(notebookId ? [notebookId] : []),
  ).map((r) => r.id);
  try {
    await ensureIndexed(ids);
  } catch (err) {
    job.error = friendlyError(err, 'Indexing');
  }
  queueEmbedding(ids, explicit);
}

export function embedStatus() {
  const c = embedChoice();
  const n = (sql: string, ...a: string[]) => get<{ n: number }>(sql, ...a)!.n;
  const inNotebooks = 'attachment_id IN (SELECT attachment_id FROM notebook_sources)';
  return {
    choice: publicChoice(c),
    passages: n(`SELECT count(*) AS n FROM rag_fts WHERE ${inNotebooks}`),
    embedded: c ? n(`SELECT count(*) AS n FROM rag_vec WHERE model = ? AND ${inNotebooks}`, tag(c)) : 0,
    // sources no question has read yet: their passages are not counted until then (or Build)
    unindexed: n(`SELECT count(DISTINCT a.id) AS n FROM notebook_sources s JOIN attachments a ON a.id = s.attachment_id WHERE a.text IS NOT NULL AND a.id NOT IN (SELECT attachment_id FROM rag_indexed)`),
    running: job.running,
    error: job.error,
    stored: storedVectors(),
  };
}

// The same for one notebook's sources, shown on its page: how far search by meaning has got there.
export function notebookEmbedStatus(notebookId: string) {
  const c = embedChoice();
  const n = (sql: string, ...a: string[]) => get<{ n: number }>(sql, ...a)!.n;
  const mine = 'attachment_id IN (SELECT attachment_id FROM notebook_sources WHERE notebook_id = ?)';
  const ids = all<{ id: string }>('SELECT attachment_id AS id FROM notebook_sources WHERE notebook_id = ?', notebookId).map((r) => r.id);
  return {
    model: c?.model ?? null,
    passages: n(`SELECT count(*) AS n FROM rag_fts WHERE ${mine}`, notebookId),
    embedded: c ? n(`SELECT count(*) AS n FROM rag_vec WHERE model = ? AND ${mine}`, tag(c), notebookId) : 0,
    unindexed: n(`SELECT count(*) AS n FROM notebook_sources s JOIN attachments a ON a.id = s.attachment_id WHERE s.notebook_id = ? AND a.text IS NOT NULL AND a.id NOT IN (SELECT attachment_id FROM rag_indexed)`, notebookId),
    running: job.running && ids.some((id) => queue.has(id)),
    error: job.error,
    // each source: its passages (none until it is read: indexed) and how many have this model's vector
    sources: all<{ id: string; passages: number; embedded: number; indexed: number }>(
      `SELECT s.attachment_id AS id, (SELECT count(*) FROM rag_fts f WHERE f.attachment_id = s.attachment_id) AS passages,
        ${c ? '(SELECT count(*) FROM rag_vec v WHERE v.attachment_id = s.attachment_id AND v.model = ?)' : '0'} AS embedded,
        EXISTS (SELECT 1 FROM rag_indexed i WHERE i.attachment_id = s.attachment_id) AS indexed
      FROM notebook_sources s WHERE s.notebook_id = ?`,
      ...(c ? [tag(c)] : []),
      notebookId,
    ).map((r) => ({ ...r, indexed: !!r.indexed })),
  };
}

// What rag_vec holds, per model that made it: the one in use, and any left from an earlier one.
export function storedVectors() {
  const c = embedChoice();
  return all<{ model: string; count: number; bytes: number }>('SELECT model, count(*) AS count, sum(length(vec)) AS bytes FROM rag_vec GROUP BY model').map((r) => {
    const at = r.model.indexOf(':');
    return { providerId: r.model.slice(0, at), model: r.model.slice(at + 1), count: r.count, bytes: r.bytes, inUse: !!c && r.model === tag(c) };
  });
}

// Deletes the vectors of the models not in use, or every vector. VACUUM after: deleted rows are overwritten
// (secure_delete) but the file only gets smaller this way.
export function deleteVectors(everything: boolean) {
  const c = embedChoice();
  const gone = everything || !c ? run('DELETE FROM rag_vec') : run('DELETE FROM rag_vec WHERE model != ?', tag(c));
  cache.clear();
  db.exec('VACUUM');
  return Number(gone.changes);
}

// ---------- searching ----------
// The vectors of one upload, kept in memory while they stay the same: same count and same newest passage (cut again,
// as dropIndex does, gives new passage ids even when there are as many). The uploads read least recently go first.
const MAX_CACHED = 200;
const cache = new Map<string, { model: string; count: number; last: number; ids: number[]; vecs: Float32Array[] }>();
function vectorsOf(id: string, model: string) {
  const { n: count, m: last } = get<{ n: number; m: number | null }>('SELECT count(*) AS n, max(chunk_id) AS m FROM rag_vec WHERE attachment_id = ? AND model = ?', id, model)!;
  const had = cache.get(id);
  cache.delete(id); // set again below: the Map's order is the reading order
  if (had?.model === model && had.count === count && had.last === (last ?? 0)) return void cache.set(id, had), had;
  // a blob that is not whole floats is a broken row: left out instead of read as garbage
  const rows = all<{ chunk_id: number; vec: Uint8Array }>('SELECT chunk_id, vec FROM rag_vec WHERE attachment_id = ? AND model = ?', id, model).filter((r) => r.vec.byteLength > 0 && r.vec.byteLength % 4 === 0);
  const v = { model, count, last: last ?? 0, ids: rows.map((r) => r.chunk_id), vecs: rows.map((r) => new Float32Array(new Uint8Array(r.vec).buffer)) };
  cache.set(id, v);
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return v;
}

const RRF = 60; // reciprocal rank fusion: a passage's score is the sum of 1 / (RRF + rank) over the two rankings
const FLOOR = 0.3; // shortcut: cosine under which a passage is unrelated for any model; tune per model if one scores everything high
const SPREAD = 0.15; // of cosine below the nearest passage: further ones are only nearest by default
const SAME = 0.97; // cosine above which two passages say the same (one book quoting another, an edition twice)

// Both rankings into one, best first, each passage once, near-duplicates of a better one left out.
export function fuse(lists: Passage[][], limit: number, vecOf: (id: number) => Float32Array | undefined): Passage[] {
  const by = new Map<number, Passage>();
  for (const list of lists)
    list.forEach((p, i) => {
      const s = 1 / (RRF + i + 1);
      const had = by.get(p.id);
      by.set(p.id, { ...(had ?? p), score: (had?.score ?? 0) + s });
    });
  const kept: Passage[] = [];
  for (const p of [...by.values()].sort((a, b) => b.score - a.score)) {
    const v = vecOf(p.id);
    if (v && kept.some((k) => { const w = vecOf(k.id); return !!w && dot(v, w) > SAME; })) continue;
    if (kept.push(p) >= limit) break;
  }
  return kept;
}

// The passages of these uploads that best match `query`, by its words and by its meaning. Embeds what is missing as it goes.
export async function hybridSearch(
  query: string,
  ids: string[],
  limit: number,
  conv?: Pick<ConversationRow, 'id' | 'project_id'>,
): Promise<Passage[]> {
  const words = searchChunks(query, ids, limit);
  const c = embedChoice();
  if (!c || !ids.length || !query.trim()) return words;
  try {
    const p = choiceProvider(c);
    if (!mayUseHelper(p, conv)) return words;
    assertMayUse(p, conv);
    checkPaidRequest(p, { kind: 'embed', conversationId: conv?.id, isExplicit: false, peekBypass: true });
  } catch (err) {
    if (!(!localOnlyMode() && err instanceof HttpError && err.status === 400 && /is local only:/i.test(err.message))) {
      job.error = friendlyError(err, 'Embedding');
    }
    return words;
  }
  queueEmbedding(ids, false);
  let q: Float32Array;
  try {
    [q] = await embed(c, [query], AbortSignal.timeout(QUERY_WAIT), { explicit: false, conv });
  } catch (err) {
    if (!(!localOnlyMode() && err instanceof HttpError && err.status === 400 && /is local only:/i.test(err.message))) {
      job.error = friendlyError(err, 'Embedding');
    }
    return words;
  }
  const model = tag(c);
  const vec = new Map<number, Float32Array>();
  const near: { id: number; sim: number }[] = [];
  for (const id of ids) {
    const v = vectorsOf(id, model);
    v.ids.forEach((cid, i) => {
      vec.set(cid, v.vecs[i]);
      near.push({ id: cid, sim: dot(q, v.vecs[i]) });
    });
  }
  near.sort((a, b) => b.sim - a.sim);
  const best = near[0]?.sim ?? 0;
  const top = near.slice(0, limit).filter((x) => x.sim >= Math.max(FLOOR, best - SPREAD));
  if (!top.length) return words;
  const rows = new Map(
    all<Passage>(`SELECT rowid AS id, attachment_id, start, page, heading, text, 0 AS score FROM rag_fts WHERE rowid IN (${top.map(() => '?').join(', ')})`, ...top.map((x) => x.id)).map((p) => [p.id, p]),
  );
  return fuse([words, top.flatMap((x) => rows.get(x.id) ?? [])], limit, (id) => vec.get(id));
}
