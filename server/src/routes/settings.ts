import { Router } from 'express';
import { z } from 'zod';
import { assertMayUse, localOnlyMode, setLocalOnlyMode } from '../chat/privacy.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { stopEmbedRouter } from '../models/llama.ts';
import { getProvider } from '../models/providers.ts';
import { EmbedChoice, deleteVectors, embed, embedAllSources, embedChoice, embedStatus, embeddingModels, job, setEmbedChoice } from '../rag/embed.ts';

export const settings = Router();

settings.get('/privacy', (_req, res) => {
  res.json({ localOnly: localOnlyMode() });
});

settings.put('/privacy', (req, res) => {
  const { localOnly } = z.object({ localOnly: z.boolean() }).parse(req.body);
  setLocalOnlyMode(localOnly);
  res.json({ localOnly: localOnlyMode() });
});

// The embedding model for notebook search (rag/embed.ts). Books are sent to a cloud one only after the user confirmed it.
settings.get('/embedding', (_req, res) => {
  res.json(embedStatus());
});

settings.get('/embedding/models', async (req, res) => {
  const p = getProvider(String(req.query.providerId));
  try {
    res.json(await embeddingModels(p));
  } catch (err) {
    throw new HttpError(502, friendlyError(err, p.name));
  }
});

settings.put('/embedding', async (req, res) => {
  const b = z.object({ choice: EmbedChoice.nullable(), confirmCloud: z.boolean().optional() }).parse(req.body);
  const before = embedChoice();
  if (b.choice) {
    const p = getProvider(b.choice.providerId);
    if (p.location === 'cloud' && !b.confirmCloud) throw new HttpError(400, `Confirm first: the text of every notebook source will be sent to ${p.name}`);
    assertMayUse(p);
  }
  setEmbedChoice(b.choice);
  stopEmbedRouter(); // a local model starts again as the new one
  if (b.choice)
    try {
      await embed(b.choice, ['test'], AbortSignal.timeout(120_000)); // a model that cannot embed is refused now, not at the first question
    } catch (err) {
      setEmbedChoice(before);
      throw new HttpError(400, friendlyError(err, b.choice.model));
    }
  res.json(embedStatus());
});

// Embeds every notebook source now rather than as questions reach them.
settings.post('/embedding/build', (_req, res) => {
  if (!embedChoice()) throw new HttpError(400, 'Pick an embedding model first');
  void embedAllSources();
  res.json(embedStatus());
});

// ?all=1: every vector; otherwise those of the models not in use. Not while vectors are being made, which would add
// some back at once.
settings.delete('/embedding/vectors', (req, res) => {
  if (job.running) throw new HttpError(409, 'Vectors are being made: wait until it finishes, or turn embedding off first');
  const deleted = deleteVectors(req.query.all === '1');
  res.json({ deleted, ...embedStatus() });
});
