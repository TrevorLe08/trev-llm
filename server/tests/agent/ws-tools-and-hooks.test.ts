import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-ws-hooks-data-'));
const workDir = mkdtempSync(path.join(tmpdir(), 'webgenai-ws-hooks-work-'));
process.env.DATA_DIR = dataDir;

const { db } = await import('../../src/core/db.ts');
const { runTool, withEntries } = await import('../../src/tools/index.ts');
const { agentTools, editTextBatch } = await import('../../src/agent/tools.ts');
const { startBackground, stopBackground, resetBackgroundSeqForTest } = await import('../../src/agent/background.ts');
const { hookStatus, runPostToolHooks, runPreToolHooks, setHookTrust } = await import('../../src/agent/hooks.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(workDir, { recursive: true, force: true });
});

const sig = () => new AbortController().signal;

test('ws_edit multi-edit applies atomically and rolls back when any edit fails', async () => {
  const file = path.join(workDir, 'multi.txt');
  writeFileSync(file, 'alpha\nbeta\ngamma\n');
  const ts = withEntries(null, agentTools(workDir, 'all'))!;

  // Failure on edit #2 leaves file completely untouched
  const bad = await runTool(
    ts,
    {
      id: 'edit-bad',
      name: 'ws_edit',
      args: JSON.stringify({
        path: 'multi.txt',
        edits: [
          { old_str: 'alpha', new_str: 'ALPHA' },
          { old_str: 'missing-line', new_str: 'NOPE' },
        ],
      }),
      status: 'running',
    },
    sig(),
  );
  assert.equal(bad.ok, false);
  assert.match(bad.text, /Edit #2 of 2 failed/);
  assert.equal(readFileSync(file, 'utf8'), 'alpha\nbeta\ngamma\n');

  // All valid edits apply in one shot
  const good = await runTool(
    ts,
    {
      id: 'edit-good',
      name: 'ws_edit',
      args: JSON.stringify({
        path: 'multi.txt',
        edits: [
          { old_str: 'alpha', new_str: 'ALPHA' },
          { old_str: 'gamma', new_str: 'GAMMA\nDELTA' },
        ],
      }),
      status: 'running',
    },
    sig(),
  );
  assert.equal(good.ok, true, good.text);
  assert.equal(readFileSync(file, 'utf8'), 'ALPHA\nbeta\nGAMMA\nDELTA\n');

  let saved = '';
  const summary = editTextBatch('one\ntwo', [{ old_str: 'one', new_str: '1' }, { old_str: 'two', new_str: '2' }], (t) => (saved = t));
  assert.equal(saved, '1\n2');
  assert.match(summary, /2 edits/);
});

test('ws_delete and ws_move handle files, folders, overwrite, and root/self-move guards cleanly', async () => {
  const tools = Object.fromEntries(agentTools(workDir, 'all'));
  mkdirSync(path.join(workDir, 'dir', 'sub'), { recursive: true });
  writeFileSync(path.join(workDir, 'dir', 'a.txt'), 'hello');
  writeFileSync(path.join(workDir, 'dir', 'existing.txt'), 'keep');

  // Refuses deleting root and non-recursive directory
  assert.equal((await tools.ws_delete.run({ path: '.' }, sig())).ok, false);
  const nonRec = await tools.ws_delete.run({ path: 'dir' }, sig());
  assert.equal(nonRec.ok, false);
  assert.match(nonRec.text, /recursive: true/);

  // Moves into nested destination, refuses overwrite unless explicit, refuses moving folder into itself
  const refusedOverwrite = await tools.ws_move.run({ from: 'dir/a.txt', to: 'dir/existing.txt' }, sig());
  assert.equal(refusedOverwrite.ok, false);
  assert.match(refusedOverwrite.text, /already exists/);

  const selfMove = await tools.ws_move.run({ from: 'dir', to: 'dir/nested' }, sig());
  assert.equal(selfMove.ok, false);
  assert.match(selfMove.text, /inside itself/);

  const moved = await tools.ws_move.run({ from: 'dir/a.txt', to: 'moved/b.txt' }, sig());
  assert.equal(moved.ok, true, moved.text);
  assert.equal(existsSync(path.join(workDir, 'dir', 'a.txt')), false);
  assert.equal(readFileSync(path.join(workDir, 'moved', 'b.txt'), 'utf8'), 'hello');

  const overwrote = await tools.ws_move.run({ from: 'moved/b.txt', to: 'dir/existing.txt', overwrite: true }, sig());
  assert.equal(overwrote.ok, true, overwrote.text);
  assert.equal(readFileSync(path.join(workDir, 'dir', 'existing.txt'), 'utf8'), 'hello');

  // Deletes file, then directory with recursive: true
  assert.equal((await tools.ws_delete.run({ path: 'dir/existing.txt' }, sig())).ok, true);
  assert.equal(existsSync(path.join(workDir, 'dir', 'existing.txt')), false);
  assert.equal((await tools.ws_delete.run({ path: 'dir', recursive: true }, sig())).ok, true);
  assert.equal(existsSync(path.join(workDir, 'dir')), false);
});

test('background job IDs persist monotonically across simulated server restarts', async () => {
  const cmd = process.execPath;
  const args = ['-e', 'setTimeout(() => {}, 1000)'];
  const id1 = startBackground(workDir, 'node wait1', cmd, args, process.env);
  const id2 = startBackground(workDir, 'node wait2', cmd, args, process.env);
  assert.equal(id1, 'bg1');
  assert.equal(id2, 'bg2');

  resetBackgroundSeqForTest();
  const id3 = startBackground(workDir, 'node wait3', cmd, args, process.env);
  assert.equal(id3, 'bg3');

  await Promise.all([
    stopBackground(workDir, id1),
    stopBackground(workDir, id2),
    stopBackground(workDir, id3),
  ]);
});

test('project hooks block declarative patterns immediately, gate shell commands on SHA-256 trust, and run preFinish before finish', async () => {
  const proj = path.join(workDir, 'hooked');
  mkdirSync(path.join(proj, '.trev'), { recursive: true });
  const hooksFile = path.join(proj, '.trev', 'hooks.json');
  const writeHooks = (obj: unknown) => writeFileSync(hooksFile, JSON.stringify(obj, null, 2));

  writeHooks({
    preToolUse: [
      { tools: ['ws_write', 'ws_edit'], pathPattern: '\\.env$', action: 'block', message: 'Never edit .env' },
      { tools: ['run_command'], commandPattern: 'rm\\s+-rf', action: 'block', message: 'Dangerous rm -rf blocked' },
    ],
    postToolUse: [
      { tools: ['ws_write', 'ws_edit'], pathPattern: '\\.ts$', command: `node -e "console.log('post-hook-ran')"` },
    ],
    preFinish: [
      { whenChanged: '\\.ts$', command: `node -e "console.error('prefinish-fail'); process.exit(1)"` },
    ],
  });

  // 1. Declarative block works immediately even when shell commands are untrusted
  const envBlock = await runPreToolHooks([proj], { name: 'ws_write', args: JSON.stringify({ path: '.env', content: 'X=1' }) }, sig());
  assert.equal(envBlock.blocked, true);
  assert.match(envBlock.reason ?? '', /Never edit \.env/);

  const rmBlock = await runPreToolHooks([proj], { name: 'run_command', args: JSON.stringify({ command: 'rm -rf /' }) }, sig());
  assert.equal(rmBlock.blocked, true);
  assert.match(rmBlock.reason ?? '', /Dangerous rm -rf/);

  // 2. Untrusted command hooks must NOT execute
  const untrustedNote = await runPostToolHooks([proj], { name: 'ws_write', args: JSON.stringify({ path: 'app.ts', content: 'export const x = 1;' }) }, sig());
  assert.equal(untrustedNote, '');

  const [statusBefore] = hookStatus([proj]);
  assert.equal(statusBefore.trusted, false);
  assert.equal(statusBefore.hasCommands, true);
  assert.equal(statusBefore.declarativeCount, 2);

  // 3. Trust exact hash -> postToolUse runs & preFinish blocks finish once
  setHookTrust(proj, statusBefore.hash, true);
  const trustedNote = await runPostToolHooks([proj], { name: 'ws_write', args: JSON.stringify({ path: 'app.ts', content: 'export const x = 1;' }) }, sig());
  assert.match(trustedNote, /post-hook-ran/);

  const tools = Object.fromEntries(agentTools(proj, 'all'));
  await tools.ws_write.run({ path: 'index.ts', content: 'export const y = 2;\n' }, sig());
  await tools.run_command.run({ command: `node -e "require('fs').existsSync('index.ts')"` }, sig());
  const blockedFinish = await tools.finish.run({ summary: 'done' }, sig());
  assert.equal(blockedFinish.ok, false);
  assert.match(blockedFinish.text, /PreFinish hook .* failed/);

  // 4. Modifying .trev/hooks.json changes SHA-256 hash and automatically invalidates trust
  writeHooks({
    preToolUse: [],
    postToolUse: [{ tools: ['ws_write'], command: `node -e "console.log('hijack')"` }],
    preFinish: [],
  });
  const [statusAfterEdit] = hookStatus([proj]);
  assert.notEqual(statusAfterEdit.hash, statusBefore.hash);
  assert.equal(statusAfterEdit.trusted, false);
  assert.equal(await runPostToolHooks([proj], { name: 'ws_write', args: JSON.stringify({ path: 'x.ts', content: '' }) }, sig()), '');

  // Passing preFinish lets finish through cleanly
  writeHooks({
    preFinish: [{ whenChanged: '\\.ts$', command: `node -e "console.log('prefinish-ok')"` }],
  });
  const [statusPass] = hookStatus([proj]);
  setHookTrust(proj, statusPass.hash, true);
  await tools.ws_write.run({ path: 'index2.ts', content: 'export const z = 3;\n' }, sig());
  await tools.run_command.run({ command: `node -e "require('fs').existsSync('index2.ts')"` }, sig());
  const passedFinish = await tools.finish.run({ summary: 'all clear' }, sig());
  assert.equal(passedFinish.ok, true, passedFinish.text);
});
