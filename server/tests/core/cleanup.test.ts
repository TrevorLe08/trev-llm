import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(path.join(tmpdir(), 'webgenai-cleanup-'));
process.env.DATA_DIR = path.join(root, 'data');
process.env.TREV_CONFIG = path.join(root, 'config.json');
const { cleanUp, findJunk } = await import('../../src/core/cleanup.ts');
const { writeConfig, readConfig } = await import('../../src/core/config.ts');
const { db, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const old = Date.now() / 1000 - 3 * 24 * 3600;
const file = (p: string, aged = true) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, 'x'.repeat(10));
  if (aged) utimesSync(p, old, old);
};

test('clean up: stray uploads, history of deleted chats, old folders left by a move; what is used stays', () => {
  const data = process.env.DATA_DIR!;
  run("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c1', 't', 0, 0)");
  run("INSERT INTO attachments VALUES ('kept', 'a', 'text/plain', 1, '', ?)", Date.now());
  file(path.join(UPLOAD_DIR, 'kept'));
  file(path.join(UPLOAD_DIR, 'stray'));
  file(path.join(UPLOAD_DIR, 'just-now'), false); // maybe being uploaded
  file(path.join(data, 'agent-git', 'c1', 'HEAD'));
  file(path.join(data, 'agent-git', 'gone', 'HEAD'));
  const left = path.join(root, 'old data');
  file(path.join(left, 'app.db'));
  const notApp = path.join(root, 'something else');
  mkdirSync(notApp);
  writeConfig({ leftBehind: [left, notApp, data] }); // the folder in use is never listed

  const junk = Object.fromEntries(findJunk().map((j) => [j.key, j]));
  assert.equal(junk.uploads.count, 1);
  assert.equal(junk['agent-git'].count, 1);
  assert.equal(junk['left-behind'].count, 1);
  assert.match(junk['left-behind'].detail, /old data/);

  const r = cleanUp(['uploads', 'agent-git', 'left-behind', 'database', 'nonsense']);
  assert.deepEqual(r.failed, []);
  assert.ok(r.freed >= 30);
  assert.ok(!existsSync(path.join(UPLOAD_DIR, 'stray')) && !existsSync(path.join(data, 'agent-git', 'gone')) && !existsSync(left));
  assert.ok(existsSync(path.join(UPLOAD_DIR, 'kept')) && existsSync(path.join(UPLOAD_DIR, 'just-now')) && existsSync(path.join(data, 'agent-git', 'c1')) && existsSync(notApp));
  assert.deepEqual(readConfig().leftBehind, [notApp, data]);
});

test('clean up: persisted SQLite subagent history and web research results are optional, selectable, and cascade on parent delete', () => {
  run("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c-sub', 'chat', 0, 0)");
  run("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c-sub-del', 'del', 0, 0)");
  run("INSERT INTO subagent_sessions (chat_id, helper_id, data_json, updated_at) VALUES ('c-sub', 'h1', ?, 1)", JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], writeMode: false, scope: '', allowedScopes: [], usage: { prompt: 0, cached: 0, out: 0, usd: 0 } }));
  run("INSERT INTO subagent_sessions (chat_id, helper_id, data_json, updated_at) VALUES ('c-sub-del', 'h2', ?, 2)", JSON.stringify({ messages: [], writeMode: false, scope: '', allowedScopes: [], usage: { prompt: 0, cached: 0, out: 0, usd: 0 } }));

  run("INSERT INTO notebooks (id, name, created_at, updated_at) VALUES ('nb-1', 'nb', 0, 0)");
  run("INSERT INTO notebooks (id, name, created_at, updated_at) VALUES ('nb-del', 'del', 0, 0)");
  run("INSERT INTO web_research_jobs (notebook_id, status, job_json, updated_at) VALUES ('nb-1', 'done', ?, 1)", JSON.stringify({ id: 'w1', query: 'rag', kind: 'web', mode: 'fast', status: 'done', step: 3, steps: 3, label: 'Done', summary: 'ok', items: [], searched: [], notes: [] }));
  run("INSERT INTO web_research_jobs (notebook_id, status, job_json, updated_at) VALUES ('nb-del', 'done', ?, 2)", JSON.stringify({ id: 'w2', query: 'llm', kind: 'web', mode: 'fast', status: 'done', step: 3, steps: 3, label: 'Done', summary: 'ok', items: [], searched: [], notes: [] }));

  // Trigger cascades when parent conversation / notebook is deleted
  run("DELETE FROM conversations WHERE id = 'c-sub-del'");
  run("DELETE FROM notebooks WHERE id = 'nb-del'");

  const junk = Object.fromEntries(findJunk().map((j) => [j.key, j]));
  assert.equal(junk['subagent-state'].optional, true);
  assert.equal(junk['subagent-state'].count, 1);
  assert.ok(junk['subagent-state'].bytes > 0);
  assert.equal(junk['web-research-state'].optional, true);
  assert.equal(junk['web-research-state'].count, 1);
  assert.ok(junk['web-research-state'].bytes > 0);

  const res = cleanUp(['subagent-state', 'web-research-state', 'database']);
  assert.deepEqual(res.failed, []);
  assert.ok(res.freed >= junk['subagent-state'].bytes + junk['web-research-state'].bytes);

  const after = Object.fromEntries(findJunk().map((j) => [j.key, j]));
  assert.equal(after['subagent-state'].count, 0);
  assert.equal(after['web-research-state'].count, 0);
});
