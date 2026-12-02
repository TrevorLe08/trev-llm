import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baseModel, modelLabel, modelRoute, prettyModel } from '../../src/lib/model-name.ts';

test('prettyModel turns dashes into spaces and starts each word upper case, keeping the rest', () => {
  assert.equal(prettyModel('gemini-3.6-flash'), 'Gemini 3.6 Flash');
  assert.equal(prettyModel('claude-haiku-5-5'), 'Claude Haiku 5.5');
  assert.equal(prettyModel('claude-opus-5-5'), 'Claude Opus 5.5');
  assert.equal(prettyModel('deepseek v 4 1'), 'Deepseek V4.1');
  assert.equal(prettyModel('deepseek-v4-1'), 'Deepseek V4.1');
  assert.equal(prettyModel('mistral 3 14b'), 'Mistral 3 14b');
  assert.equal(prettyModel('mistral-3-14b'), 'Mistral 3 14b');
  assert.equal(prettyModel('qwen-2-5-72b'), 'Qwen 2.5 72b');
  assert.equal(prettyModel('claude-opus-4-20250514'), 'Claude Opus 4 20250514');
  assert.equal(prettyModel('DeepSeek-V4.1-Flash-1017'), 'DeepSeek V4.1 Flash 1017'); // capitals inside a word stay
  assert.equal(prettyModel('qwen3_30b--a3b'), 'Qwen3 30b A3b'); // underscores, doubled dashes
  assert.equal(prettyModel('Claude Opus 5.5'), 'Claude Opus 5.5'); // already written out
  assert.equal(prettyModel('-gpt-oss-'), 'GPT Oss');
  assert.equal(prettyModel('gpt-6-luna'), 'GPT-6 Luna');
  assert.equal(prettyModel('gpt-6.1-terra'), 'GPT-6.1 Terra');
  assert.equal(prettyModel('gpt-6-1-terra'), 'GPT-6.1 Terra');
  assert.equal(prettyModel('gpt-4o-mini'), 'GPT-4o Mini');
  assert.equal(prettyModel('gpt-oss-120b'), 'GPT Oss 120b');
  assert.equal(prettyModel('chatgpt-4o-latest'), 'ChatGPT-4o Latest');
});

test('a free tier, however it is written, becomes "(Free)" after the name', () => {
  for (const id of ['gpt-6-luna:free', 'gpt-6-luna-free', 'gpt-6-luna_free', 'gpt-6-lunafree', 'gpt-6-luna (free)', 'gpt-6-luna:FREE']) assert.equal(prettyModel(id), 'GPT-6 Luna (Free)', id);
  assert.equal(modelLabel('oc/deepseek-v4.1-flash-free'), 'Deepseek V4.1 Flash (Free)');
  assert.equal(prettyModel('free'), 'Free'); // nothing before it: a name, not a tier
});

test('a router id is split into its route and the model, and labelled without the route', () => {
  assert.equal(baseModel('river/deepseek-ai/DeepSeek-V4.1-Flash'), 'DeepSeek-V4.1-Flash');
  assert.equal(modelRoute('river/deepseek-ai/DeepSeek-V4.1-Flash'), 'river/deepseek-ai');
  assert.equal(baseModel('gemma-4-e4b'), 'gemma-4-e4b');
  assert.equal(modelRoute('gemma-4-e4b'), '');
  assert.equal(modelLabel('openrouter/anthropic/claude-haiku-5.5'), 'Claude Haiku 5.5');
  assert.equal(modelLabel('x/raw-id', 'Pretty Name'), 'Pretty Name'); // the provider's own name first
});
