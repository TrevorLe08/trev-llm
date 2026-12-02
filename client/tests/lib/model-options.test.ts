import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildModelOptions, filterModelOptions, optionLabel } from '../../src/lib/model-options.ts';
import type { ModelInfo } from '../../src/types.ts';

const info = (id: string, extra: Partial<ModelInfo> = {}): ModelInfo => ({
  id,
  loaded: [],
  ...extra,
});

test('buildModelOptions enriches IDs with metadata, orders starred first, and labels edge-tts', () => {
  const meta: ModelInfo[] = [
    info('gemini-3.6-flash', { name: 'Gemini 3.6 Flash', vision: true }),
    info('river/deepseek-ai/DeepSeek-V4.1-Flash', { starred: true, loaded: [{ id: '1' }], params: '70B', quant: 'Q4_K_M', icon: 'lobe:deepseek' }),
  ];
  const opts = buildModelOptions(['gemini-3.6-flash', 'river/deepseek-ai/DeepSeek-V4.1-Flash', 'edge-tts', 'unknown-model'], meta);

  assert.deepEqual(
    opts.map((o) => o.id),
    ['river/deepseek-ai/DeepSeek-V4.1-Flash', 'gemini-3.6-flash', 'edge-tts', 'unknown-model'],
  );
  assert.equal(opts[0].starred, true);
  assert.equal(opts[0].loaded, true);
  assert.equal(opts[0].params, '70B');
  assert.equal(opts[0].quant, 'Q4_K_M');
  assert.equal(opts[0].icon, 'lobe:deepseek');
  assert.equal(opts[1].vision, true);
  assert.equal(optionLabel(opts[2]), 'edge-tts (free)');
  assert.equal(optionLabel(opts[3]), 'Unknown Model');
});

test('buildModelOptions filters hidden models only when requested, while keeping the selected model', () => {
  const meta: ModelInfo[] = [
    info('visible-model'),
    info('hidden-model', { hidden: true }),
    info('kept-hidden', { hidden: true }),
  ];
  const filtered = buildModelOptions(['visible-model', 'hidden-model', 'kept-hidden'], meta, {
    filterHidden: true,
    keep: 'kept-hidden',
  });
  assert.deepEqual(
    filtered.map((o) => o.id),
    ['visible-model', 'kept-hidden'],
  );

  const unfiltered = buildModelOptions(['visible-model', 'hidden-model', 'kept-hidden'], meta);
  assert.deepEqual(
    unfiltered.map((o) => o.id),
    ['visible-model', 'hidden-model', 'kept-hidden'],
  );
});

test('filterModelOptions matches by route/id, provider name, formatted label, and custom label', () => {
  const opts = buildModelOptions(
    ['openrouter/anthropic/claude-haiku-5.5', 'cf/@cf/qwen/qwen2.5-coder-32b-instruct', 'edge-tts'],
    [info('openrouter/anthropic/claude-haiku-5.5', { name: 'Anthropic Claude Haiku' })],
  );

  assert.deepEqual(filterModelOptions(opts, 'openrouter').map((o) => o.id), ['openrouter/anthropic/claude-haiku-5.5']);
  assert.deepEqual(filterModelOptions(opts, 'anthropic claude').map((o) => o.id), ['openrouter/anthropic/claude-haiku-5.5']);
  assert.deepEqual(filterModelOptions(opts, 'qwen2.5 coder').map((o) => o.id), ['cf/@cf/qwen/qwen2.5-coder-32b-instruct']);
  assert.deepEqual(filterModelOptions(opts, '(free)').map((o) => o.id), ['edge-tts']);
  assert.equal(filterModelOptions(opts, '   ').length, 3);
});
