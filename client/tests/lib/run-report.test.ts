import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runReport } from '../../src/lib/run-report.ts';
import type { ConvView, ToolCall } from '../../src/types.ts';

const call = (name: string, args: object, status: ToolCall['status'] = 'done', result = ''): ToolCall => ({ id: name, name, args: JSON.stringify(args), status, result });

test('a run report lists each task, its steps one per line, its plan, its answer and the files changed', () => {
  const view = {
    conversation: { id: 'c', title: 'Fix the parser', agent_dir: 'D:/work/app' },
    messages: [
      { id: 'u', role: 'user', content: 'Fix the parser\nand test it', steps: null, stats: null, model: null },
      {
        id: 'a',
        role: 'assistant',
        content: 'Fixed: an empty line ended the file.',
        model: 'small',
        stats: { totalMs: 65_000, completionTokens: 1200 },
        steps: [
          { content: '', calls: [call('todo_write', { todos: [{ text: 'Fix it', status: 'completed' }, { text: 'Test it', status: 'in_progress' }] })] },
          { content: '', calls: [call('ws_edit', { path: 'src/parse.ts', old_str: 'a', new_str: 'b\nc' }), call('run_command', { command: 'npm test' }, 'error', 'exit code 1\nmore')] },
          { content: '', calls: [call('run_command', { command: 'rm -rf dist' }, 'denied')] },
        ],
      },
    ],
  } as unknown as ConvView;
  const md = runReport(view, [{ path: 'src/parse.ts', status: 'M', add: 2, del: 1 }, { path: 'logo.png', status: 'A' }], new Date('2026-12-08T10:30:00Z'));
  assert.match(md, /^# Fix the parser\n\nFolder: `D:\/work\/app` · Exported 2026-12-08 10:30\n\n## Task 1\n\n> Fix the parser\n> and test it\n/);
  assert.match(md, /\*small · \S.* · 1,200 out\*/); // model, time taken, tokens
  assert.match(md, /\*\*Steps\*\* \(3\)\n\n1\. ✓ Edited `src\/parse\.ts` \(\+2 −1\)\n2\. ✗ Ran `npm test` — exit code 1\n3\. ⊘ Ran `rm -rf dist` — denied\n/);
  assert.match(md, /\*\*Plan\*\*\n\n- \[x\] Fix it\n- \[ \] Test it\n/);
  assert.match(md, /\*\*Answer\*\*\n\nFixed: an empty line ended the file\.\n/);
  assert.match(md, /\| `src\/parse\.ts` \| changed \| \+2 −1 \|\n\| `logo\.png` \| added \| binary \|/);
});
