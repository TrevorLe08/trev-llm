import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../core/db.ts';
import { CUSTOM, EP, endpoints } from '../models/endpoint.ts';
import { ALL, listSettings, saveSettings } from '../models/model-settings.ts';
import { getProvider } from '../models/providers.ts';
import { Params } from '../chat/schema.ts';
import { RESOLUTIONS } from '../chat/videos.ts';

export const modelSettings = Router();

modelSettings.get('/model-settings', (_req, res) => {
  res.json(listSettings());
});

// providerId/model '*' = the defaults for every model.
modelSettings.put('/model-settings', (req, res) => {
  const b = z.object({ providerId: z.string().min(1), model: z.string().min(1), systemPrompt: z.string().max(200_000), params: Params }).parse(req.body);
  if (b.providerId !== ALL) getProvider(b.providerId);
  saveSettings(b.providerId, b.model, b.systemPrompt, b.params);
  res.json(listSettings());
});

// Whose model a price or icon is for: a provider, a sub provider (ep-…) or the endpoint typed on a tab (custom); the
// Image, Voice, Title and Decision tabs pick from all three.
const assertOwner = (id: string) => {
  if (id !== CUSTOM && !endpoints().some((e) => EP + e.id === id)) getProvider(id);
};

// What models cost (USD per million tokens, and per call for one that counts no tokens: a picture), for the cost shown
// under replies and on the Usage page; the client works it out from the tokens and calls.
const listPrices = () =>
  all<Record<string, unknown> & { perSecond: string | null }>('SELECT provider_id AS providerId, model, input, cached, output, per_call AS perCall, picture, per_second AS perSecond FROM model_prices').map((p) => ({ ...p, perSecond: p.perSecond ? JSON.parse(p.perSecond) : null }));
modelSettings.get('/model-prices', (_req, res) => void res.json(listPrices()));

// Several models of one provider at once; price null: forget it. perCall or picture left out keeps the one saved (a model's
// Settings sends only the token prices).
modelSettings.put('/model-prices', (req, res) => {
  const usd = z.number().min(0).max(10_000);
  const price = z.object({ input: usd, cached: usd.nullable(), output: usd, perCall: usd.nullable().optional(), picture: usd.nullable().optional(), perSecond: z.partialRecord(z.enum([...RESOLUTIONS, '*']), usd).nullable().optional() }).nullable();
  const b = z.object({ providerId: z.string().min(1), prices: z.array(z.object({ model: z.string().min(1), price })).max(1000) }).parse(req.body);
  assertOwner(b.providerId);
  tx(() => {
    for (const p of b.prices) {
      if (!p.price) {
        run('DELETE FROM model_prices WHERE provider_id = ? AND model = ?', b.providerId, p.model);
        continue;
      }
      const was = get<{ per_call: number | null; picture: number | null; per_second: string | null }>('SELECT per_call, picture, per_second FROM model_prices WHERE provider_id = ? AND model = ?', b.providerId, p.model);
      const perCall = p.price.perCall !== undefined ? p.price.perCall : (was?.per_call ?? null);
      const picture = p.price.picture !== undefined ? p.price.picture : (was?.picture ?? null);
      const perSecond = p.price.perSecond !== undefined ? (p.price.perSecond && Object.keys(p.price.perSecond).length ? JSON.stringify(p.price.perSecond) : null) : (was?.per_second ?? null);
      run(
        'INSERT INTO model_prices (provider_id, model, input, cached, output, per_call, picture, per_second) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (provider_id, model) DO UPDATE SET input = excluded.input, cached = excluded.cached, output = excluded.output, per_call = excluded.per_call, picture = excluded.picture, per_second = excluded.per_second',
        b.providerId, p.model, p.price.input, p.price.cached, p.price.output, perCall, picture, perSecond,
      );
    }
  });
  res.json(listPrices());
});

// The icons picked for models of every provider and sub provider (a provider's model list carries its own too).
const listIcons = () => all('SELECT provider_id AS providerId, model, icon FROM model_icons');
modelSettings.get('/model-icons', (_req, res) => void res.json(listIcons()));
modelSettings.put('/model-icons', (req, res) => {
  const b = z.object({ providerId: z.string().min(1), model: z.string().min(1), icon: z.string().trim().min(1).max(64).nullable() }).parse(req.body);
  assertOwner(b.providerId);
  if (b.icon) run('INSERT INTO model_icons (provider_id, model, icon) VALUES (?, ?, ?) ON CONFLICT (provider_id, model) DO UPDATE SET icon = excluded.icon', b.providerId, b.model, b.icon);
  else run('DELETE FROM model_icons WHERE provider_id = ? AND model = ?', b.providerId, b.model);
  res.json(listIcons());
});
