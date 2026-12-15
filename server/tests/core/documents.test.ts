import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { garbled, joinPages, officeImages, officeText, pageAt, pdfText, stripRepeatedMargins } from '../../src/core/documents.ts';

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

test('docx: paragraphs, runs, tabs, line breaks and entities', () => {
  const doc = zip({
    'word/document.xml':
      '<w:document><w:body>' +
      '<w:p><w:r><w:t>Hello </w:t></w:r><w:r><w:t xml:space="preserve">world &amp; co</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C &#233;</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t/></w:r></w:p>' +
      '</w:body></w:document>',
  });
  assert.equal(officeText(doc, 'a.docx'), 'Hello world & co\nA\tB\nC é');
});

test('pptx: slides in numeric order, not name order', () => {
  const deck = zip({
    'ppt/slides/slide10.xml': '<p:sld><a:p><a:r><a:t>Ten</a:t></a:r></a:p></p:sld>',
    'ppt/slides/slide2.xml': '<p:sld><a:p><a:r><a:t>Two</a:t></a:r></a:p><a:p><a:r><a:t>more</a:t></a:r></a:p></p:sld>',
    'ppt/slideLayouts/slideLayout1.xml': '<a:p><a:r><a:t>layout text, not slide text</a:t></a:r></a:p>',
  });
  assert.equal(officeText(deck, 'd.pptx'), '## Slide 2\nTwo\nmore\n\n## Slide 10\nTen');
});

test('xlsx: sheet names, shared / inline / numeric cells, gaps between columns', () => {
  const book = zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Grades &amp; more" sheetId="1" r:id="rId1"/><sheet name="Empty" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><r><t>Sc</t></r><r><t>ore</t></r></si><si><t>An</t><rPh><t>ignored</t></rPh></si></sst>',
    'xl/worksheets/sheet1.xml':
      '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>9.5</v></c><c r="C2" t="inlineStr"><is><t>ok</t></is></c><c r="D2" t="b"><v>1</v></c></row>' +
      '<row r="3"><c r="A3"/></row>' +
      '</sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
  });
  assert.equal(officeText(book, 'b.xlsx'), '## Sheet: Grades & more\nName\t\tScore\nAn\t9.5\tok\tTRUE\n\n## Sheet: Empty\n');
});

test('office files that are broken or unpack too large are refused', () => {
  assert.throws(() => officeText(strToU8('not a zip'), 'x.docx'), /not a valid docx file/);
  const big = zip({ 'word/document.xml': `<w:p><w:t>${'x'.repeat(1000)}</w:t></w:p>` });
  assert.throws(() => officeText(big, 'x.docx', 500), /too large once unpacked/);
  assert.equal(officeText(big, 'x.docx', 5000).length, 1000);
});

test('garbled: a page of unmapped characters, not one with a few bullets', () => {
  assert.equal(garbled(''.repeat(20) + ' ánh xạ'), true);
  assert.equal(garbled(' một  hai  ba ' + 'chữ bình thường '.repeat(30) + ''), false);
  assert.equal(garbled('�'), false); // too few to mean anything
  assert.equal(garbled(''), false);
});

