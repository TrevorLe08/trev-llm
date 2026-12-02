import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../browser-globals.ts';
import { branchPrompt, csv, explainPrompt, fileBody, isRight, mdTable, pointsMarkdown, reportMarkdown, resultsPrompt, savedQuiz, shuffle, sourceLine, toRetry } from '../../src/lib/study-export.ts';

test('csv quotes every cell, doubles quotes, keeps commas/line breaks, and neutralizes formula injection', () => {
  assert.equal(csv([['a', 'b,c'], ['say "hi"', 'x\ny']]), '﻿"a","b,c"\r\n"say ""hi""","x\ny"');
  assert.equal(csv([['=1+1', '+cmd', '-1', '@SUM(A1)', ' =2+2', '\t=x']]), '﻿"\'=1+1","\'+cmd","\'-1","\'@SUM(A1)","\' =2+2","\'\t=x"');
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
  assert.deepEqual(savedQuiz('k', 3), { at: 2, picked: [1, undefined, 3], done: true, order: [0, 1, 2] }); // saved before order: all, in turn
  assert.equal(savedQuiz('k', 2).at, 0); // fewer questions than the saved place
  stored = null;
  assert.deepEqual(savedQuiz('k', 3), { at: 0, picked: [], done: false, order: [0, 1, 2] });
  stored = '[1';
  assert.deepEqual(savedQuiz('k', 3), { at: 0, picked: [], done: false, order: [0, 1, 2] });
  stored = JSON.stringify({ at: 1, picked: [], order: [2, 0] }); // a retry of two questions
  assert.deepEqual(savedQuiz('k', 3), { at: 1, picked: [], done: false, order: [2, 0] });
  assert.equal(savedQuiz('k', 3).at, 1);
  stored = JSON.stringify({ at: 1, order: [2, 2] }); // broken: the whole quiz, from the start of it
  assert.deepEqual(savedQuiz('k', 3).order, [0, 1, 2]);
  stored = JSON.stringify({ at: 2, order: [5, 0] }); // a question no longer there; the place is past the 2 kept
  assert.deepEqual([savedQuiz('k', 3).order, savedQuiz('k', 3).at], [[0, 1, 2], 2]);
});

test('shuffle and toRetry: every question once, in another order; a retry takes the wrong and the skipped ones', () => {
  const seq = [0.1, 0.9, 0.5, 0.3];
  let n = 0;
  const s = shuffle([0, 1, 2, 3, 4], () => seq[n++ % seq.length]);
  assert.deepEqual([...s].sort(), [0, 1, 2, 3, 4]);
  assert.notDeepEqual(s, [0, 1, 2, 3, 4]);
  const qs = [0, 1, 2].map((answer) => ({ question: 'Q?', options: ['a', 'b', 'c'], answer }));
  assert.deepEqual(toRetry(qs, [0, 0, undefined], [2, 1, 0]), [2, 1]); // 0 right; 1 wrong; 2 skipped
});

test('resultsPrompt: the score, then each question right, wrong (with the right answer) or skipped', () => {
  const qs = [
    { question: 'A?', options: ['x', 'y'], answer: 1 },
    { question: 'B?', options: ['p', 'q'], answer: 0 },
    { question: 'C?', options: ['m', 'n'], answer: 0 },
  ];
  assert.equal(resultsPrompt(qs, [1, 1]), 'Kết quả bài quiz: đúng 1/3.\n\n1. A?\n→ ✓ y\n\n2. B?\n→ ✗ q (đúng: p)\n\n3. C?\n→ bỏ qua');
});

