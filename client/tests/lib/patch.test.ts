import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderTree, patchView } from '../../src/lib/patch.ts';

test('patchView: a diff as one listing, with each line its number and its mark', () => {
  const patch = ['diff --git a/a.txt b/a.txt', 'index 1..2 100644', '--- a/a.txt', '+++ b/a.txt', '@@ -1,3 +1,4 @@', ' one', '-two\r', '+2', ' three', '+four', '\\ No newline at end of file', '@@ -40,2 +41,1 @@', ' x', '-y', ''].join('\n');
  assert.deepEqual(patchView(patch), {
    text: ['one', 'two', '2', 'three', 'four', '⋯', 'x', 'y'].join('\n'),
    gutter: ['1', '2', '2', '3', '4', '', '41', '41'],
    marks: ' -+ +  -',
  });
  assert.equal(patchView('diff --git a/p.png b/p.png\nBinary files a/p.png and b/p.png differ\n'), null);
  assert.equal(patchView(''), null);
});

test('folderTree: nested folders, changed files marked up to the top, a deleted file back in its place', () => {
  const t = folderTree(['b.txt', 'src/', 'src/lib/', 'src/lib/x.ts', 'src/a.ts', 'node_modules/'], [
    { path: 'src/lib/x.ts', status: 'M' },
    { path: 'docs/old.md', status: 'D' },
  ]);
  assert.deepEqual(t.dirs.map((d) => [d.name, d.changed]), [['docs', true], ['node_modules', false], ['src', true]]);
  assert.deepEqual(t.files, ['b.txt']);
  const src = t.dirs[2];
  assert.deepEqual([src.files, src.dirs[0].path, src.dirs[0].files, src.dirs[0].changed], [['src/a.ts'], 'src/lib', ['src/lib/x.ts'], true]);
  assert.deepEqual(t.dirs[0].files, ['docs/old.md']);
  assert.equal(t.changed, true);
});
