import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db } = await import('../../src/core/db.ts');
const { cutOff } = await import('../../src/chat/stream.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const usage = { prompt_tokens: 10, completion_tokens: 5 };

test('a round that did not stop normally is reported, a normal one is not', () => {
  assert.equal(cutOff({ calls: [], finish: 'length', usage }), 'length'); // output limit or full context
  assert.equal(cutOff({ calls: [], finish: 'content_filter' }), 'content_filter');
  assert.equal(cutOff({ calls: [], finish: null }), 'dropped'); // closed with no finish reason and no usage
  assert.equal(cutOff({ calls: [], finish: 'stop', usage }), undefined);
  assert.equal(cutOff({ calls: [], finish: null, usage }), undefined); // usage came, so the stream completed
  assert.equal(cutOff({ calls: [{ id: 'c', name: 'delegate', args: '{}' }], finish: null }), undefined); // a tool round
});
