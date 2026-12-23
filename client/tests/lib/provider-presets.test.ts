import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchPreset } from '../../src/lib/provider-presets.ts';

test('matchPreset maps built-in cloud, local, and paid providers while keeping custom proxies separate', () => {
  // llamacpp always maps to llama.cpp even if renamed
  assert.equal(matchPreset({ name: 'Ollama', kind: 'llamacpp', base_url: '' }), 'llamacpp');
  assert.equal(matchPreset({ name: 'Draw', kind: 'sdcpp', base_url: '' }), 'sdcpp');

  // Local loopback ports
  assert.equal(matchPreset({ name: 'Local', kind: 'openai', base_url: 'http://localhost:11434/v1' }), 'ollama');
  assert.equal(matchPreset({ name: 'LM', kind: 'openai', base_url: 'http://127.0.0.1:1234/v1' }), 'lmstudio');
  assert.equal(matchPreset({ name: 'Gateway', kind: 'openai', base_url: 'http://localhost:20128/v1' }), '9router');

  // Colab
  assert.equal(matchPreset({ name: 'Google Colab', kind: 'openai', base_url: 'https://abc.trycloudflare.com/v1' }), 'colab');

  // Paid APIs
  assert.equal(matchPreset({ name: 'Gem', kind: 'gemini', base_url: 'https://generativelanguage.googleapis.com' }), 'gemini');
  assert.equal(matchPreset({ name: 'Key 1', kind: 'openai', base_url: 'https://api.openai.com/v1' }), 'openai');
  assert.equal(matchPreset({ name: 'Claude', kind: 'anthropic', base_url: 'https://api.anthropic.com' }), 'anthropic');
  assert.equal(matchPreset({ name: 'OR', kind: 'openai', base_url: 'https://openrouter.ai/api/v1' }), 'openrouter');
  assert.equal(matchPreset({ name: 'DS', kind: 'openai', base_url: 'https://api.deepseek.com/v1' }), 'deepseek');
  assert.equal(matchPreset({ name: 'GQ', kind: 'openai', base_url: 'https://api.groq.com/openai/v1' }), 'groq');
  assert.equal(matchPreset({ name: 'Grok', kind: 'openai', base_url: 'https://api.x.ai/v1' }), 'xai');
  assert.equal(matchPreset({ name: 'MS', kind: 'openai', base_url: 'https://api.mistral.ai/v1' }), 'mistral');
  assert.equal(matchPreset({ name: 'NIM', kind: 'openai', base_url: 'https://integrate.api.nvidia.com/v1' }), 'nvidia');

  // Custom compatible endpoints stay unmatched (standalone cards)
  assert.equal(matchPreset({ name: 'My Claude Proxy', kind: 'anthropic', base_url: 'https://claude.proxy.example.com' }), null);
  assert.equal(matchPreset({ name: 'My OpenAI Proxy', kind: 'openai', base_url: 'https://openai.proxy.example.com/v1' }), null);
  assert.equal(matchPreset({ name: 'My Gemini Proxy', kind: 'gemini', base_url: 'https://gemini.proxy.example.com' }), null);
});
