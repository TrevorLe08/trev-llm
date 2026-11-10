import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseQueries } from '../../src/rag/queries.ts';

test('a reply of queries: one per line, list marks and quotes off, the question itself and repeats dropped, at most 3', () => {
  const text = '1. con trỏ trong C++\n- "cấp phát động new delete"\n\n• Con trỏ trong C++\nnó là gì?\nQuery 4: mảng hai chiều\nthêm nữa';
  assert.deepEqual(parseQueries(text, 'Nó là gì?'), ['con trỏ trong C++', 'cấp phát động new delete', 'mảng hai chiều']);
  assert.deepEqual(parseQueries('', 'x'), []);
});

test('a reply that answers the message instead gives no queries; a query with a formula is kept', () => {
  assert.deepEqual(parseQueries('Tính theo từng vòng lặp:\n`i = 0`: cộng `a[0] = 1` vào `s`.\n`i = 2`: cộng `a[2] = 3` vào `s`.', 'x'), []);
  assert.deepEqual(parseQueries('Ok, đây là bộ flashcard ôn Chương 1.\n--\n### Thẻ 1', 'x'), []);
  assert.deepEqual(parseQueries('Bài 2.15 a) f(x) = x − 5 nếu x ≤ 1; 2x + 1 nếu x > 1', 'x'), ['Bài 2.15 a) f(x) = x − 5 nếu x ≤ 1; 2x + 1 nếu x > 1']);
});
