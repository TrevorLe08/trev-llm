import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchHits, toolParts } from '../../src/lib/tool-view.ts';
import type { ToolCall } from '../../src/types.ts';

const call = (name: string, args: object, status: ToolCall['status'] = 'done', result?: string) => ({ id: name, name, args: JSON.stringify(args), status, result }) as ToolCall;

test('a read shows as the file from its line, without the numbers in the text', () => {
  const [p, ...rest] = toolParts(call('ws_read', { path: 'src/a.ts', from: 12 }, 'done', '12: const a = 1;\n13: \n14:   return a;\n[lines 12-14 of 90: call ws_read with from 15 for more]'));
  assert.deepEqual(p, { label: 'lines 12-14 of 90', lang: 'ts', text: 'const a = 1;\n\n  return a;', start: 12 });
  assert.equal(rest.length, 0);
  // a whole file needs no line above it
  assert.deepEqual(toolParts(call('ws_read', { path: 'a.ts' }, 'done', '1: x\n[lines 1-1 of 1]')), [{ lang: 'ts', text: 'x', start: 1 }]);
  // a result that is not numbered lines (an error) stays text
  assert.deepEqual(toolParts(call('ws_read', { path: 'x.bin' }, 'error', 'Binary file')).at(-1), { lang: 'text', text: 'Binary file', failed: true, plain: true });
});

test('an edit shows the lines it kept, removed and added, numbered once it ran', () => {
  const args = { path: 'a.cpp', old_str: 'int main() {\n  return 1;\n}', new_str: 'int main() {\n  puts("hi");\n  return 0;\n}' };
  const [done, ...rest] = toolParts(call('ws_edit', args, 'done', 'Edited a.cpp: line 7\n- int main() {'));
  assert.equal(rest.length, 0); // the result only repeats the lines
  assert.deepEqual([done.lang, done.marks, done.gutter], ['cpp', ' -++ ', ['7', '8', '8', '9', '10']]);
  assert.equal(done.text, 'int main() {\n  return 1;\n  puts("hi");\n  return 0;\n}');
  // waiting for approval: no line is known yet; a failed edit says why
  assert.deepEqual(toolParts(call('ws_edit', args, 'pending'))[0].gutter, ['', '−', '+', '+', '']);
  assert.equal(toolParts(call('ws_edit', args, 'error', 'old_str was not found'))[1].failed, true);
  assert.equal(toolParts(call('ws_edit', { path: 'a', old_str: 'x', new_str: '' }, 'pending'))[0].marks, '-'); // a line taken out, nothing put in
});

test('a command shows as the command and its output, a written file as its content, anything else as JSON', () => {
  const run = toolParts(call('run_command', { command: 'npm test' }, 'done', 'exit code: 0'));
  assert.deepEqual([run[0].text, run[1].text], ['npm test', 'exit code: 0']);
  assert.deepEqual([run[0].gutter, run[1].plain], [['$'], true]);
  assert.match(run[0].lang, /^(powershell|bash)$/);
  assert.deepEqual(toolParts(call('ws_write', { path: 'n.md', content: '# Hi\n' }, 'done', 'Created n.md'))[0], { lang: 'md', text: '# Hi', start: 1 });
  assert.deepEqual(toolParts(call('mcp__x__y', { q: 1 }, 'done', 'ok')), [
    { lang: 'json', text: '{\n  "q": 1\n}' },
    { lang: 'text', text: 'ok', failed: false, plain: true },
  ]);
});

test('a search shows the lines found under each file, and counts them', () => {
  const c = call('ws_search', { query: 'watch\\(', regex: true, path: 'src' }, 'done', 'src/a.ts:79: watch(job, res);\nsrc/a.ts:90: watch(x);\nsrc/b.ts:3: watch(y);');
  assert.deepEqual([searchHits(c)!.note, searchHits(c)!.where], ['3 matches in 2 files', ' · in src']);
  assert.deepEqual(toolParts(c), [
    { label: 'src/a.ts', lang: 'ts', text: 'watch(job, res);\nwatch(x);', gutter: ['79', '90'] },
    { label: 'src/b.ts', lang: 'ts', text: 'watch(y);', gutter: ['3'] },
  ]);
  assert.equal(searchHits(call('ws_search', { query: 'q' }, 'done', 'No matches.'))!.note, 'no matches');
  assert.equal(searchHits(call('source_search', { query: 'q' }, 'done', 'Passage 1 (p.3): …')), null); // written another way: shown as text
  assert.equal(searchHits(call('ws_read', { path: 'a' }, 'done', 'a:1: x')), null);
});

test('toolParts renders atomic multi-edit ws_edit diffs per edit', () => {
  const parts = toolParts(
    call(
      'ws_edit',
      {
        path: 'src/app.ts',
        edits: [
          { old_str: 'const a = 1;', new_str: 'const a = 2;' },
          { old_str: 'const b = 1;', new_str: 'const b = 3;' },
        ],
      },
      'done',
      'Edited src/app.ts: 2 edits (+0 −0 lines)',
    ),
  );
  assert.equal(parts.length, 2);
  assert.equal(parts[0].label, 'Edit 1/2');
  assert.equal(parts[0].lang, 'ts');
  assert.equal(parts[0].marks, '-+');
  assert.equal(parts[1].label, 'Edit 2/2');
  assert.equal(parts[1].marks, '-+');
});
