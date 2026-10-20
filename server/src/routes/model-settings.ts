import { Router } from 'express';
import { z } from 'zod';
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
