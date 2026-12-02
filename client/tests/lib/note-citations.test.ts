import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseNoteCitations } from '../../src/lib/note-citations.ts';

const sources = [
  { id: 'a', name: 'Session07.pdf' },
  { id: 'n', name: 'My note', note: true },
];

test('the reference list resolves, also when the editor escaped its brackets', () => {
  for (const md of ['- [1] Session07.pdf, p. 12', '- \\[1\\] Session07.pdf, p. 12']) {
    const c = parseNoteCitations(md, sources).get(1);
    assert.equal(c?.sourceId, 'a');
    assert.equal(c?.page, 12);
  }
});

test('notes are never cited', () => {
  assert.equal(parseNoteCitations('- [1] My note', sources).size, 0);
});
