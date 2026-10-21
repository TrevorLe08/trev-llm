import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helperTasks, insertSlash, insertWord, slashAt } from './slash.ts';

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

test('insertSlash replaces only that word', () => {
  assert.deepEqual(insertSlash('read with /pd please', { start: 10, query: 'pd' }, 'pdf'), { text: 'read with /pdf please', caret: 15 });
  assert.deepEqual(insertSlash('/', { start: 0, query: '' }, 'compact'), { text: '/compact ', caret: 9 });
});

test('insertWord puts a picked name where the typed part was', () => {
  assert.deepEqual(insertWord('/helper re', 8, 2, 'reader'), { text: '/helper reader ', caret: 15 });
  assert.deepEqual(insertWord('/helper  now', 8, 0, 'reader'), { text: '/helper reader now', caret: 15 });
});

test('helperTasks reads who a /helper runs: names, name*n, commas, all', () => {
  const names = ['reader', 'writer'];
  assert.deepEqual(helperTasks('reader', names), ['reader']);
  assert.deepEqual(helperTasks('reader*2,writer', names), ['reader', 'reader', 'writer']);
  assert.deepEqual(helperTasks('all*2', names), ['reader', 'writer', 'reader', 'writer']);
  for (const bad of ['nobody', 'reader*0', 'reader*21', 'reader,', 'all*10,reader*2', '*2', '']) assert.equal(helperTasks(bad, names), undefined, bad);
});
