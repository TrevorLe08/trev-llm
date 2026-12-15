import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiParams } from '../../src/chat/schema.ts';
import { geminiLimits, isChatModel, isChatModelFor, modelId, providerCapabilities, sendAssistantThoughts, supportsStreamOptions, vendorHeaders, vendorOf } from '../../src/models/vendors.ts';

const at = (base_url: string, kind: 'openai' | 'llamacpp' = 'openai') => ({ kind, base_url });

test('OpenAI, Gemini and Claude are known by their address; gateways and local servers are not', () => {
  assert.equal(vendorOf(at('https://api.openai.com/v1')), 'openai');
  assert.equal(vendorOf(at('https://generativelanguage.googleapis.com/v1beta/openai')), 'gemini');
  assert.equal(vendorOf(at('https://api.anthropic.com/v1')), 'anthropic');
  assert.equal(vendorOf(at('http://localhost:20128/v1')), null); // 9router
  assert.equal(vendorOf(at('https://api.openai.com/v1', 'llamacpp')), null);
  assert.equal(vendorOf(at('not a url')), null);
});

test('each gets the request fields in the form it takes', () => {
  const p = { temperature: 0.7, top_p: 0.9, max_tokens: 500, top_k: 40 };
  assert.deepEqual(apiParams(p, at('https://api.anthropic.com/v1')), { max_tokens: 500 });
  assert.deepEqual(apiParams(p, at('https://api.openai.com/v1')), { temperature: 0.7, top_p: 0.9, max_completion_tokens: 500 });
  assert.deepEqual(apiParams(p, at('https://generativelanguage.googleapis.com/v1beta/openai')), { temperature: 0.7, top_p: 0.9, max_tokens: 500 });
  assert.deepEqual(apiParams(p, at('http://localhost:20128/v1')), { temperature: 0.7, top_p: 0.9, max_tokens: 500 }); // 9router: as before
  assert.deepEqual(apiParams({ temperature: 0.7 }, at('https://api.openai.com/v1')), { temperature: 0.7 });
});

test('Claude lists models with x-api-key; chat-less models and Google prefixes are dropped', () => {
  assert.deepEqual(vendorHeaders('anthropic', 'sk-ant-x'), { 'x-api-key': 'sk-ant-x', 'anthropic-version': '2023-06-01' });
  assert.equal(vendorHeaders('openai', 'sk-x'), undefined);
  assert.equal(vendorHeaders('anthropic', ''), undefined);

  const ids = ['gpt-5.5', 'text-embedding-3-large', 'tts-1', 'whisper-1', 'dall-e-3', 'gpt-image-1', 'gpt-4o-realtime-preview', 'omni-moderation-latest', 'models/gemini-3.8-flash', 'models/imagen-4', 'models/veo-3', 'models/gemini-embedding-001', 'models/gemini-nano-banana-3', 'models/gemini-omni-1.1-flash', 'models/genie-4'];
  assert.deepEqual(ids.filter((id) => isChatModel('openai', id)).map(modelId), ['gpt-5.5', 'gemini-3.8-flash']);
  assert.ok(isChatModel(null, 'text-embedding-3-large')); // other providers keep their whole list
});

test("Gemini's context sizes come from Google's own list, across pages, and a failure just means no limits", async () => {
  const real = globalThis.fetch;
  const urls: string[] = [];
  const pages = [
    { models: [{ name: 'models/gemini-3.8-flash', inputTokenLimit: 1048576, supportedGenerationMethods: ['generateContent'] }], nextPageToken: 'p2' },
    { models: [{ name: 'models/gemini-embedding-001', inputTokenLimit: 2048, supportedGenerationMethods: ['embedContent'] }] },
  ];
  globalThis.fetch = (async (url: string, init: { headers: Record<string, string> }) => {
    urls.push(`${url} ${init.headers['x-goog-api-key']}`);
    return Response.json(pages[urls.length - 1]);
  }) as typeof fetch;
  try {
    const limits = await geminiLimits('key1');
    assert.deepEqual([...limits], [['gemini-3.8-flash', { context: 1048576, chat: true }], ['gemini-embedding-001', { context: 2048, chat: false }]]);
    assert.match(urls[1], /pageToken=p2 key1$/);
    globalThis.fetch = (async () => new Response('no', { status: 403 })) as typeof fetch;
    assert.equal((await geminiLimits('bad')).size, 0);
    globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    assert.equal((await geminiLimits('x')).size, 0);
  } finally {
    globalThis.fetch = real;
  }
});

