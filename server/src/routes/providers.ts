import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { all, run, type ProviderRow } from '../core/db.ts';
import { getProvider, listModels, listModelsWithState, lmstudio, openaiClient } from '../models/providers.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { clearModelError, noteModelError } from '../models/model-errors.ts';
import { routerApi } from '../models/llama.ts';

export const providers = Router();

// API keys never leave the server.
const publicProvider = ({ api_key, ...p }: ProviderRow) => ({ ...p, hasKey: !!api_key });

const ProviderBody = z.union([
  z.object({
    name: z.string().trim().min(1).max(100),
    kind: z.enum(['lmstudio', 'openai']),
    base_url: z.url({ protocol: /^https?$/ }),
    api_key: z.string().max(500).optional(), // omitted = keep, '' = clear
  }),
  // run by this app: no address or key to configure
  z.object({ name: z.string().trim().min(1).max(100), kind: z.literal('llamacpp'), base_url: z.literal('').default(''), api_key: z.undefined().optional() }),
]);

providers.get('/', (_req, res) => {
  res.json(all<ProviderRow>('SELECT * FROM providers ORDER BY rowid').map(publicProvider));
});

providers.post('/', (req, res) => {
  const b = ProviderBody.parse(req.body);
  const id = randomUUID();
  run('INSERT INTO providers VALUES (?, ?, ?, ?, ?)', id, b.name, b.kind, b.base_url.replace(/\/+$/, ''), b.api_key ?? '');
  res.json(publicProvider(getProvider(id)));
});

providers.put('/:id', (req, res) => {
  const p = getProvider(req.params.id);
  const b = ProviderBody.parse(req.body);
  run(
    'UPDATE providers SET name = ?, kind = ?, base_url = ?, api_key = ? WHERE id = ?',
    b.name, b.kind, b.base_url.replace(/\/+$/, ''), b.api_key ?? p.api_key, p.id,
  );
  res.json(publicProvider(getProvider(p.id)));
});

providers.delete('/:id', (req, res) => {
  run('DELETE FROM providers WHERE id = ?', req.params.id);
  res.json({ ok: true });
});

providers.get('/:id/models', async (req, res) => {
  res.json(await listModelsWithState(getProvider(req.params.id)));
});

providers.put('/:id/stars', (req, res) => {
  const { model, starred } = z.object({ model: z.string().min(1), starred: z.boolean() }).parse(req.body);
  const p = getProvider(req.params.id);
  if (starred) run('INSERT OR IGNORE INTO model_stars (provider_id, model) VALUES (?, ?)', p.id, model);
  else run('DELETE FROM model_stars WHERE provider_id = ? AND model = ?', p.id, model);
  res.json({ ok: true });
});

providers.post('/:id/test', async (req, res) => {
  try {
    res.json({ ok: true, count: (await listModels(getProvider(req.params.id))).length });
  } catch (err) {
    res.json({ ok: false, error: (err as Error).message });
  }
});

// Sends one tiny real request so the user knows the model actually answers (key, quota, billing, upstream all OK).
// No max_tokens: reasoning models reject it, which would report a working model as broken.
providers.post('/:id/test-model', async (req, res) => {
  const { model } = z.object({ model: z.string().min(1) }).parse(req.body);
  const p = getProvider(req.params.id);
  const t0 = Date.now();
  try {
    const r = await (await openaiClient(p)).chat.completions.create(
      { model, messages: [{ role: 'user', content: 'Reply with just: OK' }] },
      { timeout: 60_000 },
    );
    clearModelError(p.id, model);
    res.json({ ok: true, ms: Date.now() - t0, reply: (r.choices[0]?.message?.content ?? '').trim().slice(0, 200) });
  } catch (err) {
    const flagged = noteModelError(p.id, model, err);
    res.json({ ok: false, ms: Date.now() - t0, error: `${flagged ? `[${flagged.label}] ` : ''}${friendlyError(err, p.name)}`.slice(0, 500) });
  }
});

const LoadBody = z.object({
  model: z.string().min(1),
  context_length: z.number().int().positive().optional(),
  flash_attention: z.boolean().optional(),
  offload_kv_cache_to_gpu: z.boolean().optional(),
  eval_batch_size: z.number().int().positive().optional(),
});

const lmsProvider = (id: string) => {
  const p = getProvider(id);
  if (p.kind !== 'lmstudio') throw new HttpError(400, 'Only LM Studio providers can load/unload models');
  return p;
};

// llama.cpp: the router loads with the model's saved load settings (preset); progress comes on /api/llama/events.
providers.post('/:id/load', async (req, res) => {
  const p = getProvider(req.params.id);
  if (p.kind === 'llamacpp') return void res.json(await routerApi('/models/load', { body: { model: z.object({ model: z.string().min(1) }).parse(req.body).model } }));
  res.json(await lmstudio(lmsProvider(req.params.id), '/api/v1/models/load', { ...LoadBody.parse(req.body), echo_load_config: true }));
});

providers.post('/:id/unload', async (req, res) => {
  const { instance_id } = z.object({ instance_id: z.string().min(1) }).parse(req.body);
  if (getProvider(req.params.id).kind === 'llamacpp') return void res.json(await routerApi('/models/unload', { body: { model: instance_id } }));
  res.json(await lmstudio(lmsProvider(req.params.id), '/api/v1/models/unload', { instance_id }));
});
