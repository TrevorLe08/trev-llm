import assert from 'node:assert/strict';
import { test } from 'node:test';
import { branchPrompt, csv, explainPrompt, fileBody, mdTable, pointsMarkdown, reportMarkdown, resultsPrompt, savedQuiz, sourceLine } from '../../src/lib/study-export.ts';

test('csv quotes every cell, doubles quotes, keeps commas and line breaks inside cells', () => {
  assert.equal(csv([['a', 'b,c'], ['say "hi"', 'x\ny']]), '﻿"a","b,c"\r\n"say ""hi""","x\ny"');
});

test('key points and a study guide: a cited point keeps its source, an old plain one still exports, questions go with their section', () => {
  const c = { source: 'a.pdf', quote: 'q', page: 2, verified: true };
  assert.equal(pointsMarkdown('T', ['cũ', { text: 'mới', ...c }]), '# T\n\n1. cũ\n2. mới *(a.pdf, page 2)*\n');
  const md = reportMarkdown('T', [{ heading: 'H', body: 'B', ...c, checks: [{ question: 'Hỏi?', answer: 'Đáp.' }] }]);
  assert.ok(md.indexOf('B') < md.indexOf('**Q:** Hỏi?\n\n**A:** Đáp.') && md.indexOf('**A:** Đáp.') < md.indexOf('> Source:'));
});

test('reportMarkdown: sections with their source; an unverified quote is said so', () => {
  const c = { quote: 'bộ nhớ\ntruy cập', source: 'a.pdf', page: 4, verified: true };
  const md = reportMarkdown('Tóm tắt', [{ heading: 'RAM', body: '- ý một', ...c }, { heading: 'SSD', body: 'ý hai', ...c, page: null, verified: false }]);
  assert.equal(md, '# Tóm tắt\n\n## RAM\n\n- ý một\n\n> Source: a.pdf, page 4\n> “bộ nhớ truy cập”\n\n## SSD\n\ný hai\n\n> Source: a.pdf (quote not found in the source)\n> “bộ nhớ truy cập”\n');
  assert.equal(sourceLine(c), 'a.pdf, page 4');
});

test('explainPrompt: the question and the pick; a wrong pick also names the right answer', () => {
  const q = { question: 'Lưu lâu dài?', options: ['RAM', 'Ổ cứng'], answer: 1 };
  assert.equal(explainPrompt(q, 0), 'Tôi đang làm một bài kiểm tra về tài liệu này và nhận được câu hỏi: "Lưu lâu dài?"\n\nTôi đã chọn câu trả lời: "RAM"\n\nCâu trả lời đó không đúng. Câu trả lời đúng là "Ổ cứng"\n\nHãy giúp tôi hiểu vì sao câu trả lời của tôi không đúng.');
  assert.match(explainPrompt(q, 1), /chọn câu trả lời: "Ổ cứng"\n\nCâu trả lời đó đúng\./);
});

test('branchPrompt: the branch with its path from the root, and how it relates to the one above it', () => {
  assert.equal(branchPrompt(['Bộ nhớ', 'RAM', 'DDR5']), 'Dựa trên các tài liệu này, hãy giải thích «Bộ nhớ › RAM › DDR5»: nó là gì và nó liên quan thế nào đến «Bộ nhớ › RAM».');
  assert.equal(branchPrompt(['Bộ nhớ']), 'Dựa trên các tài liệu này, hãy giải thích «Bộ nhớ»: nó là gì và gồm những ý chính nào.');
});

test('mdTable: a header line, and a cell keeps a | and loses its line breaks', () => {
  assert.equal(mdTable([['A', 'B'], ['x|y', 'one\ntwo']]), '| A | B |\n|---|---|\n| x\\|y | one two |');
});

test('savedQuiz: a skipped question stays unanswered after JSON; a place out of range or broken data starts over', () => {
  let stored: string | null = JSON.stringify({ at: 2, picked: [1, undefined, 3], done: true });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => stored } });
  assert.deepEqual(savedQuiz('k', 3), { at: 2, picked: [1, undefined, 3], done: true });
  assert.equal(savedQuiz('k', 2).at, 0); // fewer questions than the saved place
  stored = null;
  assert.deepEqual(savedQuiz('k', 3), { at: 0, picked: [], done: false });
  stored = '[1';
  assert.deepEqual(savedQuiz('k', 3), { at: 0, picked: [], done: false });
});

test('resultsPrompt: the score, then each question right, wrong (with the right answer) or skipped', () => {
  const qs = [
    { question: 'A?', options: ['x', 'y'], answer: 1 },
    { question: 'B?', options: ['p', 'q'], answer: 0 },
    { question: 'C?', options: ['m', 'n'], answer: 0 },
  ];
  assert.equal(resultsPrompt(qs, [1, 1]), 'Kết quả bài quiz: đúng 1/3.\n\n1. A?\n→ ✓ y\n\n2. B?\n→ ✗ q (đúng: p)\n\n3. C?\n→ bỏ qua');
});

test('files: a ```ui block becomes Markdown (no JSON in a Word file); a cell starting with = stays text in Excel', () => {
  const ui = (b: object) => `Trước.\n\n\`\`\`ui\n${JSON.stringify(b)}\n\`\`\`\n\nSau.`;
  assert.equal(fileBody(ui({ type: 'stats', title: 'Số liệu', items: [{ label: 'Tốc độ', value: '4', unit: '×' }] })), 'Trước.\n\n**Số liệu**\n\n- **Tốc độ:** 4 ×\n\nSau.');
  assert.equal(fileBody(ui({ type: 'chart', kind: 'bar', labels: ['a', 'b'], series: [{ name: 'S', values: [1, 2] }] })), 'Trước.\n\n|  | S |\n|---|---|\n| a | 1 |\n| b | 2 |\n\nSau.');
  assert.equal(fileBody(ui({ type: 'video' })), 'Trước.\n\n\n\nSau.'); // one the app cannot draw is left out
  const c = { source: 'a.pdf', quote: 'q', page: null, verified: true };
  assert.doesNotMatch(reportMarkdown('T', [{ heading: 'H', body: ui({ type: 'table', columns: ['x'], rows: [['1']] }), ...c }]), /"type"/);
  assert.equal(mdTable([['a'], ['=5+3'], ['x = 1']]), '| a |\n|---|\n| \\=5+3 |\n| x = 1 |');
});
