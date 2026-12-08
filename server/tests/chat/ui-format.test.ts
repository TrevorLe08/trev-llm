import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UI_FORMAT, UI_PROMPT, UI_PROMPT_LAZY, UI_TYPES, uiFormatTool } from '../../src/chat/ui-blocks.ts';

test('a local model gets the ui block shapes by type from ui_format; the whole format stays as it was', async () => {
  assert.equal(Object.keys(UI_TYPES).length, 16);
  assert.ok(UI_PROMPT.endsWith(UI_FORMAT)); // cloud models and Studio keep the same text
  assert.ok(UI_PROMPT_LAZY.length < UI_PROMPT.length / 3);
  assert.match(UI_PROMPT_LAZY, /call ui_format with the types it will use \(stats, chart, table,/);
  const [, tool] = uiFormatTool();
  const r = await tool.run({ types: ['chart', 'tabs', 'nope'] }, new AbortController().signal);
  assert.equal(r.ok, true);
  assert.match(r.text, /^Every block may have "title"/);
  assert.match(r.text, /\n- chart: \{"type":"chart"/);
  assert.doesNotMatch(r.text, /- stats:/); // only what was asked for
  assert.match(r.text, /Strict JSON[\s\S]*Maths is always LaTeX[\s\S]*call ui_format for those types too/);
  assert.equal((await tool.run({ types: [] }, new AbortController().signal)).ok, false);
});
