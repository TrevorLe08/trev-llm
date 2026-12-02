import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { cleanTitle } = await import('../../src/chat/titles.ts');
const { db } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

test('cleanTitle keeps the title alone', () => {
  assert.equal(cleanTitle('Định luật 2 Newton'), 'Định luật 2 Newton');
  assert.equal(cleanTitle('\n  "Newton\'s second law."\n'), "Newton's second law");
  assert.equal(cleanTitle('**Title:** Newton’s law\nmore text'), 'Newton’s law');
  assert.equal(cleanTitle('Tiêu đề: “Ôn tập chương 3”'), 'Ôn tập chương 3');
  assert.equal(cleanTitle('# Lịch sử Việt Nam'), 'Lịch sử Việt Nam');
  assert.equal(cleanTitle('  \n '), '');
  assert.equal(cleanTitle('x'.repeat(200)).length, 80);
});
