import { Router } from 'express';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { localOnlyMode } from '../chat/privacy.ts';
import { HttpError } from '../core/http.ts';
import {
  LoadConfig,
  Settings,
  applyPresets,
  ensureRouter,
  findBinary,
  listDevices,
  loadConfigs,
  recentLog,
  routerApi,
  routerInfo,
  saveLoadConfig,
  saveSettings,
  scanModels,
  settings,
  stopRouter,
} from '../models/llama.ts';

export const llama = Router();

// `--list-devices` starts the binary once; the GPU list doesn't change while the app runs.
let devices: { bin: string; list: { id: string; name: string }[] } | null = null;
const cachedDevices = () => {
  const bin = findBinary();
  if (!bin) return [];
  if (devices?.bin !== bin) devices = { bin, list: listDevices() };
  return devices.list;
};

const status = () => ({
  settings: settings(),
  binary: findBinary(),
  devices: cachedDevices(),
  router: routerInfo(),
  files: scanModels().length,
  log: recentLog(),
});

llama.get('/llama', (_req, res) => {
  res.json(status());
});

// Binary, folders, max loaded models, GPU: the router restarts with them on next use.
llama.put('/llama/settings', (req, res) => {
  const s = Settings.parse(req.body);
  if (s.binary && !existsSync(s.binary)) throw new HttpError(400, 'No llama-server file at this path');
  const missing = s.modelDirs.filter((d) => !existsSync(d));
  if (missing.length) throw new HttpError(400, `Folder not found: ${missing.join(', ')}`);
  saveSettings(s);
  stopRouter();
  res.json(status());
});

llama.post('/llama/restart', async (_req, res) => {
  stopRouter();
  await ensureRouter();
  res.json(status());
});

// Load settings per model; '*' = defaults for every model.
llama.get('/llama/config', (_req, res) => {
  res.json(loadConfigs());
});

llama.put('/llama/config', async (req, res) => {
  const { model, config } = z.object({ model: z.string().min(1).max(500), config: LoadConfig }).parse(req.body);
  saveLoadConfig(model, config);
  await applyPresets();
  res.json(loadConfigs());
});

// Download a model from Hugging Face into llama.cpp's cache, e.g. "ggml-org/gemma-3-4b-it-GGUF:Q4_K_M".
llama.post('/llama/download', async (req, res) => {
  if (localOnlyMode()) {
    throw new HttpError(400, 'Local only mode is on: downloading models from Hugging Face is disabled. Turn off Local only mode in Settings → Privacy.');
  }
  const { model } = z.object({ model: z.string().regex(/^[\w.-]+\/[\w.-]+(:[\w.-]+)?$/, 'Format: author/repo[:quant]') }).parse(req.body);
  res.json(await routerApi('/models', { body: { model } }));
});

// Only models in llama.cpp's download cache can be deleted; files in your folders are never touched.
llama.delete('/llama/models', async (req, res) => {
  const { model } = z.object({ model: z.string().min(1) }).parse(req.query);
  res.json(await routerApi(`/models?model=${encodeURIComponent(model)}`, { method: 'DELETE' }));
});

// The router's model events (load progress, downloads), passed through as SSE.
llama.get('/llama/events', async (req, res) => {
  const r = await ensureRouter();
  const ac = new AbortController();
  req.on('close', () => ac.abort());
  const up = await fetch(`${r.url}/models/sse`, { headers: { Authorization: `Bearer ${r.key}` }, signal: ac.signal });
  if (!up.ok || !up.body) throw new HttpError(502, `llama.cpp did not open its event stream (${up.status})`);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  try {
    for await (const chunk of up.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
  } catch {
    // client left or router stopped
  }
  res.end();
});
