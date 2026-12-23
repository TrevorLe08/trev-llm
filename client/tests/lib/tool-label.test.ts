import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flattenBrowserCalls, hasBrowserCall, lastShotOf, latestTodo, lineDiff, promptStart, splitLiveSteps, stepText, stepsSummary, todoOf, toolAction, toolNotifyBody } from '../../src/lib/tool-label.ts';
import { toolParts } from '../../src/lib/tool-view.ts';
import type { Round, ToolCall } from '../../src/types.ts';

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
  // a replaced file or note: the counts the server measured against the old text
  assert.deepEqual(toolAction(call('ws_write', { path: 'b.txt', content: '1\n2\n' }, 'done', 'Replaced b.txt (+3 −7 lines)')), { kind: 'edit', verb: 'Wrote', target: 'b.txt', file: true, add: 3, del: 7 });
  assert.deepEqual([toolAction(call('nb_note', { name: 'N', content: 'x' }, 'done', 'Replaced the text of the note "N" in B (+1 −4 lines).'))].map((a) => [a.add, a.del]), [[1, 4]]);
  // one section of a Trev file: its name in the verb, so the file keeps its icon
  assert.deepEqual(toolAction(call('project_edit_file', { path: 'deck.pptx', section: 'Planets', content: '- a\n- b' })), { kind: 'edit', verb: 'Edited "Planets" in', target: 'deck.pptx', file: true, add: 2 });
  assert.deepEqual(toolAction(call('project_replace', { path: 'p.html', old_str: 'Chartt', new_str: 'Chart' })), { kind: 'edit', verb: 'Edited', target: 'p.html', file: true, add: 1, del: 1 });
  assert.deepEqual(toolAction(call('source_clip', { name: 'slides.pdf', page: 4, box: [0, 0, 500, 1000] })), { kind: 'read', verb: 'Clipped', target: 'slides.pdf p.4', file: true });
  assert.deepEqual(toolAction(call('source_clip', { name: 'diagram.png' })), { kind: 'read', verb: 'Clipped', target: 'diagram.png', file: true });
  assert.equal(toolAction(call('ws_search', { query: 'KEY' })).target, '"KEY"');
  assert.equal(toolAction(call('mcp__github__get_issue', {})).verb, 'github › get_issue');
  // a command left running, and the web
  assert.deepEqual([call('run_command', { command: 'npm run dev', background: true }), call('command_stop', { id: 'bg1' })].map((c) => toolAction(c).verb), ['Started', 'Stopped']);
  assert.deepEqual(toolAction(call('web_fetch', { url: 'https://e.com/a' })), { kind: 'read', verb: 'Read page', target: 'https://e.com/a', noun: 'page' });
  assert.equal(stepsSummary([call('web_fetch', { url: 'https://e.com/a' }), call('web_search', { query: 'x' })]).text, 'Read a web page, searched once');
  // a subagent is not a search, and its follow-up is the same subagent
  const job = (id: string, sub: string) => ({ ...call('sub_agent', { task: 't' }), id, sub: { id: sub, model: 'm', steps: [] } });
  assert.equal(stepsSummary([job('1', 'a'), job('2', 'b'), job('3', 'a'), call('sub_agent_close', { ids: ['b'] })]).text, 'Asked 2 subagents');
  assert.equal(toolAction({ ...call('ws_read', {}), args: '{broken' }).target, '');
  assert.deepEqual(toolAction(call('nb_note_edit', { note: 'Plan', old_str: 'a', new_str: 'a\nb' })), { kind: 'edit', verb: 'Edited note', target: 'Plan', noun: 'note', add: 1, del: 0 });
  assert.equal(toolAction(call('nb_tick', { sources: ['x.pdf', 'y.pdf'], ticked: false })).target, 'x.pdf, y.pdf');
  // web pages by url, one or several (no folder needed), or a file of the folder
  assert.equal(toolAction(call('nb_add_source', { notebook: 'B', urls: ['https://a.org/1', 'https://b.org/2'] })).target, '2 web pages');
  assert.equal(toolAction(call('nb_add_source', { notebook: 'B', url: 'https://a.org/1' })).target, 'https://a.org/1');
  assert.equal(toolAction(call('nb_add_source', { notebook: 'B', path: 'c.pdf' })).target, 'c.pdf');
  assert.equal(toolAction(call('nb_find_sources', { notebook: 'B', query: 'cache' })).target, 'B: "cache"');
  // a picture: the name it was saved under once known, "Edited picture" when it started from another
  assert.deepEqual(toolAction({ ...call('image_create', { prompt: 'fox', name: 'fox.jpg' }), file: { id: 'a', path: 'fox.png' } }), { kind: 'edit', verb: 'Drew', target: 'fox.png', file: true, noun: 'picture' });
  assert.equal(promptStart(call('image_create', { prompt: 'an old woman '.repeat(20) })).length, 61); // a long prompt does not fill the approval card
  assert.deepEqual([toolAction(call('image_create', { prompt: 'blue', name: 'fox2.png', from: ['fox.png'] }, 'running'))].map((a) => [a.verb, a.target]), [['Editing a picture', '']]);
  // loading a tool is not reading a file, and pictures are counted as they stand
  const fox = { ...call('image_create', { prompt: 'fox' }), file: { id: 'a', path: 'fox.png' } };
  assert.equal(stepsSummary([call('tool_schema', { tools: ['image_create'] }), fox, call('image_create', { prompt: 'x' }, 'running'), call('image_create', { prompt: 'y' }, 'pending')]).text, 'Made a picture, drawing 2 pictures');
  assert.deepEqual(toolParts(call('image_create', { prompt: 'a fox', name: 'fox.png' }, 'running')), [{ lang: 'text', text: 'a fox', plain: true }]);
});

