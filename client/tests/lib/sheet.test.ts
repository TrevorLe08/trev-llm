import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeSheets, parseSheets, withCells } from '../../src/lib/sheet.ts';

const MD = `# Budget

## Costs
| Item | Qty | Price | Total |
|---|---|---|---|
| Bus | 2 | 1500000 | =B2*C2 |
| Tickets | 40 | 50000 | =B3*C3 |
| Sum |  |  | =SUM(D2:D3) |

Notes stay as written.

## Summary
| What | Value |
| --- | --- |
| Per student | =ROUND(Costs!D4/40, 0) |
| Big? | =IF(B2>100000, "yes", "no") |
| Bad | =1/0 |
| Loop | =B5 |
| Unknown | =FOO(1) |
| Text | \\=not a formula |
| Count | =COUNTIF(Costs!B2:B3, ">10") |
| Safe | =IFERROR(B4, "n/a") |
`;

test('reads each sheet and computes formulas as Excel would show them', () => {
  const sheets = parseSheets(MD);
  assert.deepEqual(sheets.map((s) => s.name), ['Costs', 'Summary']);
  const v = computeSheets(sheets);
  assert.deepEqual(v[0].map((r) => r[3]), ['Total', '3000000', '2000000', '5000000']);
  assert.deepEqual(v[1].slice(1).map((r) => r[1]), ['125000', 'yes', '#DIV/0!', '#CYCLE!', '#NAME?', '=not a formula', '1', 'n/a']);
});

test('a changed cell rewrites its table only; the text around stays as written', () => {
  const sheets = parseSheets(MD);
  const cells = sheets[0].cells.map((r) => [...r]);
  cells[1][1] = '3';
  const md = withCells(MD, sheets[0], cells);
  assert.ok(md.startsWith('# Budget\n\n## Costs\n| Item | Qty | Price | Total |\n| --- | --- | --- | --- |\n| Bus | 3 |'));
  assert.ok(md.includes('\n\nNotes stay as written.\n\n## Summary\n| What | Value |\n| --- | --- |\n'));
  assert.equal(computeSheets(parseSheets(md))[0][3][3], '6500000');
  assert.equal(computeSheets(parseSheets(md))[1][1][1], '162500');
});

test('CRLF documents preserve line endings and surrounding text when edited', () => {
  const crlf = '# Budget\r\n\r\n## Costs\r\n| Item | Qty |\r\n| --- | --- |\r\n| Bus | 2 |\r\n\r\nNotes\r\n';
  const sheets = parseSheets(crlf);
  assert.equal(
    withCells(crlf, sheets[0], [
      ['Item', 'Qty'],
      ['Bus', '3'],
    ]),
    '# Budget\r\n\r\n## Costs\r\n| Item | Qty |\r\n| --- | --- |\r\n| Bus | 3 |\r\n\r\nNotes\r\n',
  );
});

test('COUNTIF/SUMIF/AVERAGEIF ignore blanks/text on numeric criteria, LEFT/RIGHT handle 0, and wide ranges are clamped', () => {
  const edge = `## Data
| A | B |
| --- | --- |
| 5 | =COUNTIF(A2:A5, "<10") |
|  | =COUNTIF(A2:A5, ">5") |
| Apple | =COUNTIF(A2:A5, "<>5") |
| 15 | =COUNTIF(A2:A5, "") |
|  | =COUNTIF(A2:A5, "<>") |
|  | =COUNTIF(A2:A5, "apple") |
|  | =SUMIF(A2:A5, ">0") |
|  | =AVERAGEIF(A2:A5, ">0") |
|  | =RIGHT("abc", 0) |
|  | =LEFT("abc", 0) |
|  | =SUM(A2:ZZZ11) |
`;
  const v = computeSheets(parseSheets(edge))[0];
  assert.deepEqual(
    v.slice(1).map((r) => r[1]),
    ['1', '1', '3', '1', '3', '1', '20', '10', '', '', '60'],
  );
});

test('comma-grouped numbers work in SUM/AVERAGE, header row formulas stay literal, and bold marks strip in display', () => {
  const md = `## Revenue
| =H1 | **Amount** |
| --- | --- |
| A | 1,250 |
| B | 2,750 |
| Total | =SUM(B2:B3) |
| Avg | =AVERAGE(B2:B3) |
| RefH | =A1 |
`;
  const v = computeSheets(parseSheets(md))[0];
  assert.deepEqual(v[0], ['=H1', 'Amount']);
  assert.equal(v[3][1], '4000');
  assert.equal(v[4][1], '2000');
  assert.equal(v[5][1], '=H1');
});
