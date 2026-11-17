import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandTutor } from '../../src/chat/tutor.ts';

test('/tutor at the start becomes the tutor rules plus the request', () => {
  const out = expandTutor('/tutor chương 3')!;
  assert.match(out, /only from the notebook's selected sources/);
  assert.match(out, /The user's request: chương 3$/);
  assert.match(expandTutor('/tutor')!, /No topic given/);
});

test('/tutor anywhere else, or a longer word, is left alone', () => {
  assert.equal(expandTutor('ask /tutor later'), null);
  assert.equal(expandTutor('/tutorial'), null);
});
