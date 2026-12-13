import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { Effort } from '../../src/models/providers.ts';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { ALL, listSettings, saveSettings, settingsFor } = await import('../../src/models/model-settings.ts');
const { db } = await import('../../src/core/db.ts');
const { capEffort, effectiveEffort, effortParams, oneLower } = await import('../../src/models/providers.ts');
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

const m = (reasoning?: Effort[]) => ({ id: 'x', loaded: [], reasoning });

test('effortParams fits the chat-box reasoning to each model', () => {
  assert.deepEqual(effortParams(m(['none', 'low', 'high']), 'high', 'openai'), { reasoning_effort: 'high' });
  assert.deepEqual(effortParams(m(['low', 'medium', 'high']), 'none', 'openai'), { reasoning_effort: 'low' }); // can't stop: lowest
  assert.deepEqual(effortParams(m(['none']), 'high', 'openai'), {}); // level it doesn't take: model's own default
  assert.deepEqual(effortParams(m(['none']), 'none', 'llamacpp'), { chat_template_kwargs: { enable_thinking: false } });
  assert.deepEqual(effortParams(m(['none']), 'low', 'llamacpp'), {});
  assert.deepEqual(effortParams(m(), 'none', 'openai'), {}); // no reasoning control
  assert.deepEqual(effortParams(m(['none', 'low']), undefined, 'openai'), {});
  // Gateway / custom models lacking reasoning metadata still receive explicit effort when likely or custom/unknown.
  assert.deepEqual(effortParams(undefined, 'high', 'openai'), { reasoning_effort: 'high' });
  assert.deepEqual(effortParams({ id: 'custom-m', loaded: [], custom: true }, 'high', 'openai'), { reasoning_effort: 'high' });
  assert.deepEqual(effortParams({ id: 'river/gemini-4-hydrogen', loaded: [] }, 'high', 'openai'), { reasoning_effort: 'high' });
  assert.deepEqual(effortParams({ id: 'gpt-4o-mini', loaded: [] }, 'high', 'openai'), {});
  assert.equal(effectiveEffort(undefined, 'high', 'openai'), 'high');
  assert.equal(effectiveEffort({ id: 'gpt-4o-mini', loaded: [] }, 'high', 'openai'), undefined);
});

test('capEffort never sends a level the model does not list', () => {
  const basic: Effort[] = ['low', 'medium', 'high']; // 9router "reasoning: true", Gemini
  const claude: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
  assert.equal(capEffort(basic, 'xhigh'), 'high'); // above what it takes: its highest
  assert.equal(capEffort(basic, 'max'), 'high');
  assert.equal(capEffort(basic, 'ultra'), 'high');
  assert.equal(capEffort(claude, 'ultra'), 'max'); // ultra: the top level there is
  assert.equal(capEffort(['low', 'medium', 'high', 'max'], 'xhigh'), 'high'); // a gap: the next level down
  assert.equal(capEffort(['medium', 'high'], 'low'), 'medium'); // below all: its lowest
  assert.equal(capEffort(['none', 'low'], 'none'), 'none');
  assert.equal(capEffort(['none'], 'high'), undefined); // only on/off: thinking stays on, model default
  assert.equal(capEffort(undefined, 'high'), undefined);
  assert.deepEqual(effortParams(m(basic), 'max', 'openai'), { reasoning_effort: 'high' });
  assert.deepEqual(effortParams(m(claude), 'xhigh', 'anthropic'), { reasoning_effort: 'xhigh' });
});

test('oneLower: an agent step between plans thinks one level below the one it would take', () => {
  const basic: Effort[] = ['low', 'medium', 'high']; // 9router "reasoning: true"
  assert.equal(oneLower(basic, 'ultra'), 'medium'); // ultra comes to high there: one below
  assert.equal(oneLower(basic, 'high'), 'medium');
  assert.equal(oneLower(basic, 'low'), 'low'); // its lowest stays
  assert.equal(oneLower(['none', 'low', 'high'], 'high'), 'low'); // never down to no thinking
  assert.equal(oneLower(undefined, 'high'), 'high'); // no reasoning control: as it was
  assert.equal(oneLower(basic, 'none'), 'none');
});
