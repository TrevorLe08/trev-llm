import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run } = await import('../../src/core/db.ts');
const { chunkText, ensureIndexed, searchChunks } = await import('../../src/rag/chunks.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const sentence = (i: number) => `Sentence number ${i} talks about solar panels and batteries in some detail.`;

test('passages stay near the target size, overlap a little, and know where they start', () => {
  const text = ['# Energy', ...Array.from({ length: 120 }, (_, i) => sentence(i))].join('\n');
  const chunks = chunkText(text, null);
  assert.ok(chunks.length > 3);
  for (const c of chunks) {
    assert.ok(c.text.length <= 1600 + 80, `${c.text.length}`);
    assert.equal(text.slice(c.start, c.start + 20), c.text.slice(0, 20)); // start points at the passage's first line
    assert.equal(c.page, null);
    assert.equal(c.heading, '# Energy');
  }
  const first = chunks[0].text.split('\n');
  const next = chunks[1].text.split('\n');
  const repeated = next.slice(0, next.findIndex((l) => !first.includes(l)));
  assert.deepEqual(repeated, first.slice(-repeated.length), 'the next passage starts with the end of the one before');
  assert.ok(repeated.length > 0 && repeated.join('\n').length <= 240, 'but only a little of it');
  assert.ok(chunks.at(-1)!.text.endsWith(sentence(119)));

  // A paragraph on one long line is cut at sentence ends.
  const long = chunkText(Array.from({ length: 60 }, (_, i) => sentence(i)).join(' '), null);
  assert.ok(long.length > 1);
  assert.ok(long.every((c) => c.text.length <= 1600 + 240 && /\.$/.test(c.text))); // a cut piece, plus the repeated end of the one before
});

test('a new section starts a new passage and names it', () => {
  const body = (n: number) => Array.from({ length: 10 }, (_, i) => sentence(n * 100 + i)).join('\n');
  const chunks = chunkText(`Chương 1 Giới thiệu\n${body(1)}\n2.1. Phần cứng máy tính:\n${body(2)}`, null);
  assert.deepEqual(chunks.map((c) => c.heading), ['Chương 1 Giới thiệu', '2.1. Phần cứng máy tính:']);
  assert.ok(chunks[1].text.startsWith('2.1. Phần cứng máy tính'));
});

test('links, dot leaders and lines without words are left out of passages', () => {
  const text = ['MỤC LỤC', '2.1. Chuẩn bị: ............................ 12', '[14] https://vi.wikipedia.org/wiki/cac-thanh-phan', '***', 'Xem thêm tại https://example.com/a-b ngay.'].join('\n');
  assert.deepEqual(chunkText(text, null).map((c) => c.text), ['MỤC LỤC\n[14]\nXem thêm tại ngay.']);
});

test('PDF passages carry their page; running headers and page numbers are left out', () => {
  let text = '';
  const starts: number[] = [];
  for (let p = 1; p <= 6; p++) {
    if (text) text += '\n\n';
    starts.push(text.length);
    text += [`BÁO CÁO THỰC TẬP`, `${p}`, `Nội dung trang ${p}: ${sentence(p)}`, `Trường Cao đẳng X - ${p}`].join('\n');
  }
  const chunks = chunkText(text, starts);
  const all = chunks.map((c) => c.text).join('\n');
  assert.doesNotMatch(all, /BÁO CÁO THỰC TẬP|Trường Cao đẳng X|^\d+$/m);
  assert.match(all, /Nội dung trang 6/);
  assert.equal(chunks[0].page, 1);
});

test('the index is built once per upload, ignores accents, ranks the best passage first, and goes with the upload', async () => {
  const add = (id: string, text: string) => run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, `${id}.md`, 'text/plain', text.length, text, Date.now());
  add('a', 'Tích phân là phép toán ngược của đạo hàm.\nVí dụ tích phân từng phần.');
  add('b', 'Đạo hàm của hàm số mũ.');
  add('c', 'Chủ đề khác hoàn toàn.');
  await Promise.all([ensureIndexed(['a', 'b', 'c']), ensureIndexed(['a'])]); // side by side, as helpers may
  await ensureIndexed(['a', 'b', 'c', 'missing']);
  const count = () => get<{ n: number }>('SELECT COUNT(*) AS n FROM rag_fts')!.n;
  assert.equal(count(), 3);

  const hits = searchChunks('tich phan dao ham', ['a', 'b', 'c'], 8);
  assert.deepEqual(hits.map((h) => h.attachment_id), ['a', 'b']); // both words beat one
  assert.equal(searchChunks('tích phân', ['b', 'c'], 8).length, 0); // only the uploads asked for
  assert.deepEqual(searchChunks('  ...  ', ['a'], 8), []);
  assert.deepEqual(searchChunks('"quoted" OR NOT', ['a'], 8), []); // query syntax is never passed through

  // Two query words side by side beat the same words apart: "ổ cứng" is one word in two syllables.
  add('apart', 'Cứng cáp như thép. Một ổ bánh mì nóng giòn bên đường.');
  add('together', 'Lắp ổ cứng vào khay rồi cắm dây nguồn cho chắc chắn.');
  await ensureIndexed(['apart', 'together']);
  assert.deepEqual(searchChunks('o cung', ['apart', 'together'], 8).map((h) => h.attachment_id), ['together', 'apart']);

  // Question words do not count: they are rare in documents and would outrank what the question is about.
  add('faq', 'Sao lưu là gì? Khôi phục là gì? Ảnh đĩa là gì? Tất cả là gì, thế nào?');
  add('board', 'Mainboard nối CPU, RAM và các thiết bị. Mainboard còn gọi là bo mạch chủ.');
  await ensureIndexed(['faq', 'board']);
  assert.deepEqual(searchChunks('Mainboard là gì?', ['faq', 'board'], 8).map((h) => h.attachment_id), ['board']);
  assert.deepEqual(searchChunks('là gì', ['faq', 'board'], 8)[0].attachment_id, 'faq'); // nothing else to search for
  assert.equal(searchChunks('sao lưu', ['faq'], 8).length, 1); // "sao" alone is a real word

  run('DELETE FROM attachments WHERE id = ?', 'a');
  assert.equal(count(), 6); // b, c, apart, together, faq, board
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM rag_fts WHERE attachment_id = 'a'")!.n, 0);
  assert.equal(get('SELECT 1 FROM rag_indexed WHERE attachment_id = ?', 'a'), undefined);
});