test('stepText: a ui block written between tool calls reads as its plain words', () => {
  assert.equal(stepText('```ui\n{\n  "type": "text",\n  "text": "Đang vẽ cho mày con mèo."\n}\n```\n'), 'Đang vẽ cho mày con mèo.');
  assert.equal(stepText('Let me look.\n\n```ui\n{"type":"chart","data":[1]}\n```'), 'Let me look.');
  assert.equal(stepText('```ui\n{broken\n```'), '');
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
  // an agent on the notebooks: chats and notes are named as such, not as files
  const nb = stepsSummary([call('nb_overview', {}), call('nb_chat', { chat: 'a1' }), call('nb_chat', { chat: 'b2' }), call('nb_read', { source: 'x.pdf' }), call('nb_note', { name: 'Plan', content: 'a\nb' })]);
  assert.equal(nb.text, 'Read a file, read 2 chats, looked over the notebooks, wrote a note');
  assert.equal(nb.add, 2);
  // an agent on the app itself
  const app = stepsSummary([call('app_overview', {}), call('app_help', { guide: 'mcp' }), call('app_set_icon', { kind: 'trev', name: 'C++', icon: '🧠' })]);
  assert.equal(app.text, 'Read a help guide, looked over the app, used a tool');
  assert.equal(stepsSummary([call('todo_write', { items: [] }), call('ask_user', { questions: [{ question: 'How many?' }] })]).text, 'Planned, asked you');
  assert.equal(toolAction(call('ask_user', { questions: [{ question: 'How many?' }] })).target, 'How many?');
  assert.equal(toolAction(call('app_set_icon', { kind: 'trev', name: 'C++', icon: '🧠' })).target, 'C++ to 🧠');
});

