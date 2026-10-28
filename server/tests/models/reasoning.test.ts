import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ThinkSplitter } from '../../src/models/reasoning.ts';

test('ThinkSplitter handles tags split across chunks', () => {
  const s = new ThinkSplitter();
  let content = '';
  let reasoning = '';
  for (const chunk of ['<th', 'ink>plan ', 'it</thi', 'nk>', 'Hello <', 'b>']) {
    const o = s.push(chunk);
    content += o.content;
    reasoning += o.reasoning;
  }
  content += s.flush().content;
  assert.equal(reasoning, 'plan it');
  assert.equal(content, 'Hello <b>');
});

test('ThinkSplitter keeps unfinished thinking as reasoning', () => {
  const s = new ThinkSplitter();
  assert.deepEqual(s.push('<think>still going'), { content: '', reasoning: 'still going' });
  assert.deepEqual(s.flush(), { content: '', reasoning: '' });
});