test('officeImages: the pictures in the order they are used, per slide; other kinds of picture left out', () => {
  const rel = (id: string, t: string) => `<Relationship Id="${id}" Target="${t}"/>`;
  const blip = (id: string) => `<a:blip r:embed="${id}"/>`;
  const deck = zip({ 'ppt/slides/slide2.xml': blip('r2') + blip('r1') + blip('r3'), 'ppt/slides/_rels/slide2.xml.rels': rel('r1', '../media/a.png') + rel('r2', '../media/b.JPG') + rel('r3', '../media/c.emf'), 'ppt/media/a.png': 'A', 'ppt/media/b.JPG': 'B', 'ppt/media/c.emf': 'C' });
  const pics = officeImages(deck, 'd.pptx');
  assert.ok(pics.every((p) => p.slide === 2));
  assert.deepEqual(pics.map((p) => [p.mime, strFromU8(p.bytes)]), [['image/jpeg', 'B'], ['image/png', 'A']]);
  const xml = '<w:p><w:t>One</w:t></w:p><w:p>' + blip('x') + '</w:p><w:p><w:t>Two</w:t></w:p>';
  const doc = zip({ 'word/document.xml': xml, 'word/_rels/document.xml.rels': rel('x', 'media/p.png'), 'word/media/p.png': 'P' });
  const [pic] = officeImages(doc, 'a.docx');
  assert.equal(strFromU8(pic.bytes), 'P');
  assert.equal(officeText(doc, 'a.docx').slice(pic.at), 'Two'); // where it is in the text
  // a file that is not a zip has no pictures; it does not throw (its text is refused on its own, above)
  assert.deepEqual(officeImages(strToU8('not a zip'), 'x.pptx'), []);
});

test('pdfText accepts a Node Buffer without throwing Uint8Array error', async () => {
  const s = 'BT /F1 12 Tf 72 720 Td (Hello Buffer PDF) Tj ET';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
    `<< /Length ${s.length} >>\nstream\n${s}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const at: number[] = [];
  objs.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const extracted = await pdfText(Buffer.from(out, 'latin1'));
  assert.equal(extracted.text, 'Hello Buffer PDF');
});

test('joinPages strips repeated PDF headers/footers while keeping starts and pageAt accurate', () => {
  const pages = Array.from({ length: 5 }, (_, i) => `CSC10012 - Computer Systems\nBody ${i + 1} explains memory.\nCopyright FIT\nPage ${i + 1} of 5`);
  const { text, starts } = joinPages(pages);
  assert.equal(starts.length, 5);
  assert.doesNotMatch(text, /CSC10012/);
  assert.doesNotMatch(text, /Copyright FIT/);
  assert.doesNotMatch(text, /Page \d+ of 5/);
  assert.equal(pageAt(starts, text.indexOf('Body 1')), 1);
  assert.equal(pageAt(starts, text.indexOf('Body 4')), 4);
  assert.equal(pageAt(starts, text.indexOf('Body 5')), 5);

  // Varying leading/trailing numbers with separator also collapse cleanly
  const slidePages = Array.from({ length: 5 }, (_, i) => `${i + 1} | Operating Systems\nSlide body ${i + 1}\nLecture Notes - ${i + 1}`);
  const slides = joinPages(slidePages);
  assert.doesNotMatch(slides.text, /Operating Systems/);
  assert.doesNotMatch(slides.text, /Lecture Notes/);
  assert.equal(pageAt(slides.starts, slides.text.indexOf('Slide body 3')), 3);
});

test('stripRepeatedMargins keeps content headings, short docs (<4 pages), and empty-page offsets', () => {
  const headings = Array.from({ length: 6 }, (_, i) => `Example ${i + 1}\nContent of example ${i + 1}.`);
  const kept = joinPages(headings);
  for (let i = 1; i <= 6; i++) assert.ok(kept.text.includes(`Example ${i}`), `Example ${i} stripped`);

  const shortDoc = Array.from({ length: 3 }, (_, i) => `Course Header\nPage ${i + 1} text`);
  assert.deepEqual(stripRepeatedMargins(shortDoc), shortDoc);

  const mixed = [
    'Header A\nFirst page\n1',
    '',
    'Header A\nThird page\n3',
    'Header A\nFourth page\n4',
    'Header A\nFifth page\n5',
  ];
  const { text, starts } = joinPages(mixed);
  assert.equal(starts.length, 5);
  assert.doesNotMatch(text, /Header A/);
  assert.equal(pageAt(starts, text.indexOf('Third page')), 3);
  assert.equal(pageAt(starts, text.indexOf('Fifth page')), 5);
});
