import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hostOf, isOwnImage } from '../../src/lib/images.ts';

test('only uploads and inline images load on their own', () => {
  assert.equal(isOwnImage('/api/uploads/0b2c-9f'), true);
  assert.equal(isOwnImage('data:image/png;base64,AAAA'), true);
  assert.equal(isOwnImage('https://evil.example/x.png?q=secret'), false);
  assert.equal(isOwnImage('/api/uploads/../conversations'), false);
  assert.equal(isOwnImage('//evil.example/x.png'), false);
  assert.equal(hostOf('https://evil.example/x.png?q=secret'), 'evil.example');
});
