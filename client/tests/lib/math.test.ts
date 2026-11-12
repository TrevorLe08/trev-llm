import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeMath, openUi } from '../../src/lib/math.ts';

test('openUi: the ```ui block a reply is still writing; not one closed, another language, or a fence inside its JSON', () => {
  assert.equal(openUi('Hi\n```ui\n{"type":"card","title":"A'), '{"type":"card","title":"A');
  assert.equal(openUi('```ui\n{"a":"x\n```cpp\nint y;'), '{"a":"x\n```cpp\nint y;'); // ```cpp does not close it
  assert.equal(openUi('```ui\n{"a":"x\n```cpp\nint y;\n```\nAfter'), null); // the bare ``` does
  assert.equal(openUi('```ui\n{"text":"a ```cpp b'), '{"text":"a ```cpp b'); // not at a line's start
  assert.equal(openUi('```python\nx = 1'), null);
  assert.equal(openUi('```uix\n{'), null);
  assert.equal(openUi('```ui'), '');
});

test('one-line $$..$$ and \\[..\\] become display blocks', () => {
  assert.equal(normalizeMath('ta có:\n$$\\int f$$\nsau'), 'ta có:\n\n$$\n\\int f\n$$\n\nsau');
  assert.equal(normalizeMath('\\[ a^2 \\]'), '\n$$\na^2\n$$\n');
  assert.equal(normalizeMath('  > $$x$$'), '  > \n  > $$\n  > x\n  > $$\n  > ');
});

test('multi-line $$ with content on the fence lines becomes a proper block', () => {
  const md = 'a)\n\n$$\\begin{aligned}\nx &= 1 \\\\\n&= 2\n\\end{aligned}$$\n\n---';
  assert.equal(normalizeMath(md), 'a)\n\n\n$$\n\\begin{aligned}\nx &= 1 \\\\\n&= 2\n\\end{aligned}\n$$\n\n\n---');
  // an already well-formed block stays a block
  assert.match(normalizeMath('$$\nx\n$$'), /^\n\$\$\nx\n\$\$\n$/);
  // two blocks don't merge into one
  assert.equal(normalizeMath('$$a$$\ntext\n$$b$$').match(/\$\$/g)?.length, 4);
  assert.match(normalizeMath('$$a$$\ntext\n$$b$$'), /\na\n\$\$\n\ntext\n/);
});

test('inline delimiters', () => {
  assert.equal(normalizeMath('a \\(x\\) b'), 'a $x$ b');
  assert.equal(normalizeMath('giữa câu \\[y\\] nhé'), 'giữa câu $$y$$ nhé');
});

test('pipes inside math do not split table cells', () => {
  assert.equal(normalizeMath('| $\\ln|x| + C$ | x |'), '| $\\ln\\vert x\\vert  + C$ | x |');
  assert.equal(normalizeMath('$\\|v\\|$'), '$\\|v\\|$'); // \| (norm) stays
});

test('code is left alone', () => {
  const md = '```bash\necho $A | grep $B\n```\nand `$x|y$`';
  assert.equal(normalizeMath(md), md);
  assert.equal(normalizeMath('```sh\n$$x$$'), '```sh\n$$x$$'); // unclosed fence while streaming
  // a ```ui block whose JSON holds a code fence inside a string stays whole; the maths after it is still fixed
  const ui = '```ui\n{"question": "Sai?\\n```cpp\\nif (x = 5) {}\\n```", "options": ["$|x|$"]}\n```\nthen \\(a|b\\)';
  assert.equal(normalizeMath(ui), '```ui\n{"question": "Sai?\\n```cpp\\nif (x = 5) {}\\n```", "options": ["$|x|$"]}\n```\nthen $a\\vert b$');
});
