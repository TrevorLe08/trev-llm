import '../browser-globals.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { placings } = await import('../../src/lib/native-browser.ts');

test('a new, empty tab hides the page of the tab before it', () => {
  assert.deepEqual(placings('agent-1', 'agent-2', false), [['agent-1', false], ['agent-2', false]]);
  assert.deepEqual(placings('agent-1', '', false), [['agent-1', false]]); // the browser closed
});

test('a tab with a page is only placed: the desktop hides the others when one shows', () => {
  assert.deepEqual(placings('agent-1', 'agent-2', true), [['agent-2', true]]);
  assert.deepEqual(placings('agent-1', 'agent-1', false), [['agent-1', false]]); // a menu over it
  assert.deepEqual(placings('', 'agent-1', true), [['agent-1', true]]);
});
