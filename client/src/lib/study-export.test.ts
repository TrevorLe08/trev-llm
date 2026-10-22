import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csv, reportMarkdown, sourceLine } from './study-export.ts';

test('csv quotes every cell, doubles quotes, keeps commas and line breaks inside cells', () => {
  assert.equal(csv([['a', 'b,c'], ['say "hi"', 'x\ny']]), '﻿"a","b,c"\r\n"say ""hi""","x\ny"');
});

test('reportMarkdown: sections with their source; an unverified quote is said so', () => {
  const c = { quote: 'bộ nhớ\ntruy cập', source: 'a.pdf', page: 4, verified: true };
  const md = reportMarkdown('Tóm tắt', [{ heading: 'RAM', body: '- ý một', ...c }, { heading: 'SSD', body: 'ý hai', ...c, page: null, verified: false }]);
  assert.equal(md, '# Tóm tắt\n\n## RAM\n\n- ý một\n\n> Source: a.pdf, page 4\n> “bộ nhớ truy cập”\n\n## SSD\n\ný hai\n\n> Source: a.pdf (quote not found in the source)\n> “bộ nhớ truy cập”\n');
  assert.equal(sourceLine(c), 'a.pdf, page 4');
});
