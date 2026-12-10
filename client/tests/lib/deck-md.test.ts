import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinDeck, moveItem, sanitizeSlideBody, splitDeck, titleOf } from '../../src/lib/deck-md.ts';

const MD = '# Deck\nTheme: ocean\n\n## One\n- a\nNote: n\n\n## Two\n```md\n## not a slide\n```\n## Three\n- c\n';

test('a deck splits into the cover and its slides; a ## in code stays in its slide; joined back as written', () => {
  const { head, parts } = splitDeck(MD);
  assert.equal(head, '# Deck\nTheme: ocean\n\n');
  assert.deepEqual(parts.map(titleOf), ['One', 'Two', 'Three']);
  assert.ok(parts[1].includes('## not a slide'));
  assert.equal(joinDeck(head, parts), '# Deck\nTheme: ocean\n\n## One\n- a\nNote: n\n\n## Two\n```md\n## not a slide\n```\n\n## Three\n- c\n');
});

test('a slide moved first keeps a blank line before the next', () => {
  const { head, parts } = splitDeck(MD);
  const md = joinDeck(head, moveItem(parts, 2, 0));
  assert.deepEqual(splitDeck(md).parts.map(titleOf), ['Three', 'One', 'Two']);
  assert.ok(md.includes('## Three\n- c\n\n## One'));
});

test('a cover edited without a trailing newline keeps the first slide separate', () => {
  const { parts } = splitDeck(MD);
  const md = joinDeck('# New Title', parts);
  assert.deepEqual(splitDeck(md).parts.map(titleOf), ['One', 'Two', 'Three']);
});

test('CRLF titles, CommonMark fences with info strings, and sanitizeSlideBody keep ## inside code blocks intact', () => {
  const crlf = '# Deck\r\n\r\n## Slide CRLF\r\n```python\r\n## keep me\r\n```\r\n## Next\r\n- x\r\n';
  const { parts } = splitDeck(crlf);
  assert.deepEqual(parts.map(titleOf), ['Slide CRLF', 'Next']);
  assert.equal(sanitizeSlideBody('## heading\n```py\n## comment\n```js\n## still inside\n```\n## outside\n'), '### heading\n```py\n## comment\n```js\n## still inside\n```\n### outside\n');
});
