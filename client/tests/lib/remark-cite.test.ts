import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkCite from '../../src/lib/remark-cite.ts';

const html = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkCite] }, md));

test('[n], [n][m] and [n, m] become citation links', () => {
  const out = html('RAM lưu tạm [1][3], ổ cứng lưu lâu [2, 4]. **Đậm [5]**');
  assert.deepEqual([...out.matchAll(/href="#cite-(\d+)">(\d+)</g)].map((m) => m[1] === m[2] && Number(m[1])), [1, 3, 2, 4, 5]);
  assert.match(out, /RAM lưu tạm <a/);
});

test('code, links and plain text without citations are left alone', () => {
  const out = html('`a[0]` và [trang](http://x) và [2](http://y)\n\n```\nb[9]\n```\n\nKhông có gì.');
  assert.doesNotMatch(out, /#cite-/);
  assert.match(out, /<code>a\[0\]<\/code>/);
  assert.match(out, /b\[9\]/);
});
