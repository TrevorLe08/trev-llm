import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { all, run, type ProviderRow } from '../core/db.ts';
import { getProvider, listModels, listModelsWithState } from '../models/providers.ts';
import { streamRound } from '../chat/stream.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { clearModelError, noteModelError } from '../models/model-errors.ts';
import { routerApi } from '../models/llama.ts';
import { defaultLocation } from '../core/location.ts';
import { assertMayUse } from '../chat/privacy.ts';

export const providers = Router();

// API keys never leave the server.
const publicProvider = ({ api_key, ...p }: ProviderRow) => ({ ...p, hasKey: !!api_key });

const Icon = z.string().trim().max(64); // '' = guessed from the name

const ProviderBody = z.union([
  z.object({
    name: z.string().trim().min(1).max(100),
    icon: Icon.optional(), // omitted = keep
    kind: z.enum(['openai', 'anthropic', 'gemini']), // the API it speaks: OpenAI-compatible, Anthropic-compatible, Google SDK
    base_url: z.url({ protocol: /^https?$/ }),
    api_key: z.string().max(500).optional(), // omitted = keep, '' = clear
    location: z.enum(['local', 'cloud']).optional(), // omitted: guessed when added, kept when edited
  }),
  // run by this app: no address or key to configure, always local
  z.object({
    name: z.string().trim().min(1).max(100),
    icon: Icon.optional(),
    kind: z.literal('llamacpp'),
    base_url: z.literal('').default(''),
    api_key: z.undefined().optional(),
    location: z.literal('local').optional(),
  }),
]);

providers.get('/', (_req, res) => {
  res.json(all<ProviderRow>('SELECT * FROM providers ORDER BY rowid').map(publicProvider));
});

providers.post('/', (req, res) => {
  const b = ProviderBody.parse(req.body);
  const id = randomUUID();
  const url = b.base_url.replace(/\/+$/, '');
  run(
    'INSERT INTO providers (id, name, kind, base_url, api_key, location, icon) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, b.name, b.kind, url, b.api_key ?? '', b.location ?? defaultLocation(b.kind, url), b.icon ?? '',
  );
  res.json(publicProvider(getProvider(id)));
});

providers.put('/:id', (req, res) => {
  const p = getProvider(req.params.id);
  const b = ProviderBody.parse(req.body);
  run(
    'UPDATE providers SET name = ?, kind = ?, base_url = ?, api_key = ?, location = ?, icon = ? WHERE id = ?',
    b.name, b.kind, b.base_url.replace(/\/+$/, ''), b.api_key ?? p.api_key, b.kind === 'llamacpp' ? 'local' : (b.location ?? p.location), b.icon ?? p.icon, p.id,
  );
  res.json(publicProvider(getProvider(p.id)));
});

// Just the icon (picked in the icon picker): null goes back to the guess.
providers.put('/:id/icon', (req, res) => {
  const { icon } = z.object({ icon: Icon.min(1).nullable() }).parse(req.body);
  run('UPDATE providers SET icon = ? WHERE id = ?', icon ?? '', getProvider(req.params.id).id);
  res.json({ ok: true });
});

providers.delete('/:id', (req, res) => {
  run('DELETE FROM providers WHERE id = ?', req.params.id);
  run('DELETE FROM model_icons WHERE provider_id = ?', req.params.id);
  run('DELETE FROM model_hidden WHERE provider_id = ?', req.params.id);
  run('DELETE FROM model_removed WHERE provider_id = ?', req.params.id);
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

// Hides or shows several models at once (a new provider lists dozens): hidden ones stay on the Models page only.
providers.put('/:id/hidden', (req, res) => {
  const { models, hidden } = z.object({ models: z.array(z.string().min(1)).max(5000), hidden: z.boolean() }).parse(req.body);
  const p = getProvider(req.params.id);
  for (const model of models) {
    if (hidden) run('INSERT OR IGNORE INTO model_hidden (provider_id, model) VALUES (?, ?)', p.id, model);
    else run('DELETE FROM model_hidden WHERE provider_id = ? AND model = ?', p.id, model);
  }
  res.json({ ok: true });
});

// Removes several models from this app's lists, or brings them back: the provider still has them, they are just not
// listed anywhere here. GET lists the removed ones, to bring back.
providers.get('/:id/removed', (req, res) => {
  res.json(all<{ model: string }>('SELECT model FROM model_removed WHERE provider_id = ? ORDER BY model', getProvider(req.params.id).id).map((r) => r.model));
});
providers.put('/:id/removed', (req, res) => {
  const { models, removed } = z.object({ models: z.array(z.string().min(1)).max(5000), removed: z.boolean() }).parse(req.body);
  const p = getProvider(req.params.id);
  for (const model of models) {
    if (removed) run('INSERT OR IGNORE INTO model_removed (provider_id, model) VALUES (?, ?)', p.id, model);
    else run('DELETE FROM model_removed WHERE provider_id = ? AND model = ?', p.id, model);
  }
  res.json({ ok: true });
});

// The icon shown for a model: a logo key ("lobe:gemini") or an emoji the user picked; null goes back to the guess.
providers.put('/:id/icons', (req, res) => {
  const { model, icon } = z.object({ model: z.string().min(1), icon: z.string().trim().min(1).max(64).nullable() }).parse(req.body);
  const p = getProvider(req.params.id);
  if (icon) run('INSERT INTO model_icons (provider_id, model, icon) VALUES (?, ?, ?) ON CONFLICT (provider_id, model) DO UPDATE SET icon = excluded.icon', p.id, model, icon);
  else run('DELETE FROM model_icons WHERE provider_id = ? AND model = ?', p.id, model);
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
  assertMayUse(p);
  const t0 = Date.now();
  try {
    // through the same reader as a chat, so Claude and Gemini answer through their own APIs
    let reply = '';
    const body = { model, messages: [{ role: 'user' as const, content: 'Reply with just: OK' }], stream: true as const, stream_options: { include_usage: true } };
    await streamRound(p, body, AbortSignal.timeout(60_000), () => {}, (text) => (reply += text), { kind: 'chat' });
    clearModelError(p.id, model);
    res.json({ ok: true, ms: Date.now() - t0, reply: reply.trim().slice(0, 200) });
  } catch (err) {
    const flagged = noteModelError(p.id, model, err);
    res.json({ ok: false, ms: Date.now() - t0, error: `${flagged ? `[${flagged.label}] ` : ''}${friendlyError(err, p.name)}`.slice(0, 500) });
  }
});

// llama.cpp: the router loads with the model's saved load settings (preset); progress comes on /api/llama/events.
providers.post('/:id/load', async (req, res) => {
  if (getProvider(req.params.id).kind !== 'llamacpp') throw new HttpError(400, 'Only llama.cpp loads and unloads models');
  res.json(await routerApi('/models/load', { body: { model: z.object({ model: z.string().min(1) }).parse(req.body).model } }));
});

providers.post('/:id/unload', async (req, res) => {
  const { instance_id } = z.object({ instance_id: z.string().min(1) }).parse(req.body);
  if (getProvider(req.params.id).kind !== 'llamacpp') throw new HttpError(400, 'Only llama.cpp loads and unloads models');
  res.json(await routerApi('/models/unload', { body: { model: instance_id } }));
});
