import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { LoadConfig, embedPreset, presetText, scanModels } = await import('../../src/models/llama.ts');
const { db } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const file = (p: string) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, 'gguf');
};

test('GGUF scan: LM Studio layout, projectors, shards, same names', () => {
  const root = path.join(dataDir, 'models');
  file(path.join(root, 'lmstudio-community/Nemotron-GGUF/Nemotron-Q6_K.gguf'));
  file(path.join(root, 'bartowski/gemma-vl/gemma-Q4_K_M.gguf'));
  file(path.join(root, 'bartowski/gemma-vl/mmproj-gemma-F16.gguf'));
  file(path.join(root, 'big/Kimi-00001-of-00002.gguf'));
  file(path.join(root, 'big/Kimi-00002-of-00002.gguf'));
  file(path.join(root, 'a/same.gguf'));
  file(path.join(root, 'b/same.gguf'));
  const models = scanModels([root]);
  const ids = models.map((m) => m.id).sort();
  assert.deepEqual(ids, ['Kimi', 'Nemotron-Q6_K', 'a/same', 'b/same', 'gemma-Q4_K_M']);
  assert.match(models.find((m) => m.id === 'gemma-Q4_K_M')!.mmproj!, /mmproj-gemma-F16\.gguf$/);
  assert.equal(models.find((m) => m.id === 'Nemotron-Q6_K')!.mmproj, undefined);
});

test('preset file: defaults, per-model settings, no section injection', () => {
  const models = [{ id: 'm1', path: 'C:\\models\\m1.gguf', sizeBytes: 1 }];
  const text = presetText(models, { '*': { 'flash-attn': 'on' }, m1: { 'ctx-size': 4096, 'no-kv-offload': true, extra: 'temp = 0.5' } }, { binary: '', modelDirs: [], modelsMax: 1, device: 'Vulkan0' });
  assert.equal(
    text,
    ['version = 1', '', '[*]', 'device = Vulkan0', 'ctx-size = 8192', 'flash-attn = on', '', '[m1]', 'model = C:/models/m1.gguf', 'ctx-size = 4096', 'no-kv-offload = true', 'temp = 0.5', ''].join('\n'),
  );
  assert.equal(LoadConfig.safeParse({ extra: 'x = 1\n[evil]\nmodel = /etc/passwd' }).success, false);
  assert.equal(LoadConfig.safeParse({ 'cache-type-k': 'q8_0', 'n-gpu-layers': 'all' }).success, true);
  assert.equal(LoadConfig.safeParse({ 'flash-attn': 'yes' }).success, false);
});

test('embedding preset: only the picked model, with embeddings on, big batches and its own load settings', () => {
  const models = [{ id: 'bge-m3-Q8_0', path: 'C:\\m\\bge.gguf', sizeBytes: 1 }, { id: 'chat', path: 'C:\\m\\chat.gguf', sizeBytes: 1 }];
  const text = embedPreset('bge-m3-Q8_0', models, { '*': { 'ctx-size': 131072 }, 'bge-m3-Q8_0': { 'n-gpu-layers': 0 } }, { binary: '', modelDirs: [], modelsMax: 1, device: '' });
  assert.equal(
    text,
    ['version = 1', '', '[*]', 'embeddings = true', 'ctx-size = 8192', 'batch-size = 2048', 'ubatch-size = 2048', '', '[bge-m3-Q8_0]', 'model = C:/m/bge.gguf', 'n-gpu-layers = 0', ''].join('\n'),
  );
  assert.doesNotMatch(embedPreset(null, models), /\[chat\]/);
  // a reranker's lane: the same, with reranking on instead
  assert.match(embedPreset('bge-m3-Q8_0', models, {}, { binary: '', modelDirs: [], modelsMax: 1, device: '' }, true), /^\[\*\]\nreranking = true\n/m);
});
