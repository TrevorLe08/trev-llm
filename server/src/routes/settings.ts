import { Router } from 'express';
import { z } from 'zod';
import { ASPECTS, ImageChoice, imageChoice, imageModels, makeImage, setImageChoice } from '../chat/images.ts';
import { assertMayUse, localOnlyMode, setLocalOnlyMode } from '../chat/privacy.ts';
import { heygenVoicesOf, loadHeygenVoices, setVoiceChoice, speak, VoiceChoice, voiceChoice, voiceModels, voicesFor } from '../chat/speech.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { pickPath } from '../core/pick.ts';
import { choiceProvider, Custom, CUSTOM, Endpoint, endpoints, EP, publicChoice, publicEndpoints, saveEndpoints, withSavedKey } from '../models/endpoint.ts';
import { run } from '../core/db.ts';
import { randomUUID } from 'node:crypto';
import { stopEmbedRouter, stopRerankRouter } from '../models/llama.ts';
import { getProvider } from '../models/providers.ts';
import { EmbedChoice, deleteVectors, embed, embedAllSources, embedChoice, embedStatus, embeddingModels, job, setEmbedChoice } from '../rag/embed.ts';
import { rerank, rerankChoice, rerankModels, setRerankChoice, status as rerankStatus } from '../rag/rerank.ts';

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

// The tabs whose model may be at an endpoint typed there (models/endpoint.ts): what each lists, and its saved choice
// (whose key a typed endpoint sent without one keeps).
const TABS = {
  embedding: { list: embeddingModels, saved: embedChoice },
  image: { list: imageModels, saved: imageChoice },
  voice: { list: voiceModels, saved: voiceChoice },
};
settings.post('/:tab/models', async (req, res) => {
  const tab = TABS[req.params.tab as keyof typeof TABS];
  if (!tab) throw new HttpError(404, 'Not found');
  const b = z.object({ providerId: z.string().min(1), custom: Custom.optional() }).parse(req.body);
  if (b.custom?.api === 'heygen' && req.params.tab !== 'voice') throw new HttpError(400, 'HeyGen only reads aloud: pick it on the Voice tab');
  const c = withSavedKey({ ...b, model: '-' }, tab.saved())!;
  const p = choiceProvider(c);
  try {
    res.json(await tab.list(p, c));
  } catch (err) {
    throw new HttpError(502, friendlyError(err, p.name));
  }
});

settings.put('/embedding', async (req, res) => {
  const b = z.object({ choice: EmbedChoice.nullable(), confirmCloud: z.boolean().optional() }).parse(req.body);
  const before = embedChoice();
  const choice = withSavedKey(b.choice, before);
  if (choice) {
    const p = choiceProvider(choice);
    if (p.location === 'cloud' && !b.confirmCloud) throw new HttpError(400, `Confirm first: the text of every notebook source will be sent to ${p.name}`);
    assertMayUse(p);
  }
  setEmbedChoice(choice);
  stopEmbedRouter(); // a local model starts again as the new one
  if (choice)
    try {
      await embed(choice, ['test'], AbortSignal.timeout(120_000)); // a model that cannot embed is refused now, not at the first question
    } catch (err) {
      setEmbedChoice(before);
      throw new HttpError(400, friendlyError(err, choice.model));
    }
  res.json(embedStatus());
});

// The optional reranker for notebook search (rag/rerank.ts). Passages go to a cloud one only after the user confirmed it.
settings.get('/rerank', (_req, res) => void res.json({ choice: rerankChoice(), error: rerankStatus.error }));

settings.get('/rerank/models', (req, res) => void res.json(rerankModels(getProvider(String(req.query.providerId)))));

settings.put('/rerank', async (req, res) => {
  const b = z.object({ choice: EmbedChoice.nullable(), confirmCloud: z.boolean().optional() }).parse(req.body);
  const before = rerankChoice();
  if (b.choice) {
    const p = getProvider(b.choice.providerId);
    if (p.location === 'cloud' && !b.confirmCloud) throw new HttpError(400, `Confirm first: questions and the passages found for them will be sent to ${p.name}`);
    assertMayUse(p);
  }
  setRerankChoice(b.choice);
  stopRerankRouter(); // a local model starts again as the new one
  rerankStatus.error = '';
  if (b.choice)
    try {
      await rerank(b.choice, 'test', ['a test passage', 'another'], AbortSignal.timeout(120_000)); // a model that cannot rerank is refused now
    } catch (err) {
      setRerankChoice(before);
      throw new HttpError(400, friendlyError(err, b.choice.model));
    }
  res.json({ choice: rerankChoice(), error: '' });
});

// The Explorer dialog, to pick a folder or a file instead of typing its path (core/pick.ts).
settings.post('/pick', async (req, res) => {
  const o = z
    .object({ kind: z.enum(['folder', 'file']), title: z.string().max(200).optional(), start: z.string().max(1000).optional(), filter: z.string().max(500).optional() })
    .parse(req.body);
  res.json({ path: await pickPath(o) });
});

