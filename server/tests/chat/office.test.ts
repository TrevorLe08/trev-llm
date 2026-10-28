import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { officeText, pdfText } from '../../src/core/documents.ts';
import { markdownDeck, renderFile } from '../../src/chat/office.ts';

const VI = 'Tiếng Việt có dấu: ệ ữ ằ ở Đ đ ỹ';
const MD = `# Báo cáo\n\n## Tổng quan\n\n${VI} với **đậm**, *nghiêng*, \`mã\` và [liên kết](https://example.com).\n\n- một\n  - hai\n- ba\n\n1. x\n2. y\n\n| Tên | Số |\n|---|---|\n| An | 12 |\n| Bình | 7 |\n\n> trích dẫn\n\n\`\`\`\nlet a = 1;\n\`\`\`\n\n---\n`;

const sheetXml = (buf: Buffer, n: number) => strFromU8(unzipSync(buf)[`xl/worksheets/sheet${n}.xml`]);

test('docx: heading, table cells and Vietnamese come back through officeText', async () => {
  const text = officeText(await renderFile('docx', MD), 'a.docx');
  for (const s of ['Báo cáo', 'Tổng quan', VI, 'Bình', '12', 'trích dẫn', 'let a = 1;']) assert.ok(text.includes(s), s);
});

test('docx: a formal look — Times New Roman 12pt, black, justified, bold table header, no shading, A4', async () => {
  const parts = unzipSync(await renderFile('docx', MD));
  const styles = strFromU8(parts['word/styles.xml']);
  const doc = strFromU8(parts['word/document.xml']);
  assert.match(styles, /<w:docDefaults>[\s\S]*w:ascii="Times New Roman"[\s\S]*<w:color w:val="000000"\/>[\s\S]*<w:sz w:val="24"\/>[\s\S]*<w:jc w:val="both"\/>[\s\S]*<\/w:docDefaults>/);
  assert.match(styles, /w:styleId="Heading1"[\s\S]*?<w:sz w:val="28"\/>/);
  assert.doesNotMatch(doc, /<w:shd /);
  assert.match(doc, /<w:tblHeader\/>[\s\S]*?<w:b\/>[\s\S]*?Tên/); // the header row's cells are bold
  assert.match(doc, /<w:pgSz w:w="11906" w:h="16838"/);
});

test('pdf: Vietnamese text extracts from a multi-page file', async () => {
  const { text } = await pdfText(new Uint8Array(await renderFile('pdf', MD + Array.from({ length: 80 }, (_, i) => `Dòng ${i}: ${VI}`).join('\n\n'))));
  assert.ok(text.includes('Tiếng Việt có dấu: ệ ữ ằ ở Đ đ ỹ'));
  assert.ok(text.includes('Bình') && text.includes('Dòng 79'));
  assert.ok(text.includes('let a = 1;'));
});

test('pdf: a table longer than a page keeps all its rows', async () => {
  const rows = Array.from({ length: 90 }, (_, i) => `| Hàng ${i} | ${VI} |`).join('\n');
  const { text } = await pdfText(new Uint8Array(await renderFile('pdf', `| Cột | Chữ |\n|---|---|\n${rows}`)));
  assert.ok(text.includes('Hàng 0') && text.includes('Hàng 89'));
});

