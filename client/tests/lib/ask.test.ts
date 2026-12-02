import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answersText, askedIn, askQuestions, splitAnswers } from '../../src/lib/ask.ts';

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

test('the message answering an ask: its questions, and the answers read back from answersText', () => {
  const call = { name: 'ask_user', args: JSON.stringify({ questions: [{ question: 'How many?' }, { question: 'Topics?' }] }) };
  const asking = { role: 'assistant', stats: { finishReason: 'ask' }, steps: [{ calls: [{ id: '1', name: 'todo_write', args: '{}' }, { id: '2', ...call }] }] };
  const qs = askedIn(asking);
  assert.deepEqual(qs.map((q) => q.question), ['How many?', 'Topics?']);
  assert.deepEqual(askedIn({ ...asking, stats: { finishReason: 'stop' } }), []);
  assert.deepEqual(askedIn(undefined), []);
  // multi-line answers stay whole; the round trip gives back what was picked
  assert.deepEqual(splitAnswers(qs, answersText(qs, [{ picked: ['8'], other: 'line one\nline two' }, null])), ['8, line one\nline two', '(skipped)']);
  assert.deepEqual(splitAnswers(qs.slice(0, 1), 'anything'), ['anything']);
  assert.equal(splitAnswers(qs, 'typed in the chat box'), null);
});
