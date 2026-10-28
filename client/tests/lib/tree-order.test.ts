import assert from 'node:assert/strict';
import { test } from 'node:test';
import { treeOrder } from '../../src/lib/tree-order.ts';

test('treeOrder: folders first at every level, then SKILL.md, then files by name', () => {
  const files = ['README.md', 'SKILL.md', 'references/', 'references/b.md', 'evals/', 'evals/x/', 'evals/x/2.json', 'evals/a.json', 'CHANGELOG.md', 'examples/', 'LICENSE.txt', 'references/A.md', 'evals/x/10.json'];
  assert.deepEqual(files.sort(treeOrder), [
    'evals/', 'evals/x/', 'evals/x/2.json', 'evals/x/10.json', 'evals/a.json',
    'examples/',
    'references/', 'references/A.md', 'references/b.md',
    'SKILL.md', 'CHANGELOG.md', 'LICENSE.txt', 'README.md',
  ]);
});