test('toolAction: the browser steps name what was clicked and typed in', () => {
  assert.deepEqual(toolAction(call('browser_open', { url: 'http://localhost:5173/' })), { kind: 'read', verb: 'Opened page', target: 'http://localhost:5173/', noun: 'page' });
  assert.deepEqual(toolAction(call('browser_click', { ref: 3 }, 'done', 'Clicked "Save".\n\nApp · http://localhost:5173/')), { kind: 'other', verb: 'Clicked', target: 'Save' });
  assert.deepEqual(toolAction(call('browser_click', { ref: 3 }, 'running')), { kind: 'other', verb: 'Clicked', target: '[3]' });
  assert.deepEqual(toolAction(call('browser_type', { ref: 1, text: 'Trev' }, 'done', 'Typed in "Name".\n\nApp')), { kind: 'other', verb: 'Typed "Trev" in', target: 'Name' });
});

test('toolAction: a read names its lines, a browser step its own description', () => {
  assert.equal(toolAction(call('ws_read', { path: 'package.json' }, 'done', '1: {\n29: }\n[lines 1-29 of 29]')).lines, '#L1-29');
  assert.equal(toolAction(call('ws_read', { path: 'a.ts', from: 40 }, 'done', '40: x\n[lines 40-40 of 90: call ws_read with from 41 for more]')).lines, '#L40');
  assert.equal(toolAction(call('ws_read', { path: 'a.ts' }, 'running')).lines, undefined);
  assert.deepEqual(toolAction(call('browser_press', { keys: 'w', hold_ms: 800, description: 'Walk forward' }, 'running')), { kind: 'other', noun: undefined, verb: 'Using browser ·', target: 'Walk forward' });
  assert.equal(toolAction(call('browser_open', { url: 'http://localhost:5173/', description: 'Load the home page' })).verb, 'Browser ·');
  assert.deepEqual([toolAction(call('browser_press', { keys: 'Escape' })), toolAction(call('browser_scroll', {}, 'done', 'Scrolled down 600 px.\n\nApp'))].map((x) => `${x.verb} ${x.target}`), ['Pressed Escape', 'Scrolled down 600 px']);
});

test('toolAction: a click at a point and a drag', () => {
  assert.equal(`${toolAction(call('browser_click', { x: 10, y: 20 }, 'running')).verb} ${toolAction(call('browser_click', { x: 10, y: 20 }, 'running')).target}`, 'Clicked at 10, 20');
  assert.equal(toolAction(call('browser_drag', { x: 1, y: 2, dx: 120, dy: 0 }, 'done', 'Dragged from 1, 2 by 120, 0.\n\nApp')).target, 'from 1, 2 by 120, 0');
  assert.equal(toolAction(call('browser_drag', { ref: 4, dx: -5, dy: 0 }, 'running')).target, 'by -5, 0');
});

test('splitLiveSteps: splits work segments at intermediate progress notes and preserves chronological order', () => {
  const c1 = call('ws_read', { path: 'a.ts' });
  const c2 = call('ws_edit', { path: 'a.ts', old_str: 'x', new_str: 'y' });
  const c3 = call('run_command', { command: 'npm test' }, 'running');
  const rounds: Round[] = [
    { content: 'Checking the config first.', reasoning: 'think 1', thinkMs: 1200, calls: [c1] },
    { content: '', reasoning: 'think 2', thinkMs: 800, calls: [c2] },
    { content: 'Running tests now.', reasoning: 'think 3', thinkMs: 500, calls: [c3], said: ['hurry up'] },
  ];

  const segs = splitLiveSteps(rounds, true);
  assert.equal(segs.length, 7);
  assert.deepEqual(
    segs.map((s) => (s.kind !== 'work' ? [s.kind, s.text] : ['work', s.items.map((it) => it.kind), s.calls.map((c) => c.name)])),
    [
      ['work', ['think'], []],
      ['note', 'Checking the config first.'],
      ['work', ['call', 'think', 'call'], ['ws_read', 'ws_edit']],
      ['said', 'hurry up'], // what the user said stands outside the folded steps
      ['work', ['think'], []],
      ['note', 'Running tests now.'],
      ['work', ['call'], ['run_command']],
    ],
  );
});

