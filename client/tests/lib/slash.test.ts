import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCommand, slashAt, takeSlash } from '../../src/lib/slash.ts';

test('slashAt finds the /word at the caret, at the start or after a space', () => {
  assert.deepEqual(slashAt('/', 1), { start: 0, query: '' });
  assert.deepEqual(slashAt('/pd', 3), { start: 0, query: 'pd' });
  assert.deepEqual(slashAt('read this with /pd', 18), { start: 15, query: 'pd' });
  assert.deepEqual(slashAt('line\n/co', 8), { start: 5, query: 'co' });
  assert.deepEqual(slashAt('use /pd then more', 7), { start: 4, query: 'pd' }); // caret before a space
});

test('slashAt ignores paths, URLs and a caret inside a word', () => {
  assert.equal(slashAt('a/b', 3), null);
  assert.equal(slashAt('https://x.io/a', 14), null);
  assert.equal(slashAt('/pdf', 2), null);
  assert.equal(slashAt('hello', 5), null);
});

test('takeSlash takes only that word out, and the space after it', () => {
  assert.deepEqual(takeSlash('read with /pd please', { start: 10, query: 'pd' }), { text: 'read with please', caret: 10 });
  assert.deepEqual(takeSlash('/', { start: 0, query: '' }), { text: '', caret: 0 });
});

test('findCommand matches commands at the start, after text, or in the middle, ignoring paths/URLs/prefixes', () => {
  const cmds = [{ name: 'plan' }, { name: 'debug' }, { name: 'compact' }];
  assert.deepEqual(findCommand('/plan add dark mode', cmds), { command: { name: 'plan' }, rest: 'add dark mode' });
  assert.deepEqual(findCommand('add dark mode /plan', cmds), { command: { name: 'plan' }, rest: 'add dark mode' });
  assert.deepEqual(findCommand('fix /debug auth bug', cmds), { command: { name: 'debug' }, rest: 'fix auth bug' });
  assert.equal(findCommand('open src/plan.ts', cmds), null);
  assert.equal(findCommand('visit https://x.io/plan', cmds), null);
  assert.equal(findCommand('/planner make one', cmds), null);
});
