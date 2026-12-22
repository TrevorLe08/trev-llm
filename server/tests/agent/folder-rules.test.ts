import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { folderRules } from '../../src/agent/tools.ts';

test('the Instructions tab gets the file the agent follows in each folder, and says when it is cut', () => {
  const top = mkdtempSync(path.join(tmpdir(), 'trev-rules-'));
  try {
    const [a, b, c] = ['a', 'b', 'c'].map((n) => path.join(top, n));
    [a, b, c].forEach((d) => mkdirSync(d));
    writeFileSync(path.join(a, 'CLAUDE.md'), 'Build with make.');
    writeFileSync(path.join(b, 'CLAUDE.md'), 'not this one');
    writeFileSync(path.join(b, 'AGENTS.md'), 'x'.repeat(8001));
    assert.deepEqual(folderRules([a]), [{ folder: 'a', file: 'CLAUDE.md', path: 'CLAUDE.md', text: 'Build with make.', cutAt: null }]);
    const [, second, third] = folderRules([a, b, c]);
    assert.deepEqual([second.path, second.text.length, second.cutAt], ['b/AGENTS.md', 8001, 8000]);
    assert.deepEqual([third.file, third.path, third.text], [null, null, '']);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
