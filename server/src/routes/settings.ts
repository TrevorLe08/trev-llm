import { Router } from 'express';
import { z } from 'zod';
import { localOnlyMode, setLocalOnlyMode } from '../chat/privacy.ts';

export const settings = Router();

settings.get('/privacy', (_req, res) => {
  res.json({ localOnly: localOnlyMode() });
});

settings.put('/privacy', (req, res) => {
  const { localOnly } = z.object({ localOnly: z.boolean() }).parse(req.body);
  setLocalOnlyMode(localOnly);
  res.json({ localOnly: localOnlyMode() });
});
