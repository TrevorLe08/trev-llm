import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialOpen, layoutTree, svgString, wrapLabel } from '../../src/lib/mindmap.ts';

const tree = {
  label: 'Bộ nhớ',
  children: [
    { label: 'RAM', children: [{ label: 'DDR4' }, { label: 'DDR5' }] },
    { label: 'Cache', children: [{ label: 'L1', children: [{ label: 'Lệnh' }] }] },
    { label: 'Ổ cứng & SSD' },
  ],
};

test('wrapLabel: lines of at most 26 characters, at most 3, the last ends with … when cut', () => {
  assert.deepEqual(wrapLabel('Bộ nhớ đệm'), ['Bộ nhớ đệm']);
  assert.deepEqual(wrapLabel('Một nhãn khá dài cần xuống dòng ở đâu đó'), ['Một nhãn khá dài cần xuống', 'dòng ở đâu đó']);
  const long = wrapLabel('từ '.repeat(60));
  assert.equal(long.length, 3);
  assert.ok(long.every((l) => l.length <= 26) && long[2].endsWith('…'));
  // a word longer than a line goes on over the next lines; CJK characters are twice as wide, so 13 fill a line
  assert.deepEqual(wrapLabel(`a ${'x'.repeat(30)}`), ['a', 'x'.repeat(26), 'xxxx']);
  assert.deepEqual(wrapLabel('情'.repeat(30)), ['情'.repeat(13), '情'.repeat(13), '情情情情']);
  assert.deepEqual(wrapLabel('情'.repeat(60)), ['情'.repeat(13), '情'.repeat(13), `${'情'.repeat(12)}…`]);
});

test('layoutTree: levels left to right, leaves one under the other, a parent halfway up its children; closed nodes hide theirs', () => {
  const all = layoutTree(tree, () => true);
  assert.equal(all.nodes.length, 8);
  const at = (key: string) => all.nodes.find((n) => n.key === key)!;
  assert.ok(at('0').x > at('').x && at('0.0').x > at('0').x);
  const centre = (key: string) => at(key).y + at(key).h / 2;
  assert.equal(centre('0'), (centre('0.0') + centre('0.1')) / 2);
  assert.equal(centre(''), (centre('0') + centre('2')) / 2);
  assert.ok(centre('0.1') > centre('0.0') && centre('1.0.0') > centre('0.1'));
  assert.deepEqual(at('1.0.0').labels, ['Bộ nhớ', 'Cache', 'L1', 'Lệnh']);
  assert.equal(all.links.length, 7);

  // the first two levels open, as the view starts: the third level shows, not the fourth
  const start = layoutTree(tree, (k) => initialOpen(tree).has(k));
  assert.deepEqual(start.nodes.map((n) => n.key), ['', '0', '0.0', '0.1', '1', '1.0', '2']);
  assert.equal(start.nodes.find((n) => n.key === '1.0')!.children, true); // closed, but it has children
  assert.equal(start.nodes.find((n) => n.key === '1.0')!.open, false);
  const top = layoutTree(tree, (k) => k === ''); // only the root open: the first level, in one column
  assert.deepEqual([top.nodes.length, new Set(top.nodes.slice(1).map((n) => n.x)).size], [4, 1]);
  assert.equal(layoutTree(tree, () => false).nodes.length, 1);
});

test('svgString: a standalone svg with every shown label, escaped', () => {
  const svg = svgString(layoutTree(tree, () => true));
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+"/);
  assert.ok(['Bộ nhớ', 'DDR5', 'Lệnh'].every((l) => svg.includes(`>${l}</tspan>`)));
  assert.match(svg, /Ổ cứng &amp; SSD/);
  assert.equal((svg.match(/<path /g) ?? []).length, 7);
});