test('splitLiveSteps: omits leading empty work segment, omits think when perRound is false, and ignores empty ui blocks', () => {
  const c1 = call('ws_list', {});
  const c2 = call('ws_read', { path: 'b.ts' });
  const rounds: Round[] = [
    { content: 'Starting.', reasoning: 'hidden think', calls: [c1] },
    { content: '```ui\n{broken\n```', reasoning: 'more think', calls: [c2] },
    { content: '   ', calls: [] },
  ];

  const segs = splitLiveSteps(rounds, false);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].kind, 'note');
  assert.equal(segs[0].kind === 'note' ? segs[0].text : '', 'Starting.');
  assert.equal(segs[1].kind, 'work');
  assert.deepEqual(
    segs[1].kind === 'work' ? segs[1].items.map((it) => it.kind) : [],
    ['call', 'call'],
  );
});

test('todoOf: the checklist a todo_write call is kept with, new and old shapes; latestTodo skips a move not resolved yet', () => {
  const list = call('todo_write', { todos: [{ text: 'Look', status: 'completed' }, { text: 'Fix', status: 'in_progress' }, { text: 'Test' }] });
  assert.deepEqual(todoOf(list)?.map((i) => i.status), ['completed', 'in_progress', 'pending']);
  assert.deepEqual(todoOf(call('todo_write', { items: [{ text: 'Old', done: true }] })), [{ text: 'Old', status: 'completed' }]);
  assert.equal(todoOf(call('todo_write', { advance: true }, 'running')), null);
  assert.equal(todoOf(call('todo_write', { todos: [{ text: 'x' }] }, 'error')), null);
  assert.equal(latestTodo([list, call('todo_write', { advance: true }, 'running')])?.length, 3);
  assert.deepEqual(toolAction(list), { kind: 'plan', verb: 'Updated the plan', target: '1/3 steps' });
  assert.deepEqual(todoOf(call('todo_write', { todos: [{ text: 'Build', status: 'waiting', note: 'bg1' }] })), [{ text: 'Build', status: 'waiting', note: 'bg1' }]);
  const withCancel = call('todo_write', {
    todos: [
      { text: 'Look', status: 'completed' },
      { text: 'Deploy', status: 'cancelled', note: 'User cancelled' },
    ],
  });
  assert.deepEqual(todoOf(withCancel), [
    { text: 'Look', status: 'completed' },
    { text: 'Deploy', status: 'cancelled', note: 'User cancelled' },
  ]);
  assert.deepEqual(toolAction(withCancel), { kind: 'plan', verb: 'Updated the plan', target: '1/2 steps (1 cancelled)' });
});

test('toolAction and stepsSummary: sub_agent_wait', () => {
  assert.deepEqual(toolAction(call('sub_agent_wait', {}, 'running')), { kind: 'other', verb: 'Waiting for subagents', target: '' });
  assert.deepEqual(toolAction(call('sub_agent_wait', {}, 'done')), { kind: 'other', verb: 'Waited for subagents', target: '' });
  assert.equal(stepsSummary([call('sub_agent', { task: 'check' }, 'done'), call('sub_agent_wait', {}, 'done')]).text, 'Asked a subagent');
});

test('toolNotifyBody: formats commands and tools cleanly without raw JSON', () => {
  assert.equal(
    toolNotifyBody(call('run_command', { command: 'node -v; npm -v', description: 'Check Node.js and npm versions' }, 'pending')),
    'Check Node.js and npm versions: node -v; npm -v',
  );
  assert.equal(toolNotifyBody(call('run_command', { command: 'npm test' }, 'pending')), 'npm test');
  assert.equal(toolNotifyBody(call('ws_edit', { path: 'src/app.ts', old_str: 'a', new_str: 'b' }, 'pending')), 'Edited src/app.ts');
  assert.equal(toolNotifyBody(call('mcp__exa__web_search_exa', { query: 'test' }, 'pending')), 'exa › web_search_exa');
  assert.equal(
    toolNotifyBody(call('app_smoke_run', { command: './game.exe --smoke-test', description: 'Smoke test game' }, 'pending')),
    'Smoke test game: ./game.exe --smoke-test',
  );
  assert.equal(toolNotifyBody(call('app_smoke_run', {}, 'pending')), 'Smoke-test program');
});

