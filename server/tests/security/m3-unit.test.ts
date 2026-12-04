import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-m3-unit-'));
const work = mkdtempSync(path.join(tmpdir(), 'webgenai-m3-work-'));
mkdirSync(path.join(work, 'src'), { recursive: true });
writeFileSync(path.join(work, 'src', 'a.ts'), 'export const a = 1;\n');
process.env.DATA_DIR = dataDir;

const { DATA_DIR, db, run } = await import('../../src/core/db.ts');
const { emit, endJob, MAX_EVENTS, startJob } = await import('../../src/core/jobs.ts');
const { PLAN_KEY } = await import('../../src/tools/index.ts');
const { webTools, searchResults } = await import('../../src/agent/web.ts');
const { dropOldResults, editText, walk } = await import('../../src/agent/tools.ts');
const { browserTools } = await import('../../src/agent/browser.ts');
const { jobsIn, startBackground, stopBackground, watchBackground } = await import('../../src/agent/background.ts');
const { dropSnapshots, gitDir, markEnd, snapshot } = await import('../../src/agent/snapshot.ts');
const { notebookAgentTools } = await import('../../src/agent/notebooks.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

test('M3.1: web_search honors dynamic () => all mode and searchResults skips malformed URLs', () => {
  let mode: 'ask' | 'edits' | 'all' = 'ask';
  const tools = Object.fromEntries(webTools(() => mode));
  assert.equal(tools.web_search.approvalKey({ query: 'test' }), 'agent:web:search');
  assert.equal(tools.web_fetch.approvalKey({ url: 'https://example.com' }), 'agent:web:example.com');
  mode = 'all';
  assert.equal(tools.web_search.approvalKey({ query: 'test' }), null);
  assert.equal(tools.web_fetch.approvalKey({ url: 'https://example.com' }), null);

  const html =
    '<a class="result__a" href="http://[invalid-host">Broken</a>' +
    '<a class="result__a" href="https://example.org/docs">Valid Docs</a>';
  assert.deepEqual(searchResults(html), [{ title: 'Valid Docs', url: 'https://example.org/docs', snippet: '' }]);
});

test('M3.2: editText loose match requires whole-line match ($), preserves CRLF, and dropOldResults(keep=0) drops all', () => {
  const code = 'function f() {\n  return compute();\n}\n';
  assert.throws(
    () => editText(code, '    return', '    return 0;', () => {}),
    /old_str was not found/,
  );

  let savedCrlf = '';
  const crlfText = '{\r\n  return\r\n}\r\n';
  editText(crlfText, 'return', 'return 42', (t) => (savedCrlf = t));
  assert.equal(savedCrlf, '{\r\n  return 42\r\n}\r\n');

  const big = 'x'.repeat(300_000);
  const msgs = [
    { role: 'user' as const, content: 'go' },
    { role: 'tool' as const, tool_call_id: '1', content: big },
    { role: 'tool' as const, tool_call_id: '2', content: big },
  ];
  assert.equal(dropOldResults(msgs, 10_000, 0), true);
  assert.ok(msgs.filter((m) => m.role === 'tool').every((m) => typeof m.content === 'string' && m.content.startsWith('(An older tool result')));

  assert.deepEqual(walk(work, work, 100), ['src/', 'src/a.ts']);
});

test('M3.4: jobs.ts isolates broken SSE viewers, caps buffered events, and closes viewers in endJob finally', () => {
  const job = startJob('m3-job-1', 'm3-conv-1');
  const dead = {
    writableEnded: false,
    destroyed: false,
    write() {
      throw new Error('socket closed');
    },
    end() {},
    on() {},
  } as unknown as import('express').Response;
  const chunks: string[] = [];
  let ended = false;
  const healthy = {
    writableEnded: false,
    destroyed: false,
    write(c: string) {
      chunks.push(c);
      return true;
    },
    end() {
      ended = true;
    },
    on() {},
  } as unknown as import('express').Response;

  job.viewers.add(dead);
  job.viewers.add(healthy);

  emit(job, 'start', { ok: true });
  assert.equal(job.viewers.has(dead), false);
  assert.equal(job.viewers.has(healthy), true);
  assert.equal(chunks.length, 1);

  for (let i = 0; i < MAX_EVENTS + 20; i++) emit(job, 'delta', { content: 'a' });
  assert.ok(job.events.length <= MAX_EVENTS);
  assert.ok(job.events[0].includes('event: start'));

  assert.throws(() => endJob(job, () => { throw new Error('done failed'); }), /done failed/);
  assert.equal(ended, true);
  assert.equal(job.viewers.size, 0);
});

test('M3.5: browser_open honors mustPlan even when approval mode is all', () => {
  const tools = Object.fromEntries(browserTools(work, () => 'all', true, () => false, 'm3-browser-plan'));
  assert.match(tools.browser_open.approvalKey({}) ?? '', new RegExp(`^${PLAN_KEY}agent:`));
});

test('M3.6: watchBackground fires immediately when output already matches until, and dropSnapshots blocks late markEnd', async () => {
  const id = startBackground(work, 'ready', process.execPath, ['-e', "console.log('SERVER_READY_M3'); setTimeout(() => {}, 2500);"], process.env);
  try {
    for (let i = 0; i < 100; i++) {
      if (jobsIn([work]).some((j) => j.id === id && j.out.includes('SERVER_READY_M3'))) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const fired = await Promise.race([
      new Promise<string>((resolve) => {
        watchBackground([work], id, /SERVER_READY_M3/, 60_000, (why) => resolve(why));
      }),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('watchBackground missed pre-existing until match')), 1000)),
    ]);
    assert.equal(fired, 'matched');
  } finally {
    await stopBackground([work], id).catch(() => undefined);
  }

  const cid = 'm3-drop-conv';
  dropSnapshots(cid);
  await snapshot(cid, work, 'r1');
  await markEnd(cid, work);
  assert.equal(existsSync(gitDir(cid)), false);
});

