import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { attachment, fileName, layoutDeck } from './slides.ts';

// Measures a line the way the layout does.
const ctx = createCanvas(1, 1).getContext('2d');
const width = (line: string, size: number, bold: boolean) => ((ctx.font = `${bold ? 'bold ' : ''}${size}px Arial`), ctx.measureText(line).width);
const inside = (t: { box: { w: number; h: number }; size: number; bold: boolean; lines: string[][] }, indent = 0) => {
  assert.ok(t.lines.flat().every((l) => width(l, t.size, t.bold) <= t.box.w * 72 - indent), 'a line is wider than its box');
  assert.ok(t.lines.reduce((n, p) => n + p.length, 0) * t.size * 1.2 <= t.box.h * 72, 'the lines are taller than the box');
};

test('layout: short text keeps the big sizes; long text shrinks and wraps to stay inside its box', () => {
  const [cover, small, long] = layoutDeck({
    title: 'Bộ nhớ đệm',
    slides: [
      { title: 'Cache là gì?', bullets: ['Nằm giữa CPU và RAM', 'Giảm thời gian chờ'], notes: '' },
      { title: 'Một tiêu đề rất dài '.repeat(7).trim(), bullets: Array.from({ length: 6 }, (_, i) => `Điểm ${i} ${'có rất nhiều chữ để phải xuống dòng '.repeat(4)}`.slice(0, 160)), notes: 'n' },
    ],
  });
  assert.deepEqual([cover.title.size, cover.bullets], [48, null]);
  assert.deepEqual([small.title.size, small.bullets!.size], [40, 24]);
  assert.ok(long.title.size < 40 && long.title.size >= 24 && long.bullets!.size < 24 && long.bullets!.size >= 14, `${long.title.size} / ${long.bullets!.size}`);
  assert.ok(long.bullets!.lines.some((p) => p.length > 1));
  for (const l of [cover, small, long]) {
    inside(l.title);
    if (l.bullets) inside(l.bullets, 22);
  }
  assert.equal(long.notes, 'n');
});

test('layout: a word wider than the box is broken, and text that cannot fit even at the smallest size is cut with an ellipsis', () => {
  const [, s] = layoutDeck({ title: 'T', slides: [{ title: 'W'.repeat(150), bullets: ['M'.repeat(400), ...Array(5).fill('word '.repeat(80).trim())], notes: '' }] });
  inside(s.title);
  inside(s.bullets!, 22);
  assert.ok(s.title.lines[0].length > 1);
  assert.equal(s.bullets!.size, 14);
  assert.ok(s.bullets!.lines.flat().at(-1)!.endsWith('…'));
});

test('file names: the title kept with its Vietnamese letters; the header also has an ASCII name', () => {
  assert.equal(fileName('Bài: giảng/Bộ  nhớ?', 'pptx'), 'Bài giảng Bộ nhớ.pptx');
  assert.equal(fileName('///', 'pptx'), 'slides.pptx');
  assert.equal(attachment('Đồ án.pptx'), `attachment; filename="Do an.pptx"; filename*=UTF-8''%C4%90%E1%BB%93%20%C3%A1n.pptx`);
});
