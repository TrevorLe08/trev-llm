import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessCategory, guessLocation, isPlainRemote } from '../../src/lib/location.ts';

test('provider location guess matches the server rule', () => {
  assert.equal(guessLocation('llamacpp', ''), 'local');
  assert.equal(guessLocation('openai', 'http://localhost:11434/v1'), 'local');
  assert.equal(guessLocation('openai', 'http://localhost:1234/v1'), 'local');
  assert.equal(guessLocation('openai', 'http://localhost:20128/v1'), 'cloud');
  assert.equal(guessLocation('openai', 'http://10.0.0.2:11434/v1'), 'cloud');
  assert.equal(guessLocation('openai', 'not a url'), 'cloud');
});

test('provider category separates local, cloud gateways/colab, and paid APIs', () => {
  assert.equal(guessCategory('llamacpp', ''), 'local');
  assert.equal(guessCategory('openai', 'http://localhost:11434/v1'), 'local');
  assert.equal(guessCategory('openai', 'http://localhost:1234/v1'), 'local');
  assert.equal(guessCategory('openai', 'http://localhost:20128/v1'), 'cloud');
  assert.equal(guessCategory('openai', 'https://abc.trycloudflare.com/v1'), 'cloud');
  assert.equal(guessCategory('gemini', 'https://generativelanguage.googleapis.com'), 'paid');
  assert.equal(guessCategory('anthropic', 'https://api.anthropic.com'), 'paid');
  assert.equal(guessCategory('openai', 'https://api.openai.com/v1'), 'paid');
  assert.equal(guessCategory('openai', 'https://openrouter.ai/api/v1'), 'paid');
});

test('plain http is flagged only for other machines', () => {
  assert.equal(isPlainRemote('http://192.168.1.9:1234/v1'), true);
  assert.equal(isPlainRemote('https://api.example.com/v1'), false);
  assert.equal(isPlainRemote('http://127.0.0.1:1234/v1'), false);
});