// Sub providers (models/endpoint.ts): endpoints saved once and picked on the Embedding, Image and Voice tabs.
settings.get('/endpoints', (_req, res) => void res.json(publicEndpoints()));

settings.post('/endpoints', (req, res) => {
  const e = { id: randomUUID().slice(0, 8), ...Endpoint.parse(req.body) };
  saveEndpoints([...endpoints(), e]);
  res.json({ id: EP + e.id, list: publicEndpoints() });
});

settings.put('/endpoints/:id', (req, res) => {
  const list = endpoints();
  const i = list.findIndex((e) => EP + e.id === req.params.id);
  if (i < 0) throw new HttpError(404, 'No such sub provider');
  const b = Endpoint.parse(req.body);
  list[i] = { ...list[i], ...b, apiKey: b.apiKey || (b.baseUrl === list[i].baseUrl ? list[i].apiKey : '') }; // a blank key keeps the saved one for the same address
  saveEndpoints(list);
  res.json({ id: req.params.id, list: publicEndpoints() });
});

// One in use on a tab is not removed: that tab would stop working.
settings.delete('/endpoints/:id', (req, res) => {
  const used = Object.entries(TABS).find(([, t]) => t.saved()?.providerId === req.params.id)?.[0];
  if (used) throw new HttpError(409, `The ${used} tab uses it: pick another model there first`);
  saveEndpoints(endpoints().filter((e) => EP + e.id !== req.params.id));
  res.json({ list: publicEndpoints() });
});

// Endpoints typed on a tab before there were sub providers become sub providers; an embedding model's vectors move with it.
for (const [saved, save] of [
  [imageChoice, setImageChoice],
  [voiceChoice, setVoiceChoice],
] as const) {
  const c = saved();
  if (c?.providerId === CUSTOM) save(c);
}
{
  const c = embedChoice();
  if (c?.providerId === CUSTOM) {
    setEmbedChoice(c);
    run('UPDATE rag_vec SET model = ? WHERE model = ?', `${embedChoice()!.providerId}:${c.model}`, `${CUSTOM}:${c.model}`);
  }
}

// The model a notebook's podcasts are read aloud with (chat/speech.ts), and its voices.
settings.get('/voice', (_req, res) => void res.json({ choice: publicChoice(voiceChoice()) }));

settings.get('/voice/voices', async (req, res) => {
  await heygenVoicesOf(voiceChoice()); // HeyGen's are fetched with the saved key
  res.json(voicesFor(String(req.query.model ?? '')));
});

settings.put('/voice', async (req, res) => {
  const choice = withSavedKey(z.object({ choice: VoiceChoice.nullable() }).parse(req.body).choice, voiceChoice());
  if (choice) assertMayUse(choiceProvider(choice));
  setVoiceChoice(choice);
  if (choice?.custom?.api === 'heygen') await loadHeygenVoices(choiceProvider(choice)).catch(() => undefined); // a new key may see other voices
  res.json({ choice: publicChoice(voiceChoice()) });
});

// One sentence read aloud to hear a voice, not kept.
settings.post('/voice/test', async (req, res) => {
  const b = z.object({ choice: VoiceChoice, voice: z.string().trim().max(100).default(''), text: z.string().trim().min(1).max(500) }).parse(req.body);
  try {
    const s = await speak(withSavedKey(b.choice, voiceChoice())!, b.voice, b.text, AbortSignal.timeout(60_000));
    res.json({ url: `data:${s.mime};base64,${Buffer.from(s.bytes).toString('base64')}`, ms: s.ms });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, b.choice.model));
  }
});

// The model image_create draws with (chat/images.ts). Checked only when tried: each picture may cost money.
settings.get('/image', (_req, res) => void res.json({ choice: publicChoice(imageChoice()) }));

settings.put('/image', (req, res) => {
  const choice = withSavedKey(z.object({ choice: ImageChoice.nullable() }).parse(req.body).choice, imageChoice());
  if (choice) assertMayUse(choiceProvider(choice));
  setImageChoice(choice);
  res.json({ choice: publicChoice(imageChoice()) });
});

// One picture to see what the model makes, not kept.
settings.post('/image/test', async (req, res) => {
  const b = z.object({ choice: ImageChoice, prompt: z.string().trim().min(1).max(4000), aspect: z.enum(ASPECTS).default('1:1') }).parse(req.body);
  try {
    const p = await makeImage(withSavedKey(b.choice, imageChoice())!, { prompt: b.prompt, aspect: b.aspect }, AbortSignal.timeout(180_000));
    res.json({ url: `data:${p.mime};base64,${Buffer.from(p.bytes).toString('base64')}`, bytes: p.bytes.length });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, b.choice.model));
  }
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
