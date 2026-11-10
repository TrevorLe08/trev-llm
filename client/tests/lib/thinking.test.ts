import assert from 'node:assert/strict';
import { test } from 'node:test';
import { thinkingSteps } from '../../src/lib/thinking.ts';

test('thinkingSteps: a step per bold title line, text before the first one untitled', () => {
  const text = 'Let me see.\n\n**Defining Structs**\n\nI am focusing on `struct` syntax.\n\n**Comparing Structs:**\nFields one by one.\nThen **bold** inline stays text.\n';
  assert.deepEqual(thinkingSteps(text), [{ body: 'Let me see.' }, { title: 'Defining Structs', body: 'I am focusing on `struct` syntax.' }, { title: 'Comparing Structs', body: 'Fields one by one.\nThen **bold** inline stays text.' }]);
});

test('thinkingSteps: no titles is one step; a title still being written has no body yet', () => {
  assert.deepEqual(thinkingSteps('just thinking\nmore'), [{ body: 'just thinking\nmore' }]);
  assert.deepEqual(thinkingSteps('**Checking**'), [{ title: 'Checking', body: '' }]);
  assert.deepEqual(thinkingSteps(''), []);
});
