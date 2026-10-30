import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ticks } from '../../../src/components/ui-intelligent/ticks.ts';

test('the axis steps reach the tallest value, so no bar goes past the top', () => {
  assert.deepEqual(ticks(0, 501_000), [0, 200_000, 400_000, 600_000]); // stopped at 400k before: the bar went over
  assert.deepEqual(ticks(0, 100), [0, 25, 50, 75, 100]);
  assert.deepEqual(ticks(-30, 50), [-40, -20, 0, 20, 40, 60]);
  for (const hi of [1, 7, 99, 1234, 87_654, 9_999_999]) assert.ok(ticks(0, hi).at(-1)! >= hi, String(hi));
});
