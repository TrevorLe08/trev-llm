import { Router } from 'express';
import { z } from 'zod';
import { all, run } from '../core/db.ts';
import { ALL, listSettings, saveSettings } from '../models/model-settings.ts';
import { getProvider } from '../models/providers.ts';
import { Params } from '../chat/schema.ts';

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

// What models cost (USD per million tokens), for the cost shown under replies; the client works it out from the tokens.
const listPrices = () => all('SELECT provider_id AS providerId, model, input, cached, output FROM model_prices');
modelSettings.get('/model-prices', (_req, res) => void res.json(listPrices()));

// price null: forget it.
modelSettings.put('/model-prices', (req, res) => {
  const usd = z.number().min(0).max(10_000);
  const b = z.object({ providerId: z.string().min(1), model: z.string().min(1), price: z.object({ input: usd, cached: usd.nullable(), output: usd }).nullable() }).parse(req.body);
  getProvider(b.providerId);
  if (!b.price) run('DELETE FROM model_prices WHERE provider_id = ? AND model = ?', b.providerId, b.model);
  else
    run(
      'INSERT INTO model_prices (provider_id, model, input, cached, output) VALUES (?, ?, ?, ?, ?) ON CONFLICT (provider_id, model) DO UPDATE SET input = excluded.input, cached = excluded.cached, output = excluded.output',
      b.providerId, b.model, b.price.input, b.price.cached, b.price.output,
    );
  res.json(listPrices());
});
