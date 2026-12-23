import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iconFor, pickedIcon, providerIconFor } from '../../src/lib/model-icons.ts';

test('a picked icon is a logo, a picture (data: or https:) or else an emoji', () => {
  assert.deepEqual(pickedIcon('lobe:notion'), { logo: 'notion' });
  assert.deepEqual(pickedIcon('data:image/png;base64,AAAA'), { image: 'data:image/png;base64,AAAA' });
  assert.deepEqual(pickedIcon('https://example.com/a.png'), { image: 'https://example.com/a.png' });
  assert.deepEqual(pickedIcon('📚'), { emoji: '📚' });
  assert.deepEqual(pickedIcon('data:image/svg+xml;base64,AAAA'), { emoji: 'data:image/svg+xml;base64,AAAA' }); // not a picture we make
});

const logo = (model: string) => {
  const i = iconFor(model);
  return i && 'logo' in i ? i.logo : null;
};

test('the logo is guessed from the model name, wherever the company sits in it', () => {
  assert.equal(logo('gemini/gemini-3.6-flash'), 'gemini');
  assert.equal(logo('gemini-flash-lite-latest'), 'gemini');
  assert.equal(logo('gemini-nano-banana-2.1'), 'nanobanana');
  assert.equal(logo('cf/@cf/black-forest-labs/flux-2-klein-4b'), 'flux');
  assert.equal(logo('google_gemma-4-E4B-it-IQ4_XS'), 'gemma');
  assert.equal(logo('groq/openai/gpt-oss-120b'), 'openai');
  assert.equal(logo('o3-mini'), 'openai');
  assert.equal(logo('openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free'), 'nvidia');
  assert.equal(logo('oc/minimax-m3.1-flash-free'), 'minimax');
  assert.equal(logo('oc/longcat-2.5-preview-free'), 'longcat');
  assert.equal(logo('claude-haiku-5-5'), 'claude');
  assert.equal(logo('meta-llama/Llama-4-Scout'), 'meta');
  assert.equal(logo('mistralai/devstral-small'), 'mistral');
  assert.equal(logo('x-ai/grok-5'), 'grok');
  assert.equal(logo('qwen3-coder-30b'), 'qwen');
  assert.equal(logo('zai/glm-5'), 'zhipu');
  assert.equal(logo('oc/big-pickle'), null);
  assert.equal(logo('oc/beam-free'), null);
  assert.equal(logo('groq/llama-3.3-70b'), 'meta'); // groq is the host, not the maker
});

test("the user's pick wins over the guess; an unknown logo key falls back to the guess", () => {
  assert.deepEqual(iconFor('oc/big-pickle', '🥒'), { emoji: '🥒' });
  assert.deepEqual(iconFor('gemini-3-flash', 'lobe:google'), { logo: 'google' });
  assert.deepEqual(iconFor('gemini-3-flash', 'lobe:gone'), { logo: 'gemini' });
  assert.equal(iconFor('mystery', null), null);
});

test('a provider gets its host or company logo from its name and address; its own pick wins', () => {
  const logo = (name: string, base_url: string, kind = 'openai', picked?: string) => {
    const i = providerIconFor({ name, base_url, kind }, picked);
    return i && ('logo' in i ? i.logo : 'emoji' in i ? i.emoji : i.image);
  };
  assert.equal(logo('Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'), 'gemini');
  assert.equal(logo('My key', 'https://generativelanguage.googleapis.com/v1beta/openai'), 'gemini');
  assert.equal(logo('Anthropic Claude', 'https://api.anthropic.com/v1'), 'claude');
  assert.equal(logo('OpenAI', 'https://api.openai.com/v1'), 'openai');
  assert.equal(logo('OpenRouter', 'https://openrouter.ai/api/v1'), 'openrouter'); // a host, not the maker of its models
  assert.equal(logo('Ollama', ''), 'ollama');
  assert.equal(logo('Google Colab', 'https://abc.trycloudflare.com/v1'), 'colab');
  assert.equal(logo('llama.cpp', '', 'llamacpp'), null); // not Meta's Llama
  assert.equal(logo('Ollama', '', 'llamacpp'), null); // renamed llamacpp stays distinct from Ollama
  assert.equal(logo('Ollama', '', 'llamacpp', 'cpu'), 'cpu'); // explicit pick still wins
  assert.equal(logo('API Gateway (9router)', 'http://localhost:20128/v1'), null);
  assert.equal(logo('API Gateway (9router)', 'http://localhost:20128/v1', 'openai', '🚪'), '🚪');
  assert.equal(logo('Google Gemini', 'https://x', 'openai', 'lobe:google'), 'google');
  assert.equal(logo('Work Key', 'https://api.x.ai/v1'), 'xai');
  assert.equal(logo('Work Key', 'https://integrate.api.nvidia.com/v1'), 'nvidia');
  assert.equal(logo('Work Key', 'https://api.mistral.ai/v1'), 'mistral');
  assert.equal(logo('Work Key', 'https://api.deepseek.com/v1'), 'deepseek');
});