test('quiz types: multi is right only with every right option ticked, in any order; cloze fills its blanks in order', () => {
  const multi = { type: 'multi' as const, question: 'Lâu dài? (Chọn 2)', options: ['Ổ cứng', 'RAM', 'SSD'], answers: [0, 2] };
  const cloze = { type: 'cloze' as const, question: '___ lưu ___ dữ liệu.', options: ['lâu dài', 'Ổ cứng', 'tạm', 'RAM'], answers: [1, 0] };
  assert.ok(isRight(multi, [2, 0]) && !isRight(multi, [0]) && !isRight(multi, [0, 1, 2]));
  assert.ok(isRight(cloze, [1, 0]) && !isRight(cloze, [0, 1]));
  assert.equal(isRight({ question: 'A?', options: ['x', 'y'], answer: 1 }, 1), true); // a single pick, as saved before the types
  assert.equal(resultsPrompt([multi, cloze], [[0, 1], [1, 0]]), 'Kết quả bài quiz: đúng 1/2.\n\n1. Lâu dài? (Chọn 2)\n→ ✗ Ổ cứng; RAM (đúng: Ổ cứng; SSD)\n\n2. ___ lưu ___ dữ liệu.\n→ ✓ [Ổ cứng] lưu [lâu dài] dữ liệu.');
  assert.match(explainPrompt(cloze, [0, 1]), /chọn câu trả lời: "\[lâu dài\] lưu \[Ổ cứng\] dữ liệu\."[\s\S]*đúng là "\[Ổ cứng\] lưu \[lâu dài\] dữ liệu\."/);
});

test('quiz match: right only with every left item joined to its own partner; said as the pairs', () => {
  const match = { type: 'match' as const, question: 'Nối:', left: ['RAM', 'Ổ cứng', 'CPU'], options: ['xử lý', 'nhớ tạm', 'lưu lâu dài'], answers: [1, 2, 0] };
  assert.ok(isRight(match, [1, 2, 0]) && !isRight(match, [2, 1, 0]));
  assert.equal(resultsPrompt([match], [[2, 1, 0]]), 'Kết quả bài quiz: đúng 0/1.\n\n1. Nối:\n→ ✗ RAM → lưu lâu dài; Ổ cứng → nhớ tạm; CPU → xử lý (đúng: RAM → nhớ tạm; Ổ cứng → lưu lâu dài; CPU → xử lý)');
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

test('M5.3: a multi question whose right answers were saved out of order ([2, 0]) still grades a right pick as right', () => {
  const multi = { type: 'multi' as const, question: 'Lâu dài? (Chọn 2)', options: ['Ổ cứng', 'RAM', 'SSD'], answers: [2, 0] };
  assert.ok(isRight(multi, [0, 2]) && isRight(multi, [2, 0]) && !isRight(multi, [0]));
  assert.equal(resultsPrompt([multi], [[0, 2]]), 'Kết quả bài quiz: đúng 1/1.\n\n1. Lâu dài? (Chọn 2)\n→ ✓ Ổ cứng; SSD');
  // a cloze keeps its order: one answer per blank
  const cloze = { type: 'cloze' as const, question: '___ lưu ___.', options: ['a', 'b'], answers: [1, 0] };
  assert.ok(isRight(cloze, [1, 0]) && !isRight(cloze, [0, 1]));
});

test('M5.3: savedQuiz: a broken place (null, a string, a fraction) or picks that are not a list start over', () => {
  let stored = '';
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => stored } });
  for (const at of [null, '1', 1.5]) {
    stored = JSON.stringify({ at, picked: [0] });
    assert.equal(savedQuiz('k', 3).at, 0, JSON.stringify(at));
  }
  stored = JSON.stringify({ at: 1, picked: { 0: 1 } });
  assert.deepEqual(savedQuiz('k', 3), { at: 1, picked: [], done: false, order: [0, 1, 2] });
});

test('M5.3: csv: a cell that starts a formula (=1+1, +, -, @, after spaces or a tab) is kept as text', () => {
  assert.equal(csv([['=1+1', ' +2', '\t-3', '@SUM(A1)', 'ok']]), '\uFEFF"\'=1+1","\' +2","\'\t-3","\'@SUM(A1)","ok"');
});
