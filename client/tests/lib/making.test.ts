import '../browser-globals.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeOf, shownMakers } from '../../src/components/generation/MakingInChat.tsx';

test('the shape of a picture being made is read from arguments still arriving', () => {
  assert.equal(shapeOf('{"prompt":"a cat","aspect":"16:9"}'), 16 / 9);
  assert.equal(shapeOf('{"aspect": "3:4", "prom'), 0.75);
  assert.equal(shapeOf('{"prompt":"a cat"'), null);
  assert.equal(shapeOf('{"aspect":"1:0"}'), null);
});

test('a failed picture is shown unless a later try made up for it, and stays after the reply', () => {
  const call = (id: string, status: string, file?: object) => ({ id, name: 'image_create', args: '{}', status, file }) as unknown as Parameters<typeof shownMakers>[0][number];
  const ids = (calls: ReturnType<typeof call>[], live: boolean) => shownMakers(calls, live).map((c) => c.id);
  assert.deepEqual(ids([call('1', 'error'), call('2', 'error')], false), ['2']);
  assert.deepEqual(ids([call('1', 'error'), call('2', 'done', { id: 'f' })], true), ['2']);
  assert.deepEqual(ids([call('1', 'error'), call('2', 'done', { id: 'f' })], false), []);
});