test('sendAssistantThoughts and supportsStreamOptions match strict host rules', () => {
  assert.equal(sendAssistantThoughts(at('https://api.openai.com/v1')), false);
  assert.equal(sendAssistantThoughts({ kind: 'gemini', base_url: 'https://generativelanguage.googleapis.com' }), false);
  assert.equal(sendAssistantThoughts({ kind: 'anthropic', base_url: 'https://api.anthropic.com' }), false);
  assert.equal(sendAssistantThoughts(at('https://api.groq.com/openai/v1')), false);
  assert.equal(sendAssistantThoughts(at('https://api.mistral.ai/v1')), false);
  assert.equal(sendAssistantThoughts(at('https://api.x.ai/v1')), false);
  assert.equal(sendAssistantThoughts(at('https://integrate.api.nvidia.com/v1')), false);

  assert.equal(sendAssistantThoughts(at('https://api.deepseek.com/v1')), true);
  assert.equal(sendAssistantThoughts(at('https://openrouter.ai/api/v1')), true);
  assert.equal(sendAssistantThoughts(at('http://localhost:20128/v1')), true);
  assert.equal(sendAssistantThoughts(at('http://localhost:11434/v1')), true);
  assert.equal(sendAssistantThoughts(at('', 'llamacpp')), true);

  assert.equal(supportsStreamOptions(at('https://api.mistral.ai/v1')), false);
  assert.equal(supportsStreamOptions(at('https://api.openai.com/v1')), true);
  assert.equal(supportsStreamOptions(at('https://api.groq.com/openai/v1')), true);
  assert.equal(supportsStreamOptions(at('https://api.x.ai/v1')), true);
  assert.equal(supportsStreamOptions(at('https://api.deepseek.com/v1')), true);
  assert.equal(supportsStreamOptions(at('http://localhost:20128/v1')), true);
});

test('isChatModelFor filters non-chat, inactive, and non-text models per provider', () => {
  const mistral = at('https://api.mistral.ai/v1');
  assert.equal(isChatModelFor(mistral, 'mistral-embed', { capabilities: { completion_chat: false } }), false);
  assert.equal(isChatModelFor(mistral, 'mistral-ocr-latest', { capabilities: { completion_chat: false } }), false);
  assert.equal(isChatModelFor(mistral, 'mistral-large-latest', { capabilities: { completion_chat: true } }), true);

  const groq = at('https://api.groq.com/openai/v1');
  assert.equal(isChatModelFor(groq, 'llama-3.3-70b-versatile', { active: false }), false);
  assert.equal(isChatModelFor(groq, 'whisper-large-v3', { active: true }), false);
  assert.equal(isChatModelFor(groq, 'canopylabs/orpheus-v1-english', { active: true }), false);
  assert.equal(isChatModelFor(groq, 'meta-llama/llama-prompt-guard-2-22m', { active: true }), false);
  assert.equal(isChatModelFor(groq, 'llama-3.3-70b-versatile', { active: true }), true);

  const xai = at('https://api.x.ai/v1');
  assert.equal(isChatModelFor(xai, 'grok-2-image-1212'), false);
  assert.equal(isChatModelFor(xai, 'grok-imagine-video'), false);
  assert.equal(isChatModelFor(xai, 'grok-4'), true);

  const nvidia = at('https://integrate.api.nvidia.com/v1');
  assert.equal(isChatModelFor(nvidia, 'nvidia/nv-embed-v1'), false);
  assert.equal(isChatModelFor(nvidia, 'nvidia/llama-3.2-nv-rerankqa-1b-v2'), false);
  assert.equal(isChatModelFor(nvidia, 'nvidia/nemotron-4-340b-reward'), false);
  assert.equal(isChatModelFor(nvidia, 'nvidia/nemoguard-jailbreak-detect'), false);
  assert.equal(isChatModelFor(nvidia, 'black-forest-labs/flux.1-dev'), false);
  assert.equal(isChatModelFor(nvidia, 'meta/llama-3.3-70b-instruct'), true);

  const openrouter = at('https://openrouter.ai/api/v1');
  assert.equal(isChatModelFor(openrouter, 'black-forest-labs/flux.2-pro', { architecture: { output_modalities: ['image'] } }), false);
  assert.equal(isChatModelFor(openrouter, 'openai/gpt-5', { architecture: { output_modalities: ['text'] } }), true);
});

test('providerCapabilities centralizes locality, timeout, thoughts, stream_options, forced tool choice, and agent notes', () => {
  const localLlama = providerCapabilities({ kind: 'llamacpp', base_url: '', location: 'local' }, 'qwen3-8b');
  assert.equal(localLlama.isLocal, true);
  assert.equal(localLlama.isCloud, false);
  assert.equal(localLlama.firstTokenTimeout, false);
  assert.equal(localLlama.supportsAgentNotes, false);
  assert.equal(localLlama.sendAssistantThoughts, true);
  assert.equal(localLlama.supportsForcedToolChoice, true);

  const localOllama = providerCapabilities({ kind: 'openai', base_url: 'http://localhost:11434/v1', location: 'local' }, 'deepseek-r1');
  assert.equal(localOllama.isLocal, true);
  assert.equal(localOllama.isCloud, false);
  assert.equal(localOllama.firstTokenTimeout, false);
  assert.equal(localOllama.supportsAgentNotes, false);
  assert.equal(localOllama.supportsForcedToolChoice, false);

  const mistral = providerCapabilities({ kind: 'openai', base_url: 'https://api.mistral.ai/v1', location: 'cloud' }, 'mistral-large-latest');
  assert.equal(mistral.isCloud, true);
  assert.equal(mistral.firstTokenTimeout, true);
  assert.equal(mistral.supportsStreamOptions, false);
  assert.equal(mistral.sendAssistantThoughts, false);
  assert.equal(mistral.supportsForcedToolChoice, true);
  assert.equal(mistral.supportsAgentNotes, true);

  const anthropic = providerCapabilities({ kind: 'anthropic', base_url: 'https://api.anthropic.com', location: 'cloud' }, 'claude-4.5-sonnet');
  assert.equal(anthropic.vendor, 'anthropic');
  assert.equal(anthropic.sendAssistantThoughts, false);
  assert.equal(anthropic.supportsStreamOptions, true);
});
