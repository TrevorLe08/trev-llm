import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBr from '../../src/lib/remark-br.ts';

const html = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkBr] }, md));

test('<br> in a table cell becomes a real line break', () => {
  const out = html('| a | b |\n|---|---|\n| x | • một<br>• hai<br/>• ba |');
  assert.match(out, /<td>• một<br\/>\n?• hai<br\/>\n?• ba<\/td>/);
  assert.doesNotMatch(out, /&lt;br/);
});

test('whitelisted tags render, other raw HTML stays escaped text', () => {
  const out = html('xin <b>chào</b> <span style="color:red">x</span> <script>alert(1)</script> <u>open');
  assert.match(out, /<b>chào<\/b>/);
  assert.match(out, /&lt;span style=/);
  assert.match(out, /&lt;u&gt;open/);
  assert.doesNotMatch(out, /<script>|<span/);
});

test('<details><summary> becomes a collapsible block, markdown inside still renders', () => {
  const out = html('<details>\n<summary><b>👉 Xem đáp án</b></summary>\n\n1. **B**: `x`\n2. C\n\n</details>\n\nafter');
  assert.match(out, /^<details class="[^"]*">\s*<summary class="[^"]*">👉 Xem đáp án<\/summary>/);
  assert.match(out, /<ol>[\s\S]*<strong>B<\/strong>[\s\S]*<\/ol>[\s\S]*<\/details>/);
  assert.match(out, /<\/details>\s*<p>after<\/p>/);
  assert.doesNotMatch(out, /&lt;/);
  // separate <summary> block, `open`, and an unclosed <details> stays text
  assert.match(html('<details open>\n\n<summary>S</summary>\n\nbody\n\n</details>'), /<details open="" [^>]*>\s*<summary[^>]*>S<\/summary>\s*<p>body<\/p>/);
  assert.match(html('<details>\n<summary>S</summary>\n\nbody'), /&lt;details&gt;/);
});

test('M5.3: a <details> inside another closes at its own </details>, and the outer one keeps what follows it', () => {
  const out = html('<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\ninside\n\n</details>\n\nstill outer\n\n</details>\n\nafter');
  assert.match(out, /<details[^>]*>\s*<summary[^>]*>Outer<\/summary>\s*<details[^>]*>\s*<summary[^>]*>Inner<\/summary>\s*<p>inside<\/p>\s*<\/details>\s*<p>still outer<\/p>\s*<\/details>\s*<p>after<\/p>/);
  assert.doesNotMatch(out, /&lt;/);
});

test('M5.3: a tag nested in the same tag closes at its own pair', () => {
  const out = html('<b>a <b>b</b> c</b> d');
  assert.match(out, /<b>a <b>b<\/b> c<\/b> d/);
  assert.doesNotMatch(out, /&lt;/);
});

test('M5.3: a summary keeps a comparison written with < and >', () => {
  const out = html('<details>\n<summary>If a < b > c</summary>\n\nx\n\n</details>');
  assert.match(out, /<summary[^>]*>If a &lt; b &gt; c<\/summary>/);
});
