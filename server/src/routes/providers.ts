import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { all, deleteProviderData, get, run, type ProviderRow } from '../core/db.ts';
import { clearModelListCache, getProvider, listModels, listModelsWithState } from '../models/providers.ts';
import { streamRound } from '../chat/stream.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { clearModelError, noteModelError } from '../models/model-errors.ts';
import { routerApi } from '../models/llama.ts';
import { sdBinary, sdSettings } from '../models/sd.ts';
import { defaultCategory, defaultLocation, isBuiltIn } from '../core/location.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { isMetadataUrl, ownApp } from '../agent/screenshot.ts';
import { PaidGuardSchema, dailyUsageOf, grantAllowOnce, guardOf, serializeGuard } from '../chat/paid-guard.ts';

export const providers = Router();

// API keys never leave the server.
const publicProvider = ({ api_key, guard_json, ...p }: ProviderRow) => {
  const category = p.category || defaultCategory(p.kind, p.base_url, p.location);
  const full = { ...p, category, guard_json };
  return {
    ...p,
    category,
    hasKey: !!api_key,
    guard: guardOf(full),
    dailyUsage: dailyUsageOf(full),
  };
};

const ENGINE = { llamacpp: 'llama.cpp', sdcpp: 'stable-diffusion.cpp' }; // the built-in ones, by kind
const Icon = z.string().trim().max(64); // '' = guessed from the name
const Category = z.enum(['local', 'cloud', 'paid']);

const ProviderBody = z.union([
  z.object({
    name: z.string().trim().min(1).max(100),
    icon: Icon.optional(), // omitted = keep
    kind: z.enum(['openai', 'anthropic', 'gemini']), // the API it speaks: OpenAI-compatible, Anthropic-compatible, Google SDK
    base_url: z
      .url({ protocol: /^https?$/ })
      .refine((u) => !ownApp(u) && !isMetadataUrl(u), 'That address is not allowed'),
    api_key: z.string().max(500).optional(), // omitted = keep, '' = clear
    location: z.enum(['local', 'cloud']).optional(), // omitted: guessed when added, kept when edited
    category: Category.optional(),
    guard: PaidGuardSchema.partial().optional(),
  }),
  // run by this app: no address or key to configure, always local
  z.object({
    name: z.string().trim().min(1).max(100),
    icon: Icon.optional(),
    kind: z.enum(['llamacpp', 'sdcpp']),
    base_url: z.literal('').default(''),
    api_key: z.undefined().optional(),
    location: z.literal('local').optional(),
    category: z.literal('local').optional(),
  }),
]);

providers.get('/', (_req, res) => {
  res.json(all<ProviderRow>('SELECT * FROM providers ORDER BY rowid').map(publicProvider));
});

providers.post('/', (req, res) => {
  const b = ProviderBody.parse(req.body);
  if (isBuiltIn(b.kind) && get('SELECT 1 FROM providers WHERE kind = ? LIMIT 1', b.kind)) {
    throw new HttpError(400, `${ENGINE[b.kind as keyof typeof ENGINE]} is a built-in provider and cannot be added more than once`);
  }
  const id = randomUUID();
  const url = b.base_url.replace(/\/+$/, '');
  const location = isBuiltIn(b.kind) ? 'local' : b.category ? (b.category === 'local' ? 'local' : 'cloud') : (b.location ?? defaultLocation(b.kind, url));
  const category = isBuiltIn(b.kind) ? 'local' : (b.category ?? defaultCategory(b.kind, url, location));
  const guardJson = 'guard' in b && b.guard ? serializeGuard(b.guard) : '{}';
  run(
    'INSERT INTO providers (id, name, kind, base_url, api_key, location, category, icon, guard_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, b.name, b.kind, url, b.api_key ?? '', location, category, b.icon ?? '', guardJson,
  );
  res.json(publicProvider(getProvider(id)));
});

const sameOrigin = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

providers.put('/:id', (req, res) => {
  const p = getProvider(req.params.id);
  const b = ProviderBody.parse(req.body);
  if (isBuiltIn(p.kind) && b.kind !== p.kind) throw new HttpError(400, `Built-in ${ENGINE[p.kind as keyof typeof ENGINE]} cannot change its type`);
  if (!isBuiltIn(p.kind) && isBuiltIn(b.kind)) throw new HttpError(400, `${ENGINE[b.kind as keyof typeof ENGINE]} is a built-in provider and cannot be duplicated`);
  const url = b.base_url.replace(/\/+$/, '');
  const location = isBuiltIn(b.kind) ? 'local' : b.category ? (b.category === 'local' ? 'local' : 'cloud') : (b.location ?? p.location);
  const category =
    isBuiltIn(b.kind)
      ? 'local'
      : b.category
        ? b.category
        : b.location && b.location !== p.location
          ? b.location === 'local'
            ? 'local'
            : defaultCategory(b.kind, url, 'cloud')
          : p.category || defaultCategory(b.kind, url, location);
  const guardJson = 'guard' in b && b.guard ? serializeGuard(b.guard, p.guard_json) : (p.guard_json ?? '{}');
  const nextKey = b.api_key !== undefined ? b.api_key : sameOrigin(url, p.base_url) ? p.api_key : '';
  run(
    'UPDATE providers SET name = ?, kind = ?, base_url = ?, api_key = ?, location = ?, category = ?, icon = ?, guard_json = ? WHERE id = ?',
    b.name, b.kind, url, nextKey, location, category, b.icon ?? p.icon, guardJson, p.id,
  );
  clearModelListCache(p.id);
  res.json(publicProvider(getProvider(p.id)));
});

