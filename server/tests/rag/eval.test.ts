import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// rag-eval.ts opens the database on import: an isolated one
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { rankOf, tally } = await import('../../src/rag-eval.ts');
const { db } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

test('tally: a question with several parts ranks by its worst part, and an unanswerable one that got passages is a false alarm', () => {
  const t = tally([
    { ranks: [0, 4], passages: 6 }, // both found, the second only 5th: 1/5, not 1/1
    { ranks: [1], passages: 6 }, // 1/2
    { ranks: [0, -1], passages: 6 }, // one part missing: not found
    { ranks: [], passages: 6 }, // no expect: not found
    { none: true, ranks: [], passages: 3 }, // false alarm
    { none: true, ranks: [], passages: 0 },
  ]);
  assert.deepEqual({ ...t, mrr: t.mrr!.toFixed(3) }, { asked: 4, found: 2, mrr: ((1 / 5 + 1 / 2) / 4).toFixed(3), nones: 2, falseAlarms: 1 });
  assert.deepEqual(tally([{ none: true, ranks: [], passages: 0 }]), { asked: 0, found: 0, mrr: null, nones: 1, falseAlarms: 0 });
});

test('rankOf: the first passage meeting source, page and text together, any case and spacing', () => {
  type C = Parameters<typeof rankOf>[1][number];
  const cites = [
    { name: 'Intro.pdf', text: 'Pointers hold addresses', pages: [1, 1] },
    { name: 'Book.pdf', text: 'Pointers  HOLD addresses', pages: [3, 4] },
  ] as unknown as C[];
  const textOf = (c: C) => (c as unknown as { text: string }).text;
  const pagesOf = (c: C) => (c as unknown as { pages: [number, number] }).pages;
  assert.equal(rankOf({ text: 'pointers hold' }, cites, textOf, pagesOf), 0);
  assert.equal(rankOf({ source: 'book', text: 'pointers hold' }, cites, textOf, pagesOf), 1);
  assert.equal(rankOf({ page: 4 }, cites, textOf, pagesOf), 1); // inside a passage that runs over pages 3-4
  assert.equal(rankOf({ source: 'intro', page: 3 }, cites, textOf, pagesOf), -1);
});
