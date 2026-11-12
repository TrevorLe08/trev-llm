import test from 'node:test';
import assert from 'node:assert/strict';
import { dataUrlBytes, imagePdf } from '../../src/lib/image-pdf.ts';

test('image PDF: one page per picture at 16:9, the pictures as they are, every xref offset on its object', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const pdf = imagePdf([{ jpeg, width: 1920, height: 1080 }, { jpeg, width: 1920, height: 1080 }]);
  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.endsWith('%%EOF\n'));
  assert.match(text, /\/Count 2/);
  assert.equal(text.match(/\/MediaBox \[0 0 960 540\]/g)?.length, 2);
  assert.equal(text.match(/\/Filter \/DCTDecode \/Length 7 >>/g)?.length, 2);
  // the cross-reference table points at each "n 0 obj"
  const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
  const rows = text.slice(xref).split('\n').slice(3, 11);
  rows.forEach((row, k) => assert.ok(text.startsWith(`${k + 1} 0 obj`, Number(row.slice(0, 10))), `object ${k + 1}`));
  assert.deepEqual([...dataUrlBytes('data:image/jpeg;base64,/9gB')], [0xff, 0xd8, 0x01]);
});
