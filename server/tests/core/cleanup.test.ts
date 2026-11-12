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
