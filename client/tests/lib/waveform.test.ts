import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waveBars } from '../../src/lib/waveform.ts';

const tone = (len: number, level: number) => new Float32Array(len).fill(level);

test('waveBars: clips laid end to end by their length, each bar its loudness, scaled to the loudest', () => {
  // 1 s quiet then 3 s loud, over 4 bars: one bar each second
  const bars = waveBars([{ samples: tone(100, 0.25), ms: 1000 }, { samples: tone(300, 1), ms: 3000 }], 4);
  assert.deepEqual(bars, [0.25, 1, 1, 1]);
  // half silence, half full: the bar's RMS, not its peak
  const half = new Float32Array(100).fill(1, 50);
  assert.deepEqual(waveBars([{ samples: half, ms: 1000 }, { samples: tone(100, 1), ms: 1000 }], 2).map((v) => +v.toFixed(3)), [0.707, 1]);
  // a clip's sample rate does not matter, only its length in ms
  assert.deepEqual(waveBars([{ samples: tone(10, 1), ms: 1000 }, { samples: tone(10_000, 1), ms: 1000 }], 2), [1, 1]);
  assert.deepEqual(waveBars([], 3), [0, 0, 0]);
  assert.deepEqual(waveBars([{ samples: tone(50, 0), ms: 500 }], 2), [0, 0]); // silence stays flat
});
