import test from 'node:test';
import assert from 'node:assert/strict';
import { captionCues, captionsOf } from '../../src/lib/captions.ts';

test('subtitles: one sentence at a time, a long one cut at word breaks, decimals kept whole', () => {
  const long = 'An image collects every output whose source lies in a chosen set of inputs, while a preimage goes backward and collects every input whose output lies in a chosen set.';
  const pieces = captionsOf(`Take n = 3.5 here. ${long} Done!`);
  assert.equal(pieces[0], 'Take n = 3.5 here.');
  assert.ok(pieces.slice(1, -1).every((p) => p.length <= 90));
  assert.equal(pieces.slice(1, -1).join(' '), long);
  assert.equal(pieces.at(-1), 'Done!');
  // two clips back to back: the second's cues start where the first ends; an empty text has none
  assert.deepEqual(captionCues(['Một. Hai.', '', 'Ba.'], [2000, 500, 1000]), [
    { start: 0, end: 1000, text: 'Một.' },
    { start: 1000, end: 2000, text: 'Hai.' },
    { start: 2500, end: 3500, text: 'Ba.' },
  ]);
});

test("subtitles follow the voice: a clip's speech from its first sound to its last, changes moved to its pauses", () => {
  // by length alone "Một. Hai." would change at 1000; the voice starts at 400, pauses at 1500 and stops at 1800
  const cues = captionCues(['Một. Hai.', 'Ba.'], [2000, 1000], [{ start: 400, end: 1800, pauses: [1500] }, null]);
  assert.deepEqual(cues, [
    { start: 0, end: 1500, text: 'Một.' },
    { start: 1500, end: 2000, text: 'Hai.' },
    { start: 2000, end: 3000, text: 'Ba.' },
  ]);
  // a pause far from where the change should be is not taken
  assert.equal(captionCues(['Một. Hai.'], [2000], [{ start: 0, end: 2000, pauses: [1900] }])[0].end, 1000);
});

test('balanced sentence splitting avoids orphan tails and ignores mid-sentence pause snapping', () => {
  const s = 'Con trỏ pCur đứng ở đầu danh sách liên kết, sau đó di chuyển dần từng bước tới pTail để kết thúc.';
  const pieces = captionsOf(s);
  assert.equal(pieces.length, 2);
  // Splits cleanly right after the comma rather than stranding 1-2 words at the end
  assert.equal(pieces[0], 'Con trỏ pCur đứng ở đầu danh sách liên kết,');
  assert.equal(pieces[1], 'sau đó di chuyển dần từng bước tới pTail để kết thúc.');

  // Mid-sentence wrap (no comma) must NOT snap early to a pause near the end; trailing silence trims cue end
  const noComma = 'Nếu bạn gán pCur trỏ tới pNew trước khi lưu địa chỉ nút kế tiếp thì con trỏ giữ nút sau sẽ bị mất vĩnh viễn.';
  const cues = captionCues([noComma], [2500], [{ start: 100, end: 1200, pauses: [720] }]);
  assert.equal(cues.length, 2);
  assert.notEqual(cues[0].end, 720);
  assert.equal(cues[1].end, 1450); // clipEnd = min(2500, 1200 + 250)
});
