import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compact, groupModels, modelKey } from '../../src/lib/usage.ts';
import { curve } from '../../src/components/ui-intelligent/curve.ts';

test('compact keeps small counts whole and shortens big ones up to trillions', () => {
  assert.equal(compact(9_999), (9_999).toLocaleString());
  assert.equal(compact(321_212), '321K');
  assert.equal(compact(63_185_057), '63.2M');
  assert.equal(compact(1_234_567_890_123), '1.23T');
});

test('models group by the last part of their id, any provider, and add up', () => {
  assert.equal(modelKey('nous/openai/gpt-6-luna'), 'gpt-6-luna');
  assert.notEqual(modelKey('gpt-6-luna:free'), modelKey('gpt-6-luna'));
  const row = (providerId: string, model: string, input: number, last: number) => ({ providerId, model, requests: 1, input, cached: 10, output: 5, last });
  const groups = groupModels(
    [row('9r', 'nous/openai/gpt-6-luna', 100, 5), row('9r', 'coarena/GPT-6-luna', 300, 9), row('g', 'gemini-4-hydrogen', 50, 1)],
    (r) => (r.providerId === 'g' ? undefined : r.input! / 100),
  );
  const luna = groups.find((g) => g.key === 'gpt-6-luna')!;
  assert.deepEqual([luna.rows.length, luna.requests, luna.input, luna.cached, luna.cost, luna.last], [2, 2, 400, 20, 4, 9]);
  assert.equal(luna.rows[0].model, 'coarena/GPT-6-luna'); // most tokens first
  assert.equal(groups.find((g) => g.key === 'gemini-4-hydrogen')!.cost, undefined); // no price: none, not $0
});

test('the curve stays flat where the data is flat and never goes past a peak', () => {
  const d = curve([[0, 0], [10, 0], [20, 100], [30, 0]]);
  const ys = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => Number(m[2]));
  assert.deepEqual(ys.slice(0, 4), [0, 0, 0, 0]); // the first stretch, controls included, is flat
  assert.ok(Math.max(...ys) <= 100 && Math.min(...ys) >= 0);
  assert.equal(curve([[0, 5]]), 'M0,5');
});