// Grants a single-use bypass past a Paid provider's daily token quota.
providers.post('/:id/allow-once', (req, res) => {
  const p = getProvider(req.params.id);
  grantAllowOnce(p.id);
  res.json({ ok: true });
});

// Just the icon (picked in the icon picker): null goes back to the guess.
providers.put('/:id/icon', (req, res) => {
  const { icon } = z.object({ icon: Icon.min(1).nullable() }).parse(req.body);
  run('UPDATE providers SET icon = ? WHERE id = ?', icon ?? '', getProvider(req.params.id).id);
  res.json({ ok: true });
});

providers.delete('/:id', (req, res) => {
  const p = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', req.params.id);
  if (p && isBuiltIn(p.kind)) throw new HttpError(400, `Built-in ${ENGINE[p.kind as keyof typeof ENGINE]} cannot be deleted`);
  // what was saved per model goes with the provider, so a new one that reuses the id starts clean
  deleteProviderData(req.params.id);
  clearModelListCache(req.params.id);
  res.json({ ok: true });
});

providers.get('/:id/models', async (req, res) => {
  const p = getProvider(req.params.id);
  assertMayUse(p);
  res.json(await listModelsWithState(p, { refresh: req.query.refresh === '1' }));
});

providers.put('/:id/stars', (req, res) => {
  const { model, starred } = z.object({ model: z.string().min(1), starred: z.boolean() }).parse(req.body);
  const p = getProvider(req.params.id);
  if (starred) run('INSERT OR IGNORE INTO model_stars (provider_id, model) VALUES (?, ?)', p.id, model);
  else run('DELETE FROM model_stars WHERE provider_id = ? AND model = ?', p.id, model);
  res.json({ ok: true });
});

// Hides or shows several models at once (a new provider lists dozens): hidden ones stay on the Models tab of the provider only.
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

// Adds or updates a manual custom model ID for proxies that omit or restrict /models.
providers.post('/:id/custom-models', (req, res) => {
  const { model, name } = z.object({ model: z.string().trim().min(1).max(300), name: z.string().trim().max(120).optional() }).parse(req.body);
  const p = getProvider(req.params.id);
  if (p.kind === 'llamacpp') throw new HttpError(400, 'Built-in llama.cpp scans local model files automatically');
  if (p.kind === 'sdcpp') throw new HttpError(400, 'Add its models from their files, on its Models tab');
  run(
    'INSERT INTO model_custom (provider_id, model, name) VALUES (?, ?, ?) ON CONFLICT (provider_id, model) DO UPDATE SET name = excluded.name',
    p.id, model, name ?? '',
  );
  run('DELETE FROM model_removed WHERE provider_id = ? AND model = ?', p.id, model);
  run('DELETE FROM model_hidden WHERE provider_id = ? AND model = ?', p.id, model);
  res.json({ ok: true });
});

providers.delete('/:id/custom-models', (req, res) => {
  const { model } = z.object({ model: z.string().min(1) }).parse(req.body);
  const p = getProvider(req.params.id);
  run('DELETE FROM model_custom WHERE provider_id = ? AND model = ?', p.id, model);
  run('DELETE FROM model_hidden WHERE provider_id = ? AND model = ?', p.id, model);
  run('DELETE FROM model_removed WHERE provider_id = ? AND model = ?', p.id, model);
  res.json({ ok: true });
});

// Restores every removed model and unhides every hidden model for this provider in one step.
providers.post('/:id/import-all', (req, res) => {
  const p = getProvider(req.params.id);
  const restoredRemoved = run('DELETE FROM model_removed WHERE provider_id = ?', p.id).changes;
  const unhidden = run('DELETE FROM model_hidden WHERE provider_id = ?', p.id).changes;
  res.json({ ok: true, restoredRemoved: Number(restoredRemoved), unhidden: Number(unhidden) });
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
  const p = getProvider(req.params.id);
  assertMayUse(p);
  if (p.kind === 'sdcpp') {
    return void res.json(sdBinary() ? { ok: true, count: sdSettings().models.length } : { ok: false, error: 'Not installed: press Install on the Models tab' });
  }
  try {
    res.json({ ok: true, count: (await listModels(p, { refresh: true })).length });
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
    await streamRound(p, body, AbortSignal.timeout(60_000), () => {}, (text) => (reply += text), { kind: 'test' });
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
