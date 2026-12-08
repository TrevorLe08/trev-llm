import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandTutor } from '../../src/chat/tutor.ts';

test('/tutor at the start becomes the tutor rules plus the request', () => {
  const out = expandTutor('/tutor chương 3')!;
  assert.match(out, /only from the notebook's selected sources/);
  assert.match(out, /The user's request: chương 3$/);
  assert.match(expandTutor('/tutor')!, /No topic given/);
});

test('/guide at the start becomes the step-by-step rules plus the request', () => {
  const out = expandTutor('/guide bài 2.3')!;
  assert.match(out, /^The user started \/guide/);
  assert.match(out, /exactly ONE question about the next step/);
  assert.doesNotMatch(out, /Skill map/);
  assert.match(out, /The user's request: bài 2.3$/);
  assert.match(expandTutor('/guide')!, /No question given/);
});

test('/tutor or /guide anywhere else, or a longer word, is left alone', () => {
  assert.equal(expandTutor('ask /tutor later'), null);
  assert.equal(expandTutor('/tutorial'), null);
  assert.equal(expandTutor('/guidebook'), null);
});
