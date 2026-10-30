import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseQueries } from '../../src/rag/queries.ts';

test('a reply of queries: one per line, list marks and quotes off, the question itself and repeats dropped, at most 3', () => {
  const text = '1. con trỏ trong C++\n- "cấp phát động new delete"\n\n• Con trỏ trong C++\nnó là gì?\nQuery 4: mảng hai chiều\nthêm nữa';
  assert.deepEqual(parseQueries(text, 'Nó là gì?'), ['con trỏ trong C++', 'cấp phát động new delete', 'mảng hai chiều']);
  assert.deepEqual(parseQueries('', 'x'), []);
});