test('xlsx: sheet names, formulas, numbers, percents and dates', async () => {
  const buf = await renderFile('xlsx', '## Doanh thu\n\n| Tên | Số | Tỷ lệ | Ngày | Tổng |\n|---|---|---|---|---|\n| An | 12 | 5% | 2024-03-01 | =B2*2 |\n\n| A |\n|---|\n| x |\n\n## Doanh thu\n\n| A |\n|---|\n| y |\n');
  const text = officeText(buf, 'a.xlsx');
  assert.deepEqual([...text.matchAll(/^## Sheet: (.*)$/gm)].map((m) => m[1]), ['Doanh thu', 'Sheet2', 'Doanh thu 2']);
  const xml = sheetXml(buf, 1);
  assert.match(xml, /<f>B2\*2<\/f>/);
  assert.match(xml, /<c r="B2"><v>12<\/v><\/c>/);
  assert.match(xml, /<c r="C2" s="2"><v>0.05<\/v><\/c>/);
  assert.match(xml, /<c r="D2" s="3"><v>45352<\/v><\/c>/);
  assert.match(xml, /<c r="A2" t="inlineStr">/);
  const ids = sheetXml(await renderFile('xlsx', '| Phone | ID | Price |\n|---|---|---|\n| 0901234567 | 0123456789012345678 | 0.5 |\n'), 1);
  assert.match(ids, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">0901234567</);
  assert.match(ids, /<c r="B2" t="inlineStr">/);
  assert.match(ids, /<c r="C2"><v>0.5<\/v>/);
});

test('xlsx: too many cells is refused', async () => {
  const rows = Array.from({ length: 5001 }, () => '| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |').join('\n');
  await assert.rejects(renderFile('xlsx', `## S\n\n| a | b | c | d | e | f | g | h | i | j |\n|---|---|---|---|---|---|---|---|---|---|\n${rows}`), /50000 cells/);
});

test('pptx: slides, bullets and speaker notes', async () => {
  const text = officeText(await renderFile('pptx', '# Bộ nhớ đệm\n\n## Cache là gì?\n\n- Nằm giữa CPU và RAM\n  - nhanh hơn\n\nMột đoạn thường\n\nNote: nói chậm\n\n## Kết luận\n\n- Hết'), 'a.pptx');
  assert.equal(text.match(/^## Slide \d+$/gm)?.length, 3); // cover + 2
  for (const s of ['Cache là gì?', 'nhanh hơn', 'Một đoạn thường', 'Kết luận']) assert.ok(text.includes(s), s);
});

test('pptx: the Markdown picks each slide its layout, the theme, icons and the cover line', () => {
  const d = markdownDeck(
    [
      '# Cache\nVì sao CPU cần cache\nTheme: Midnight',
      '## Phần một',
      '## Các bước\nIcon: CPU\n1. Đọc\n2. Tìm L1\nNote: chậm thôi\n3. Tìm L2',
      '## Số\n- **95%** trúng cache\n- **100 ns**: đọc RAM',
      '## Trích\n> Một câu hay\n> — Ai đó',
      '## So sánh\n### SRAM\n- nhanh\n### DRAM\n- rẻ\n- chậm',
      '## Bảng\n| A | B |\n|---|---|\n| 1 | 2 |',
      '## Thường\n- một\n- **hai** ý',
      '## Lẫn lộn\n1. một\n- hai',
    ].join('\n\n'),
  );
  assert.deepEqual([d.title, d.subtitle, d.theme], ['Cache', 'Vì sao CPU cần cache', 'midnight']);
  const [section, steps, stats, quote, cols, table, plainList, mixed] = d.slides;
  assert.deepEqual([section.bullets, section.body], [[], undefined]);
  assert.deepEqual(steps.body, { k: 'steps', items: ['Đọc', 'Tìm L1', 'Tìm L2'] });
  assert.deepEqual([steps.icon, steps.notes], ['cpu', 'chậm thôi']);
  assert.deepEqual(stats.body, { k: 'stats', items: [{ value: '95%', label: 'trúng cache' }, { value: '100 ns', label: 'đọc RAM' }] });
  assert.deepEqual(quote.body, { k: 'quote', text: 'Một câu hay', by: 'Ai đó' });
  assert.deepEqual(cols.body, { k: 'columns', cols: [{ heading: 'SRAM', items: ['nhanh'] }, { heading: 'DRAM', items: ['rẻ', 'chậm'] }] });
  assert.deepEqual(table.body, { k: 'table', rows: [['A', 'B'], ['1', '2']] });
  assert.equal(plainList.body, undefined); // "hai" is bold but not a number
  assert.equal(mixed.body, undefined);
  assert.deepEqual(mixed.bullets, ['một', 'hai']);
});

test('pptx: speaker notes end up in the file', async () => {
  const parts = unzipSync(await renderFile('pptx', '## A\n\n- x\n\nNote: nói chậm thôi'));
  assert.ok(Object.entries(parts).some(([n, d]) => n.includes('notesSlide') && strFromU8(d).includes('nói chậm thôi')));
  // a Note: line right under a bullet, a "- Note:" bullet
  assert.deepEqual(markdownDeck('## A\n\n- x\nNote: nói chậm\n- Note: ghi nhớ').slides[0], { title: 'A', bullets: ['x', 'Note: ghi nhớ'], notes: 'nói chậm' });
});

test('errors tell the model how to fix the input', async () => {
  await assert.rejects(renderFile('xlsx', 'just text, no table'), /xlsx: put each sheet as a Markdown table/);
  await assert.rejects(renderFile('pptx', 'no headings here'), /pptx: start every slide with a "## /);
  await assert.rejects(renderFile('pptx', Array.from({ length: 61 }, (_, i) => `## s${i}`).join('\n\n')), /61 slides/);
  await assert.rejects(renderFile('docx', '  '), /empty/);
  await assert.rejects(renderFile('exe' as 'pdf', 'x'), /cannot be created/);
});

test('odd Markdown never crashes', async () => {
  const odd = '<div>html</div>\n\n![img](x.png)\n\n- [ ] task\n\n[rel](page.md) <br> a\|b\n\n```\n\n```\n\n| only header |\n|---|\n';
  for (const ext of ['docx', 'pdf'] as const) assert.ok((await renderFile(ext, odd)).length > 100);
});

test('pptx: a list longer than 6 bullets goes on over more slides; its notes stay on the first', () => {
  const d = markdownDeck(`## Dài\n${Array.from({ length: 14 }, (_, i) => `- ý ${i}`).join('\n')}\nNote: nói\n\n## Ngắn\n- a\n- b`);
  assert.deepEqual(d.slides.map((s) => [s.title, s.bullets.length, s.notes]), [['Dài (1/3)', 5, 'nói'], ['Dài (2/3)', 5, ''], ['Dài (3/3)', 4, ''], ['Ngắn', 2, '']]);
});
