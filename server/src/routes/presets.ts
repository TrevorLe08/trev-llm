import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { all, run } from '../core/db.ts';
import { Params } from '../chat/schema.ts';

export const presets = Router();

interface PresetRow {
  id: string;
  name: string;
  system_prompt: string;
  params_json: string;
}

const PresetBody = z.object({
  name: z.string().trim().min(1).max(100),
  system_prompt: z.string().max(200_000),
  params: Params,
});

const list = () =>
  all<PresetRow>('SELECT * FROM presets ORDER BY name').map(({ params_json, ...p }) => ({ ...p, params: JSON.parse(params_json) }));

presets.get('/', (_req, res) => {
  res.json(list());
});

presets.post('/', (req, res) => {
  const b = PresetBody.parse(req.body);
  run('INSERT INTO presets VALUES (?, ?, ?, ?)', randomUUID(), b.name, b.system_prompt, JSON.stringify(b.params));
  res.json(list());
});

presets.put('/:id', (req, res) => {
  const b = PresetBody.parse(req.body);
  run('UPDATE presets SET name = ?, system_prompt = ?, params_json = ? WHERE id = ?', b.name, b.system_prompt, JSON.stringify(b.params), req.params.id);
  res.json(list());
});

presets.delete('/:id', (req, res) => {
  run('DELETE FROM presets WHERE id = ?', req.params.id);
  res.json(list());
});
