import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cycleTag, fitsTags } from '../../src/lib/tag-filter.ts';

test('a tag goes include, exclude, clear, and leaves the others', () => {
  const one = cycleTag({ free: 'in' }, 'vision');
  assert.deepEqual(one, { free: 'in', vision: 'in' });
  const two = cycleTag(one, 'vision');
  assert.deepEqual(two, { free: 'in', vision: 'out' });
  assert.deepEqual(cycleTag(two, 'vision'), { free: 'in' });
});

test('all included tags must hold and no excluded one', () => {
  const has = (...own: string[]) => (tag: string) => own.includes(tag);
  assert.equal(fitsTags({}, has()), true);
  assert.equal(fitsTags({ vision: 'in', free: 'in', hidden: 'out' }, has('vision', 'free')), true);
  assert.equal(fitsTags({ vision: 'in', free: 'in' }, has('vision')), false);
  assert.equal(fitsTags({ vision: 'in', hidden: 'out' }, has('vision', 'hidden')), false);
});
