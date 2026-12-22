import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { aboutPicture } = await import('../../src/rag/images.ts');
const { db } = await import('../../src/core/db.ts');
after(() => db.close());

test('a picture is told by its captions, else by how the text around it starts', () => {
  assert.equal(aboutPicture('Nội dung dài.\nHình 2.1: Chèn nút\nchữ\nFigure 3 Delete a node'), 'Hình 2.1: Chèn nút / Figure 3 Delete a node');
  assert.equal(aboutPicture('Hình 2: Chèn nút'.normalize('NFD')), 'Hình 2: Chèn nút');
  assert.equal(aboutPicture('Danh sách\n  liên kết'), 'Danh sách liên kết');
  assert.equal(aboutPicture(''), '');
});
