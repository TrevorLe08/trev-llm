import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UI_FORMAT, UI_PROMPT, UI_PROMPT_LAZY, UI_TYPES, uiFormatTool } from '../../src/chat/ui-blocks.ts';

test('a local model gets the ui block shapes by type from ui_format; the whole format stays as it was', async () => {
  assert.equal(Object.keys(UI_TYPES).length, 16);
  assert.ok(UI_PROMPT.endsWith(UI_FORMAT)); // cloud models and Studio keep the same text
  assert.ok(UI_PROMPT_LAZY.length < UI_PROMPT.length / 3);
  assert.match(UI_PROMPT_LAZY, /call ui_format once with the types it will use \(stats, chart, table,/);
  const [, tool] = uiFormatTool();
  const r = await tool.run({ types: ['chart', 'tabs', 'nope'] }, new AbortController().signal);
  assert.equal(r.ok, true);
  assert.match(r.text, /^Every block may have "title"/);
  assert.match(r.text, /\n- chart: \{"type":"chart"/);
  assert.doesNotMatch(r.text, /- stats:/); // only what was asked for
  assert.match(r.text, /Strict JSON[\s\S]*Maths is always LaTeX[\s\S]*call ui_format for those types too/);
  assert.equal((await tool.run({ types: [] }, new AbortController().signal)).ok, false);
  // asked again in the same reply: only what it has not given yet, and a push to write the block
  const again = await tool.run({ types: ['chart'] }, new AbortController().signal);
  assert.match(again.text, /^The shape of chart is in an earlier ui_format result of this reply\. Write the ```ui block now/);
  const more = await tool.run({ types: ['chart', 'table'] }, new AbortController().signal);
  assert.match(more.text, /\n- table: \{"type":"table"/);
  assert.doesNotMatch(more.text, /- chart:/);
  assert.match(more.text, /Now write the ```ui block in your answer\.$/);
  assert.match((await uiFormatTool()[1].run({ types: ['chart'] }, new AbortController().signal)).text, /- chart:/); // a new reply starts afresh
});
