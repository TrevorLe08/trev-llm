import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { ALL, listSettings, saveSettings, settingsFor } = await import('./model-settings.ts');
const { db } = await import('../core/db.ts');
const { effortParams, lmsEfforts } = await import('./providers.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('a model uses its own settings over the defaults for every model', () => {
  assert.deepEqual(settingsFor('p', 'm'), { systemPrompt: '', params: {} });
  saveSettings(ALL, ALL, 'Bạn là Banana AI', { temperature: 0.7, top_p: 0.9 });
  assert.deepEqual(settingsFor('p', 'm'), { systemPrompt: 'Bạn là Banana AI', params: { temperature: 0.7, top_p: 0.9 } });
  saveSettings('p', 'm', '', { temperature: 0.2 }); // no own prompt: the default prompt still applies
  assert.deepEqual(settingsFor('p', 'm'), { systemPrompt: 'Bạn là Banana AI', params: { temperature: 0.2, top_p: 0.9 } });
  saveSettings('p', 'm', 'Chỉ trả lời bằng code', { temperature: 0.2 });
  assert.equal(settingsFor('p', 'm').systemPrompt, 'Chỉ trả lời bằng code');
  assert.equal(settingsFor('p', 'other').systemPrompt, 'Bạn là Banana AI');
  saveSettings('p', 'm', '  ', {}); // emptied: the row goes away
  assert.deepEqual(listSettings().map((s) => s.model), [ALL]);
});

test('lmsEfforts maps LM Studio reasoning options to reasoning_effort values', () => {
  assert.deepEqual(lmsEfforts(['off', 'on']), ['none']);
  assert.deepEqual(lmsEfforts(['off', 'low', 'medium', 'high']), ['none', 'low', 'medium', 'high']);
  assert.equal(lmsEfforts(['on']), undefined);
  assert.equal(lmsEfforts(undefined), undefined);
});

test('effortParams fits the chat-box reasoning to each model', () => {
  const m = (reasoning?: ('none' | 'low' | 'medium' | 'high')[]) => ({ id: 'x', loaded: [], reasoning });
  assert.deepEqual(effortParams(m(['none', 'low', 'high']), 'high', 'openai'), { reasoning_effort: 'high' });
  assert.deepEqual(effortParams(m(['low', 'medium', 'high']), 'none', 'openai'), { reasoning_effort: 'low' }); // can't stop: lowest
  assert.deepEqual(effortParams(m(['none']), 'high', 'lmstudio'), {}); // level it doesn't take: model's own default
  assert.deepEqual(effortParams(m(['none']), 'none', 'llamacpp'), { chat_template_kwargs: { enable_thinking: false } });
  assert.deepEqual(effortParams(m(['none']), 'low', 'llamacpp'), {});
  assert.deepEqual(effortParams(m(), 'none', 'openai'), {}); // no reasoning control
  assert.deepEqual(effortParams(m(['none', 'low']), undefined, 'openai'), {});
});
