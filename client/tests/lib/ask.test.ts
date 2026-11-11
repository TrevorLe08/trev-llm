import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answersText, askQuestions } from '../../src/lib/ask.ts';

test('askQuestions reads a list of questions, or the one question of an older call', () => {
  const qs = askQuestions(JSON.stringify({ questions: [{ question: 'How many sources?', options: ['8-12', ' ', '4-8'] }, { question: 'Topics?', options: ['A', 'B'], multi: true }, { question: '' }] }));
  assert.deepEqual(qs, [
    { question: 'How many sources?', options: ['8-12', '4-8'], multi: false },
    { question: 'Topics?', options: ['A', 'B'], multi: true },
  ]);
  assert.deepEqual(askQuestions('{"question":"Go ahead?"}'), [{ question: 'Go ahead?', options: [], multi: false }]);
  assert.deepEqual(askQuestions('{broken'), []);
});

test('answersText: one answer as it is, several as a numbered list, skipped ones named', () => {
  const qs = askQuestions(JSON.stringify({ questions: [{ question: 'How many?' }, { question: 'Topics?' }] }));
  assert.equal(answersText(qs.slice(0, 1), [{ picked: ['8-12'], other: '' }]), '8-12');
  assert.equal(answersText(qs, [{ picked: ['A', 'B'], other: ' and C ' }, null]), '1. How many?\n→ A, B, and C\n\n2. Topics?\n→ (skipped)');
});