test('toolAction: app_smoke_run', () => {
  assert.deepEqual(toolAction(call('app_smoke_run', { command: './game.exe --smoke-test' })), {
    kind: 'run',
    verb: 'Smoke-tested',
    target: './game.exe --smoke-test',
  });
});

test('toolAction: command_remove and sub_agent_close cleanup labels', () => {
  assert.deepEqual(toolAction(call('command_remove', { id: 'bg1' })), { kind: 'other', verb: 'Removed command', target: 'bg1' });
  assert.deepEqual(toolAction(call('command_remove', { cleanup: 'failed' })), { kind: 'other', verb: 'Removed command', target: 'failed commands' });
  assert.deepEqual(toolAction(call('sub_agent_close', { cleanup: 'failed' })), { kind: 'other', verb: 'Closed subagents', target: 'failed subagents' });
});

test('toolAction: exit_plan_mode and enter_plan_mode labels', () => {
  assert.deepEqual(toolAction(call('exit_plan_mode', { plan: '1. Edit a.ts' })), {
    kind: 'plan',
    verb: 'Exited plan mode',
    target: '',
  });
  assert.deepEqual(toolAction(call('enter_plan_mode', { reason: 'Build failed twice' })), {
    kind: 'plan',
    verb: 'Returned to planner',
    target: '',
  });
  assert.equal(stepsSummary([call('exit_plan_mode', { plan: 'p' })]).text, 'Planned');
  assert.equal(stepsSummary([call('enter_plan_mode', { reason: 'r' })]).text, 'Planned');
});

test('toolAction: ws_edit multi-edit line diff aggregation, ws_delete, and ws_move', () => {
  assert.deepEqual(
    toolAction(
      call('ws_edit', {
        path: 'src/a.ts',
        edits: [
          { old_str: 'a\nb', new_str: 'a\nb\nc' },
          { old_str: 'x\ny', new_str: 'x' },
        ],
      }),
    ),
    { kind: 'edit', verb: 'Edited', target: 'src/a.ts', file: true, add: 1, del: 1 },
  );
  assert.deepEqual(toolAction(call('ws_delete', { path: 'old.ts' })), {
    kind: 'edit',
    verb: 'Deleted',
    target: 'old.ts',
    file: true,
  });
  assert.deepEqual(toolAction(call('ws_move', { from: 'a.ts', to: 'dir/b.ts' })), {
    kind: 'edit',
    verb: 'Moved',
    target: 'a.ts → dir/b.ts',
    file: true,
  });
});

test('browser subagent labels, flattened BrowserView steps, and shot lookup', () => {
  const b1: ToolCall = { id: 'b1', name: 'browser_open', args: JSON.stringify({ url: 'http://localhost:5173/' }), status: 'done', shot: 'shot1.jpg' };
  const b2: ToolCall = { id: 'b2', name: 'browser_click', args: JSON.stringify({ ref: 2 }), status: 'running', note: 'Clicking Play' };
  const subCall: ToolCall = {
    id: 'sub1',
    name: 'sub_agent',
    args: JSON.stringify({ role: 'UI Tester', mode: 'browser', task: 'Check app' }),
    status: 'running',
    sub: { id: 'abc', model: 'vision-m', mode: 'browser', steps: [b1, b2] },
  };
  assert.deepEqual(toolAction(subCall), { kind: 'other', verb: 'Browser subagent', target: 'UI Tester' });
  assert.equal(hasBrowserCall(subCall), true);
  assert.deepEqual(flattenBrowserCalls([subCall]).map((c) => c.id), ['b1', 'b2']);
  assert.equal(lastShotOf([subCall]), 'shot1.jpg');
});
