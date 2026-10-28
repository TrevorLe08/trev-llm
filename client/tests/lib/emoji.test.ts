import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emojiUrl } from '../../src/lib/emoji.ts';

test('an emoji maps to its picture by code points, joined by dashes', () => {
  assert.deepEqual(['🚀', '❤️', '🧑‍💻', '1️⃣', '🇻🇳'].map(emojiUrl), ['/emoji/1f680.png', '/emoji/2764-fe0f.png', '/emoji/1f9d1-200d-1f4bb.png', '/emoji/0031-fe0f-20e3.png', '/emoji/1f1fb-1f1f3.png']);
});
