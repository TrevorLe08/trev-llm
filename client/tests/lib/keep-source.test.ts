import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepSource } from '../../src/lib/keep-source.ts';

// as the AI wrote it: no blank line under headings, a table without padding, a word with underscores
const SRC = '# Plan\n### 1. Goals\n- learn\n- ask\n\n| Tool | Use |\n|---|---|\n| Softr | UI |\n\nSee a_b_c.\n';
// as the editor writes the same text
const NORM = '# Plan\n\n### 1. Goals\n\n- learn\n- ask\n\n| Tool  | Use |\n| ----- | --- |\n| Softr | UI  |\n\nSee a\\_b\\_c.';

test('keepSource: no change gives back the text as written', () => {
  assert.equal(keepSource(SRC, NORM, NORM), SRC);
});

test('keepSource: one changed block is the editor\'s; the others and their spacing stay as written', () => {
  const edited = NORM.replace('- ask', '- ask questions');
  assert.equal(keepSource(SRC, NORM, edited), SRC.replace('- ask', '- ask questions'));
});

test('keepSource: a block added or removed; a block split by the editor falls back to its writing', () => {
  const added = NORM.replace('\n\n| Tool', '\n\nNew paragraph.\n\n| Tool');
  assert.equal(keepSource(SRC, NORM, added), '# Plan\n### 1. Goals\n- learn\n- ask\n\nNew paragraph.\n\n| Tool | Use |\n|---|---|\n| Softr | UI |\n\nSee a_b_c.\n');
  const removed = NORM.replace('### 1. Goals\n\n', '');
  assert.equal(keepSource(SRC, NORM, removed), '# Plan\n\n- learn\n- ask\n\n| Tool | Use |\n|---|---|\n| Softr | UI |\n\nSee a_b_c.\n');
  assert.equal(keepSource('a\n\nb', 'a b', 'a b c'), 'a b c'); // blocks do not line up: the editor's text
});
