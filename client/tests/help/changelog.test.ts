import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { APP_VERSION, CHANGELOG } from '@/components/help/changelog.ts';

test('changelog entries are valid, bilingual, complete, and cover 1.11.0 down to 1.2.3', () => {
  assert.ok(CHANGELOG.length > 0);
  assert.equal(CHANGELOG[0].version, APP_VERSION);
  assert.deepEqual(
    CHANGELOG.map((r) => r.version),
    ['1.11.0', '1.10.0', '1.9.3', '1.9.2', '1.9.1', '1.9.0', '1.8.0', '1.7.0', '1.6.2', '1.6.1', '1.6.0', '1.5.1', '1.5.0', '1.4.0', '1.3.0', '1.2.3'],
  );

  const byVer = new Map(CHANGELOG.map((r) => [r.version, r]));
  assert.ok((byVer.get('1.5.0')?.items.length ?? 0) >= 12);
  assert.ok((byVer.get('1.7.0')?.items.length ?? 0) >= 6);
  assert.ok((byVer.get('1.3.0')?.items.length ?? 0) >= 15);

  const rawHtmlRe = /<(?:picture|img|source)\b/i;
  const seen = new Set<string>();
  for (const rel of CHANGELOG) {
    assert.match(rel.version, /^\d+\.\d+\.\d+(?:-dev)?$/);
    assert.equal(seen.has(rel.version), false, `duplicate version ${rel.version}`);
    seen.add(rel.version);
    assert.match(rel.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(rel.summary.vi.trim().length > 0);
    assert.ok(rel.summary.en.trim().length > 0);
    assert.ok(rel.items.length > 0);
    for (const item of rel.items) {
      assert.ok(['new', 'improved', 'fixed'].includes(item.tag));
      assert.ok(item.text.vi.trim().length > 0 || (item.title?.vi.trim().length ?? 0) > 0);
      assert.ok(item.text.en.trim().length > 0 || (item.title?.en.trim().length ?? 0) > 0);
      assert.equal(rawHtmlRe.test(item.text.vi), false);
      assert.equal(rawHtmlRe.test(item.text.en), false);
      if (item.shot) for (const theme of ['light', 'dark']) assert.ok(existsSync(new URL(`../../public/help-img/${item.shot}-${theme}.png`, import.meta.url)), item.shot);
      if (item.details) {
        assert.equal(item.details.vi.length, item.details.en.length);
        for (const d of [...item.details.vi, ...item.details.en]) {
          assert.ok(d.trim().length > 0);
          assert.equal(rawHtmlRe.test(d), false);
        }
      }
    }
  }
});
