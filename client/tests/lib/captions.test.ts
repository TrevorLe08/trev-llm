import test from 'node:test';
import assert from 'node:assert/strict';
import { captionsOf, captionsVtt } from '../../src/lib/captions.ts';

test('subtitles: one sentence at a time, a long one cut at word breaks, decimals kept whole', () => {
  const long = 'An image collects every output whose source lies in a chosen set of inputs, while a preimage goes backward and collects every input whose output lies in a chosen set.';
  const pieces = captionsOf(`Take n = 3.5 here. ${long} Done!`);
  assert.equal(pieces[0], 'Take n = 3.5 here.');
  assert.ok(pieces.slice(1, -1).every((p) => p.length <= 90));
  assert.equal(pieces.slice(1, -1).join(' '), long);
  assert.equal(pieces.at(-1), 'Done!');
  // two clips back to back: the second's cues start where the first ends; an empty text has none
  assert.equal(
    captionsVtt(['Một. Hai.', '', 'Ba.'], [2000, 500, 1000]),
    'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nMột.\n\n00:00:01.000 --> 00:00:02.000\nHai.\n\n00:00:02.500 --> 00:00:03.500\nBa.\n',
  );
});