test('M3.7: agent/notebooks handles cyclic parent_id, escapes LIKE wildcards, survives bad studio JSON, and matches notes case-insensitively', async () => {
  const nbId = 'm3-nb-1';
  run('INSERT INTO notebooks (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', nbId, 'M3NB');

  // Cyclic parent_id must not hang branch() inside nb_overview
  const chatId = '100ab-chat';
  run('INSERT INTO conversations (id, title, notebook_id, leaf_id, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)', chatId, 'Cycle', nbId, 'msg-a');
  run('INSERT INTO messages (id, conversation_id, parent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, 1)', 'msg-a', chatId, 'msg-b', 'user', 'q1');
  run('INSERT INTO messages (id, conversation_id, parent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, 2)', 'msg-b', chatId, 'msg-a', 'assistant', 'a1');

  // Corrupt JSON in studio_outputs
  run(
    'INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)',
    'm3-studio-bad', nbId, 'report', 'BadStudio', 'done', 'p', 'm', '{not json',
  );

  const tools = Object.fromEntries(
    notebookAgentTools({
      dir: work,
      approval: 'all',
      mustPlan: false,
      conversationId: 'm3-agent-conv',
      who: () => {
        throw new Error('not needed');
      },
      ui: false,
      write: true,
    }),
  );

  const sig = new AbortController().signal;

  const overview = await tools.nb_overview.run({}, sig);
  assert.equal(overview.ok, true);
  assert.match(overview.text, /Cycle/);

  // LIKE wildcard '%' must NOT match '100ab-chat'
  const badChat = await tools.nb_read.run({ chat: '100%' }, sig);
  assert.equal(badChat.ok, false);
  const okChat = await tools.nb_read.run({ chat: '100ab' }, sig);
  assert.equal(okChat.ok, true);

  // Bad JSON studio output should not crash readStudio
  const badStudio = await tools.nb_read.run({ notebook: 'M3NB', item: 'BadStudio' }, sig);
  assert.equal(badStudio.ok, true);
  assert.match(badStudio.text, /\{not json/);

  // Case-insensitive nb_note update + unique rapid backup files
  const c1 = await tools.nb_note.run({ notebook: 'M3NB', name: 'Study Plan', content: 'v1' }, sig);
  assert.equal(c1.ok, true);
  const c2 = await tools.nb_note.run({ notebook: 'M3NB', name: 'study plan', content: 'v2', replace: true }, sig);
  assert.equal(c2.ok, true);
  const c3 = await tools.nb_note.run({ notebook: 'M3NB', name: 'STUDY PLAN', content: 'v3', replace: true }, sig);
  assert.equal(c3.ok, true);
  assert.match(c3.text, /Replaced the text of the note "Study Plan"/);
  const histRoot = path.join(DATA_DIR, 'note-history');
  const noteDirs = readdirSync(histRoot);
  assert.equal(noteDirs.length, 1);
  assert.equal(readdirSync(path.join(histRoot, noteDirs[0])).length, 2);
});
