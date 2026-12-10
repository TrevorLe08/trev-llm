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

test('docx and pdf: a checklist item is one line with its box, not "[ ]" on a line of its own', async () => {
  const md = '# Plan\n\n- [ ] Book the room\n- [x] Send the invite\n  - [ ] Nested step\n';
  for (const ext of ['docx', 'pdf'] as const) {
    const buf = await renderFile(ext, md);
    const text = ext === 'docx' ? officeText(buf, 'a.docx') : (await pdfText(new Uint8Array(buf))).text;
    for (const s of ['☐ Book the room', '☑ Send the invite', '☐ Nested step']) assert.ok(text.includes(s), `${ext}: ${s} in ${JSON.stringify(text)}`);
    assert.ok(!text.includes('[ ]') && !text.includes('[x]'), ext);
  }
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

test('control characters (a form feed in a quote copied from a PDF) never make a file Word or PowerPoint refuses', async () => {
  const md = '# T\n\nPage one\fpage two\x0b and \x01 more\n\n## Slide\n\n- a\fb\nNote: n\x02\n';
  for (const ext of ['docx', 'pptx'] as const) {
    const parts = unzipSync(await renderFile(ext, md));
    for (const [name, bytes] of Object.entries(parts)) if (name.endsWith('.xml')) assert.doesNotMatch(strFromU8(bytes), /[\x00-\x08\x0b\x0c\x0e-\x1f]/, `${ext} ${name}`);
  }
  assert.ok(officeText(await renderFile('docx', md), 'a.docx').includes('page two'));
});

test('maths in a file is written as text: ∀, fractions, powers; code and dollar amounts stay', async () => {
  const md = String.raw`# Logic

Với $P(x)$: $\forall x, \overline{P}$ và $$\neg (p \land q) \equiv \neg p \lor \neg q$$ giá $5 và $10, $x^2$ và $a_1 * b_1$.

${'```'}
$keep$
${'```'}
`;
  const text = officeText(await renderFile('docx', md), 'a.docx');
  for (const s of ['P(x)', '∀x', '¬(p ∧ q) ≡ ¬p ∨ ¬q', 'giá $5 và $10', 'x²', 'a₁ * b₁', '$keep$']) assert.ok(text.includes(s), s);
  assert.doesNotMatch(text, /\\forall|\\land/);
});

test('xlsx: a cell of =… written \\= is text; Excel limits are kept (History, 32,767 characters, dates before March 1900)', async () => {
  const md = String.raw`## History

| a | b |
|---|---|
| \=1+1 | =1+1 |
| 1900-01-01 | 1900-03-01 |
| ${'x'.repeat(40_000)} | |
`;
  const buf = await renderFile('xlsx', md);
  assert.match(strFromU8(unzipSync(buf)['xl/workbook.xml']), /<sheet name="History 2"/);
  const sheet = sheetXml(buf, 1);
  assert.match(sheet, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1\+1<\/t><\/is><\/c><c r="B2"><f>1\+1<\/f><\/c>/);
  assert.match(sheet, /<c r="A3" t="inlineStr"><is><t xml:space="preserve">1900-01-01<\/t>[\s\S]*<c r="B3" s="3"><v>61<\/v>/);
  assert.equal(/<c r="A4"[^>]*><is><t xml:space="preserve">(x+)<\/t>/.exec(sheet)![1].length, 32_767);
});

test('pdf: a character Noto Sans lacks (∀, Chinese) comes from a font of the computer, when it has one', async (t) => {
  if (process.platform !== 'win32') return t.skip('the fallback fonts checked here are Windows ones');
  const fonts = (await renderFile('pdf', '# T\n\n∀x ∃y 中文\n')).toString('latin1').match(/BaseFont \/[A-Z]+\+[\w-]+/g) ?? [];
  assert.ok(fonts.some((f) => f.includes('SegoeUISymbol')) && fonts.some((f) => f.includes('MicrosoftYaHei')), fonts.join(' '));
});

test('a deck keeps its maths as LaTeX for the HTML slides; the images and the .pptx get it as text', async () => {
  const { layoutDeck } = await import('../../src/chat/slides.ts');
  const d = markdownDeck('## Công thức\n- Diện tích $S = \\pi r^2$\n- Chỉ số $a_1 + a_2$, giá $5\nNote: Ta có $$\\frac{a}{b}$$');
  // the _ of a_1 is not read as emphasis, and "$5" stays money
  assert.deepEqual(d.slides[0].bullets, ['Diện tích $S = \\pi r^2$', 'Chỉ số $a_1 + a_2$, giá $5']);
  assert.equal(d.slides[0].notes, 'Ta có $$\\frac{a}{b}$$');
  const drawn = JSON.stringify(layoutDeck(d)[1]);
  assert.match(drawn, /S = πr²/);
  assert.match(drawn, /a₁ \+ a₂/);
  assert.doesNotMatch(drawn, /\\\\pi|\$S/);
  const pptx = strFromU8(unzipSync(await renderFile('pptx', '# Deck\n## Một\n- $x^{2}$ nhỏ\nNote: $\\alpha$'))['ppt/slides/slide2.xml']);
  assert.match(pptx, /x² nhỏ/);
});

test('pptx: a code block is its own layout, Image: lines are kept apart, ==marks== leave no trace in the file', async () => {
  const d = markdownDeck('## Vòng ==for==\n```cpp\nfor (int i = 0; i < n; i++)\n  sum += i;\n```\nImage: a row of boxes being filled\nNote: đọc vòng lặp\n\n## Vì sao?\n\n## Ý chính\n- Mảng gom ==1000== biến');
  assert.deepEqual(d.slides[0].body, { k: 'code', text: 'for (int i = 0; i < n; i++)\n  sum += i;' });
  assert.equal(d.slides[0].image, 'a row of boxes being filled');
  assert.equal(d.slides[0].notes, 'đọc vòng lặp');
  assert.deepEqual(d.slides[1], { title: 'Vì sao?', bullets: [], notes: '' });
  const text = officeText(await renderFile('pptx', '## Vòng ==for==\n```cpp\nint x;\n```\n\n## Ý\n- Mảng gom ==1000== biến'), 'a.pptx');
  assert.match(text, /Vòng for/);
  assert.match(text, /Mảng gom 1000 biến/);
  assert.doesNotMatch(text, /==/);
});

test('pptx: a Note: right under a table is the notes, not a row; Tip:/Warning:/Think: become boxes; code keeps its own lines', () => {
  const d = markdownDeck('## Phép toán\n| Phép | Ký hiệu |\n|---|---|\n| Hợp | A ∪ B |\n| Giao | A ∩ B |\nNote: hợp gom, giao giữ phần chung\n\nWarning: A \ B khác B \ A\nThink: khi nào A ∪ B = A?\n\n## Trích\n> Một ô nhớ, hai cái tên\nNote: nói về tham chiếu\n\n## Mã\n```\nnote: not a note\n```');
  const [t, q, c] = d.slides;
  assert.deepEqual(t.body, { k: 'table', rows: [['Phép', 'Ký hiệu'], ['Hợp', 'A ∪ B'], ['Giao', 'A ∩ B']] });
  assert.equal(t.notes, 'hợp gom, giao giữ phần chung');
  assert.deepEqual(t.callouts, [{ k: 'warning', text: 'A \ B khác B \ A' }, { k: 'think', text: 'khi nào A ∪ B = A?' }]);
  assert.deepEqual(q.body, { k: 'quote', text: 'Một ô nhớ, hai cái tên', by: '' });
  assert.equal(q.notes, 'nói về tham chiếu');
  assert.deepEqual(c.body, { k: 'code', text: 'note: not a note' });
  assert.equal(c.notes, '');
});

test('pptx: an Icons: line before the slides gives the deck its icons, cleaned and at most 8', () => {
  const d = markdownDeck('Theme: grape\nIcons: Dice-5, shuffle,, hash grid-3x3 <b> layers a b c d e\n\n## A\n- x\n- y');
  assert.equal(d.theme, 'grape');
  assert.deepEqual(d.icons, ['dice-5', 'shuffle', 'hash', 'grid-3x3', 'layers']);
  assert.equal(d.subtitle, undefined);
});

test('pptx: a Style: line before the slides picks the look; an unknown one is left out', () => {
  assert.equal(markdownDeck('Style: Neon\n\n## A\n- x\n- y').style, 'neon');
  assert.equal(markdownDeck('Style: vaporwave\n\n## A\n- x\n- y').style, undefined);
});
