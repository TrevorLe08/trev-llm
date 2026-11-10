import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineDiff, stepsSummary, toolAction } from '../../src/lib/tool-label.ts';
import type { ToolCall } from '../../src/types.ts';

const call = (name: string, args: object, status: ToolCall['status'] = 'done', result?: string) => ({ id: name, name, args: JSON.stringify(args), status, result }) as ToolCall;

test('lineDiff: counts only the lines that changed, not those kept around them', () => {
  assert.deepEqual(lineDiff('int main() {', '// entry\nint main() {'), { add: 1, del: 0 });
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc'), { add: 1, del: 1 });
  assert.deepEqual(lineDiff('x\ny', ''), { add: 0, del: 2 });
});

test('toolAction: verbs, targets and line counts', () => {
  assert.deepEqual(toolAction(call('ws_edit', { path: 'a.md', old_str: 'x', new_str: 'y\nz' })), { kind: 'edit', verb: 'Edited', target: 'a.md', file: true, add: 2, del: 1 });
  assert.equal(toolAction(call('ws_write', { path: 'b.txt', content: '1\n2\n' }, 'done', 'Replaced b.txt')).verb, 'Wrote');
  assert.equal(toolAction(call('ws_write', { path: 'b.txt', content: '1\n2\n' }, 'done', 'Created b.txt')).add, 2);
  assert.equal(toolAction(call('ws_search', { query: 'KEY' })).target, '"KEY"');
  assert.equal(toolAction(call('mcp__github__get_issue', {})).verb, 'github › get_issue');
  assert.equal(toolAction({ ...call('ws_read', {}), args: '{broken' }).target, '');
});

test('stepsSummary: actions in words, failures, and the lines finished edits changed', () => {
  const s = stepsSummary([
    call('ws_read', { path: 'a' }),
    call('ws_read', { path: 'a', from: 100 }),
    call('ws_read', { path: 'b' }),
    call('ws_search', { query: 'q' }),
    call('ws_edit', { path: 'a', old_str: 'x', new_str: 'x\ny' }),
    call('ws_edit', { path: 'a', old_str: 'p', new_str: 'q' }, 'error'),
    call('run_command', { command: 'make' }),
    call('finish', { summary: 'ok' }),
  ]);
  assert.deepEqual(s, { text: 'Read 2 files, searched once, changed a file, ran a command, 1 failed', add: 1, del: 0 });
  assert.deepEqual(stepsSummary([]), { text: 'Worked', add: 0, del: 0 });
});
