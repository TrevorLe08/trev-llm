import test from 'node:test';
import assert from 'node:assert/strict';
import { captionAt, captionsOf } from '../../src/lib/captions.ts';

test('subtitles: one sentence at a time, a long one cut at word breaks, decimals kept whole', () => {
  const long = 'An image collects every output whose source lies in a chosen set of inputs, while a preimage goes backward and collects every input whose output lies in a chosen set.';
  const pieces = captionsOf(`Take n = 3.5 here. ${long} Done!`);
  assert.equal(pieces[0], 'Take n = 3.5 here.');
  assert.ok(pieces.slice(1, -1).every((p) => p.length <= 90));
  assert.equal(pieces.slice(1, -1).join(' '), long);
  assert.equal(pieces.at(-1), 'Done!');
  assert.equal(captionAt('Một. Hai.', 0), 'Một.');
  assert.equal(captionAt('Một. Hai.', 0.99), 'Hai.');
  assert.equal(captionAt('', 0.5), '');
});
