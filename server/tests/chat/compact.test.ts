import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, all, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { keepOnlySummary } = await import('../../src/chat/store.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('after /compact only the summary is left, as the first message, keeping the files the AI made', () => {
  const now = Date.now();
  run("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c', 'Chat', ?, ?)", now, now);
  run("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('other', 'Other', ?, ?)", now, now);
  const file = (id: string) => {
    run('INSERT INTO attachments (id, name, mime, size, created_at) VALUES (?, ?, ?, 1, ?)', id, `${id}.txt`, 'text/plain', now);
    writeFileSync(path.join(UPLOAD_DIR, id), 'x');
    return [{ id, name: `${id}.txt`, mime: 'text/plain', size: 1 }];
  };
  const msg = (id: string, conv: string, parent: string | null, role: string, files: unknown[] = []) =>
    run('INSERT INTO messages (id, conversation_id, parent_id, role, content, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, conv, parent, role, id, JSON.stringify(files), now);
  msg('u1', 'c', null, 'user', file('upload'));
  msg('a1', 'c', 'u1', 'assistant', file('made'));
  msg('u1b', 'c', null, 'user'); // another branch
  msg('s', 'c', 'a1', 'summary');
  msg('keep', 'other', null, 'user');

  keepOnlySummary('c', 's');

  assert.deepEqual(all<{ id: string }>("SELECT id FROM messages WHERE conversation_id = 'c'").map((m) => m.id), ['s']);
  const s = get<{ parent_id: string | null; attachments_json: string }>("SELECT parent_id, attachments_json FROM messages WHERE id = 's'")!;
  assert.equal(s.parent_id, null);
  assert.deepEqual(JSON.parse(s.attachments_json).map((a: { id: string }) => a.id), ['made']);
  assert.ok(get("SELECT 1 FROM attachments WHERE id = 'made'") && existsSync(path.join(UPLOAD_DIR, 'made')));
  assert.ok(!get("SELECT 1 FROM attachments WHERE id = 'upload'") && !existsSync(path.join(UPLOAD_DIR, 'upload'))); // the user's upload went with its message
  assert.ok(get("SELECT 1 FROM messages WHERE id = 'keep'")); // other chats untouched

  // A second /compact keeps the AI-made attachments carried forward on the earlier summary
  msg('u2', 'c', 's', 'user', file('upload2'));
  msg('a2', 'c', 'u2', 'assistant', file('made2'));
  msg('s2', 'c', 'a2', 'summary');
  keepOnlySummary('c', 's2');
  const s2 = get<{ parent_id: string | null; attachments_json: string }>("SELECT parent_id, attachments_json FROM messages WHERE id = 's2'")!;
  assert.equal(s2.parent_id, null);
  assert.deepEqual(JSON.parse(s2.attachments_json).map((a: { id: string }) => a.id), ['made', 'made2']);
  assert.ok(get("SELECT 1 FROM attachments WHERE id = 'made'") && existsSync(path.join(UPLOAD_DIR, 'made')));
  assert.ok(get("SELECT 1 FROM attachments WHERE id = 'made2'") && existsSync(path.join(UPLOAD_DIR, 'made2')));
  assert.ok(!get("SELECT 1 FROM attachments WHERE id = 'upload2'") && !existsSync(path.join(UPLOAD_DIR, 'upload2')));
});
