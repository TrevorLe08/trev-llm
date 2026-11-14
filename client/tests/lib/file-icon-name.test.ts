import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileIconName } from '../../src/lib/file-icon-name.ts';

test('a file name gets the icon of its extension, any case; unknown or none gets the plain file', () => {
  assert.deepEqual(['a.docx', 'B.XLSX', 'c.pptx', 'd.pdf', 'e.py', 'f.js', 'g.ts', 'h.tsx', 'src/i.md'].map(fileIconName), ['word', 'table', 'powerpoint', 'pdf', 'python', 'javascript', 'typescript', 'react_ts', 'markdown']);
  assert.deepEqual(['Makefile', 'archive.zip', 'trailing.', '.env', 'dir.v2/readme', 'x.qqq', 'noext'].map(fileIconName), ['makefile', 'zip', 'file', 'tune', 'readme', 'file', 'file']);
});
