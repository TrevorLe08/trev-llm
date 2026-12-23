import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSigmas, quantOf, withMainFile, withoutQuant } from '../../src/lib/sd-models.ts';
import type { SdModel } from '../../src/types.ts';

const EMPTY: SdModel = { name: '', kind: 'image', files: { vae: 'D:\\v.gguf' }, lora: '', loraStrength: 1, steps: 20, cfg: 1, sampler: '', scheduler: '', sigmas: [], fps: 16 };

test('picking the main file names the model and fills in how a known one is sampled', () => {
  const wan = withMainFile(EMPTY, 'diffusion-model', 'D:\\m\\FastWan2.2-TI2V-5B-Q4_K_M.gguf');
  assert.deepEqual([wan.name, wan.kind, wan.steps, wan.cfg, wan.sampler, wan.sigmas, wan.fps], ['FastWan2.2-TI2V-5B', 'video', 3, 1, 'lcm', [1, 0.757, 0.522, 0], 16]);
  assert.deepEqual(wan.files, { vae: 'D:\\v.gguf', 'diffusion-model': 'D:\\m\\FastWan2.2-TI2V-5B-Q4_K_M.gguf' });
  // another file after it: its own way, nothing left of the one before; the name typed stays
  const flux = withMainFile({ ...wan, name: 'Mine' }, 'diffusion-model', '/m/flux-3-image-klein-Q4_K.gguf');
  assert.deepEqual([flux.name, flux.kind, flux.steps, flux.sampler, flux.sigmas], ['Mine', 'image', 16, 'euler', []]);
  assert.equal(withMainFile(EMPTY, 'diffusion-model', '/m/flux-3-image-klein-base-Q4_K.gguf').cfg, 3.5);
  // an unknown one keeps what is there
  assert.equal(withMainFile({ ...EMPTY, steps: 33 }, 'model', '/m/thing.safetensors').steps, 33);
});

test('the quant is read from the main file and left out of the name', () => {
  const quant = (f: string) => quantOf({ ...EMPTY, files: { 'diffusion-model': f } });
  assert.deepEqual(['/m/a-Q4_K_M.gguf', 'D:\\m\\b_fp8.safetensors', '/m/c-BF16.gguf', '/m/qwen-image-2.1-turbo.gguf', ''].map(quant), ['Q4_K_M', 'FP8', 'BF16', '', '']);
  assert.deepEqual(['flux-3-image-klein-Q4_K_M', 'wan-2.2-5B', 'Mine'].map(withoutQuant), ['flux-3-image-klein', 'wan-2.2-5B', 'Mine']);
});

test('sigmas are read from commas or spaces; anything else is refused', () => {
  assert.deepEqual(parseSigmas('1, 0.757  0.522,0'), [1, 0.757, 0.522, 0]);
  assert.deepEqual(parseSigmas(''), []);
  for (const bad of ['1, x', '-1, 0', 'Infinity']) assert.equal(parseSigmas(bad), null);
});
