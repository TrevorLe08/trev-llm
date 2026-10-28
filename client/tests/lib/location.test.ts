import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessLocation, isPlainRemote } from '../../src/lib/location.ts';

test('provider location guess matches the server rule', () => {
  assert.equal(guessLocation('llamacpp', ''), 'local');
  assert.equal(guessLocation('openai', 'http://localhost:11434/v1'), 'local');
  assert.equal(guessLocation('openai', 'http://localhost:20128/v1'), 'cloud');
  assert.equal(guessLocation('openai', 'http://10.0.0.2:11434/v1'), 'cloud');
  assert.equal(guessLocation('openai', 'not a url'), 'cloud');
});

test('plain http is flagged only for other machines', () => {
  assert.equal(isPlainRemote('http://192.168.1.9:1234/v1'), true);
  assert.equal(isPlainRemote('https://api.example.com/v1'), false);
  assert.equal(isPlainRemote('http://127.0.0.1:1234/v1'), false);
});
