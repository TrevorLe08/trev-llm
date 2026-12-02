import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(path.join(tmpdir(), 'webgenai-config-'));
process.env.TREV_CONFIG = path.join(root, 'config', 'config.json');
const { dataDir, llamaDir, readConfig, writeConfig } = await import('../../src/core/config.ts');
after(() => rmSync(root, { recursive: true, force: true }));

// the DATA_DIR of the test runner would win: each test says what it wants
const withoutEnv = <T>(f: () => T) => {
  const kept = process.env.DATA_DIR;
  delete process.env.DATA_DIR;
  try {
    return f();
  } finally {
    if (kept !== undefined) process.env.DATA_DIR = kept;
  }
};

test('the data folder: the one chosen, a move done before the database opens (the old data kept), DATA_DIR first', () => {
  const old = path.join(root, 'old');
  mkdirSync(path.join(old, 'uploads'), { recursive: true });
  writeFileSync(path.join(old, 'app.db'), 'db');
  writeFileSync(path.join(old, 'uploads', 'a.pdf'), 'pdf');
  const next = path.join(root, 'new place');

  writeConfig({ dataDir: next, moveFrom: old });
  assert.equal(withoutEnv(dataDir), next);
  assert.equal(readFileSync(path.join(next, 'uploads', 'a.pdf'), 'utf8'), 'pdf');
  assert.ok(existsSync(path.join(old, 'app.db'))); // copied, not moved: deleted by hand once the new place works
  assert.deepEqual(readConfig(), { dataDir: next, leftBehind: [old] }); // done once, the old folder listed to clean up

  // a folder that already holds data is used as it is, never written over
  writeFileSync(path.join(next, 'app.db'), 'theirs');
  writeConfig({ dataDir: next, moveFrom: old });
  withoutEnv(dataDir);
  assert.equal(readFileSync(path.join(next, 'app.db'), 'utf8'), 'theirs');

  process.env.DATA_DIR = path.join(root, 'test instance');
  assert.equal(dataDir(), path.join(root, 'test instance'));
});

test('no config yet: the default folder', () => {
  rmSync(process.env.TREV_CONFIG!, { force: true }); // there or not (the test above writes one)
  assert.match(withoutEnv(dataDir), /server[\\/]data$/);
});

test("llama.cpp's folder: inside the data unless chosen, moved like the data", () => {
  const data = path.join(root, 'd');
  writeConfig({});
  assert.equal(withoutEnv(() => llamaDir(data)), path.join(data, 'llama'));
  const old = path.join(root, 'old-llama');
  mkdirSync(path.join(old, 'bin', 'b1'), { recursive: true });
  writeFileSync(path.join(old, 'bin', 'b1', 'llama-server.exe'), 'exe');
  const own = path.join(root, 'llama beside');
  writeConfig({ llamaDir: own, llamaMoveFrom: old });
  assert.equal(withoutEnv(() => llamaDir(data)), own);
  assert.equal(readFileSync(path.join(own, 'bin', 'b1', 'llama-server.exe'), 'utf8'), 'exe');
  assert.deepEqual(readConfig(), { llamaDir: own, leftBehind: [old] });
});
