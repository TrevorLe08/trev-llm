import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearMarks, codeBlock, divider, enter, inline, lineStyle, link, type Edit } from '../../src/lib/note-format.ts';

// The text after an edit, with [ ] around the selection it leaves.
const apply = (v: string, x: Edit) => {
  const out = v.slice(0, x.from) + x.insert + v.slice(x.to);
  return `${out.slice(0, x.select[0])}[${out.slice(x.select[0], x.select[1])}]${out.slice(x.select[1])}`;
};
// v with the outermost [ ] marking the selection: runs fn on it.
const run = (marked: string, fn: (v: string, s: number, e: number) => Edit | null) => {
  const s = marked.indexOf('[');
  const e = marked.lastIndexOf(']') - 1;
  const v = marked.slice(0, s) + marked.slice(s + 1, e + 1) + marked.slice(e + 2);
  const x = fn(v, s, e);
  return x ? apply(v, x) : null;
};
const bold = (v: string, s: number, e: number) => inline(v, s, e, '**');
const italic = (v: string, s: number, e: number) => inline(v, s, e, '*');
const code = (v: string, s: number, e: number) => inline(v, s, e, '`', 'code');

test('bold, italic and code toggle, keep edge spaces outside, and mark each line', () => {
  assert.equal(run('a [word] b', bold), 'a [**word**] b');
  assert.equal(run('a [**word**] b', bold), 'a [word] b'); // selected with its marks
  assert.equal(run('a **[word]** b', bold), 'a [word] b'); // marks just outside the selection
  assert.equal(run('a[ word ]b', bold), 'a[ **word** ]b'); // "**word **" would not be bold
  assert.equal(run('x[]y', bold), 'x**[text]**y');
  assert.equal(run('[one\n\ntwo]', bold), '[**one**\n\n**two**]');
  assert.equal(run('[**one**\n**two**]', bold), '[one\ntwo]');
  assert.equal(run('[**one**\ntwo]', bold), '[**one**\n**two**]'); // mixed: all bold
  assert.equal(run('[word]', italic), '[*word*]');
  assert.equal(run('[*word*]', italic), '[word]');
  assert.equal(run('[**word**]', italic), '[***word***]'); // bold is not italic
  assert.equal(run('**[word]**', italic), '**[*word*]**');
  assert.equal(run('***[word]***', bold), '*[word]*');
  assert.equal(run('[a`b]', code), '[`` a`b ``]'); // a backtick inside: a longer fence
  assert.equal(run('[`` a`b ``]', code), '[a`b]');
  assert.equal(run('[`x`]', code), '[x]');
});

test('lists, quotes and headings act on whole lines, skip blank ones and replace the other kind of list', () => {
  const bullet = (v: string, s: number, e: number) => lineStyle(v, s, e, 'bullet');
  const number = (v: string, s: number, e: number) => lineStyle(v, s, e, 'number');
  const quote = (v: string, s: number, e: number) => lineStyle(v, s, e, 'quote');
  assert.equal(run('o[ne\n\ntw]o', bullet), '[- one\n\n- two]');
  assert.equal(run('[- one\n\n- two]', bullet), '[one\n\ntwo]');
  assert.equal(run('[- one\ntwo]', bullet), '[- one\n- two]'); // mixed: all get it
  assert.equal(run('[1. one\n2. two]', bullet), '[- one\n- two]');
  assert.equal(run('[a\n\nb\nc]', number), '[1. a\n\n2. b\n3. c]');
  assert.equal(run('[- a\n- b]', number), '[1. a\n2. b]');
  assert.equal(run('[1. a\n2) b]', number), '[a\nb]');
  assert.equal(run('  [- a]', bullet), '[  a]'); // the indent stays
  assert.equal(run('[a\n\nb]', quote), '[> a\n>\n> b]'); // one quote across the blank line
  assert.equal(run('[> a\n>\n> b]', quote), '[a\n\nb]');
  assert.equal(run('[]', bullet), '- []');
  assert.equal(run('x\n[]\ny', number), 'x\n1. []\ny');
  const h = (level: number) => (v: string, s: number, e: number) => lineStyle(v, s, e, 'heading', level);
  assert.equal(run('[a\n\nb]', h(2)), '[## a\n\n## b]');
  assert.equal(run('[### a]', h(1)), '[# a]');
  assert.equal(run('[## a]', h(0)), '[a]');
  assert.equal(run('[# Title]', bullet), '[- Title]'); // a list replaces a heading…
  assert.equal(run('[- item]', h(2)), '[## item]'); // …and a heading a list item
  assert.equal(run('[> said]', h(1)), '[> # said]'); // a quote stays a quote
  assert.equal(run('one\n[two\n]three', bullet), 'one\n[- two]\nthree'); // a selection ending at a line start leaves that line
});

test('a code block fences the whole lines, longer than any backticks inside, and comes off again', () => {
  assert.equal(run('a[b\nc]d', codeBlock), '[```\nab\ncd\n```]');
  assert.equal(run('[```js\nx\n```]', codeBlock), '[x]');
  assert.equal(run('[use ``` here]', codeBlock), '[````\nuse ``` here\n````]');
  assert.equal(run('[]', codeBlock), '```\n[code]\n```');
});

test('a link takes the words as its text, or a selected address as its target', () => {
  assert.equal(run('[docs]', link), '[docs]([https://])');
  assert.equal(run('see [https://a.io/x]', link), 'see [[link text]](https://a.io/x)');
  assert.equal(run('[www.a.io]', link), '[[link text]](https://www.a.io)');
  assert.equal(run('[a [b]]', link), '[a \\[b\\]]([https://])');
  assert.equal(run('[]', link), '[link text]([https://])');
});

test('a divider goes on its own line after the caret line, with one blank line around it', () => {
  const d = (v: string, _s: number, e: number) => divider(v, e);
  assert.equal(run('ab[]c\nnext', d), 'abc\n\n---\n\n[]next');
  assert.equal(run('abc[]', d), 'abc\n\n---\n\n[]');
  assert.equal(run('a\n\n[]', d), 'a\n\n---\n\n[]');
  assert.equal(run('[]', d), '---\n\n[]');
  assert.equal(run('a[]\n\nb', d), 'a\n\n---\n\n[]b');
});

test('clear formatting takes off marks, not the * and _ inside words', () => {
  assert.equal(run('[# T\n> **bold** and *it* and `c` and [l](u) ~~s~~]', clearMarks), '[T\nbold and it and c and l s]');
  assert.equal(run('[my_var = a*b * c and _x_]', clearMarks), '[my_var = a*b * c and x]');
  assert.equal(run('[- one\n1. two]', clearMarks), '[one\ntwo]');
  assert.equal(run('[```\ncode\n```]', clearMarks), '[code]');
  assert.equal(run('keep\n## He[]ad\nkeep', clearMarks), 'keep\n[Head]\nkeep'); // no selection: the caret's line
});

test('Enter continues a list or a quote, counts on, and ends it on an empty item', () => {
  assert.equal(run('- one[]', enter), '- one\n- []');
  assert.equal(run('  * one[]', enter), '  * one\n  * []');
  assert.equal(run('9. nine[]', enter), '9. nine\n10. []');
  assert.equal(run('> said[]', enter), '> said\n> []');
  assert.equal(run('- one\n- []', enter), '- one\n[]');
  assert.equal(run('- on[]e', enter), '- on\n- []e');
  assert.equal(run('plain[]', enter), null);
  assert.equal(run('- [one]', enter), null); // a selection: an ordinary Enter
});
