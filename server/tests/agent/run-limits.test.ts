import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { SelfCheck } from '../../src/agent/tools.ts';

// Its own file: the time limit is read when agent/tools.ts loads.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.AGENT_RUN_MS = '2500';
const { db } = await import('../../src/core/db.ts');
const { agentTools, readOnlyGit } = await import('../../src/agent/tools.ts');
const { foreground, movedRunning } = await import('../../src/agent/background.ts');
const repo = mkdtempSync(path.join(tmpdir(), 'webgenai-git-'));
after(() => {
  db.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});
execFileSync('git', ['init', '-q'], { cwd: repo });
mkdirSync(path.join(repo, 'src'));

test('a git command that only reads needs no approval; one that writes, chains or runs config does', async () => {
  const run = new Map(agentTools(repo, 'edits')).get('run_command')!;
  for (const c of ['git status', 'git status --short', 'git diff', 'git diff --stat HEAD~1', 'git log --oneline -10', 'git show HEAD:src/a.ts', 'git branch', 'git branch -a', 'git rev-parse HEAD', 'git.exe blame src/a.ts'])
    assert.equal(run.approvalKey({ command: c }), null, c);
  assert.equal(new Map(agentTools(repo, 'ask', true)).get('run_command')!.approvalKey({ command: 'git status' }), null); // a plan-first run too
  assert.ok(readOnlyGit('git status', path.join(repo, 'src'))); // from a subfolder: the repository above
  for (const c of [
    'git reset --hard',
    'git branch -D main',
    'git branch new-one',
    'git checkout .',
    'git status; rm a.txt',
    'git status && npm test',
    'git diff > out.txt',
    'git diff --output=out.txt',
    'git log -o out.txt',
    'git diff --no-index a C:/Users/x/.ssh/id_rsa',
    'git -c core.fsmonitor=evil status',
    'git -C .. status',
    'git log $(whoami)',
    'git diff --ext-diff',
    'git diff "--no-index" a b',
    "git diff '--output=out.txt'",
  ])
    assert.notEqual(run.approvalKey({ command: c }), null, c);
  assert.equal(readOnlyGit('git status', tmpdir()), false); // not a repository
  // a repository whose config runs a program on status or diff is asked, as before
  appendFileSync(path.join(repo, '.git', 'config'), '[core]\n\tfsmonitor = evil.exe\n');
  assert.notEqual(run.approvalKey({ command: 'git status' }), null);
});

test('Run in background moves a command at once; its chat hears of its end once; a longer timeout_s still ends it', async () => {
  const check: SelfCheck = { note: '' };
  const tools = new Map(agentTools(repo, 'all', false, check, { chat: 'c1' }));
  const go = async (name: string, a: Record<string, unknown>) => (await tools.get(name)!.run(a, new AbortController().signal)).text;
  const quick = 'node -e "setTimeout(() => console.log(6 * 7), 1500)"';
  const call = go('run_command', { command: quick, timeout_s: 2 });
  await new Promise((r) => setTimeout(r, 300));
  const [f] = foreground;
  assert.deepEqual([f.chat, f.command], ['c1', quick]);
  assert.equal(f.move(), '');
  assert.match(await call, /^The user moved it after \d s, so it goes on in the background as bg\d+\./);
  assert.equal(f.move(), 'It has already ended');
  assert.equal(foreground.size, 0);
  assert.equal(movedRunning('c1').length, 1);
  assert.deepEqual(await check.moved!(), []);
  while (movedRunning('c1').length) await new Promise((r) => setTimeout(r, 50));
  assert.match((await check.moved!()).join(), /^\[Background update\] bg\d+ has ended\.\n[\s\S]*exit code: 0[\s\S]*42/);
  assert.deepEqual(await check.moved!(), []);

  const id = /as (bg\d+)/.exec(await go('run_command', { command: 'node -e "setInterval(() => {}, 1000)"', timeout_s: 3 }))![1];
  assert.match(await go('command_output', { id, wait_s: 5, until: 'time limit' }), /it reached its time limit/);
});

test('a command past the default limit goes on in the background; one with timeout_s is stopped at it', async () => {
  const tools = new Map(agentTools(repo, 'all'));
  const go = async (name: string, a: Record<string, unknown>, sig = new AbortController().signal) => (await tools.get(name)!.run(a, sig)).text;
  const slow = 'node -e "console.log(\'started\'); setTimeout(() => console.log(\'done\'), 4000)"';
  const ac = new AbortController();
  const moved = await go('run_command', { command: slow }, ac.signal);
  assert.match(moved, /^Still running after 2\.5 s, so it goes on in the background as (bg\d+)/);
  assert.match(moved, /So far:\nstarted/);
  ac.abort(); // aborting the original call after moving to background must NOT kill the background job
  const id = /as (bg\d+)/.exec(moved)![1];
  const end = await go('command_output', { id, wait_s: 10, until: 'done' });
  assert.match(end, /done/);
  assert.doesNotMatch(end.slice(end.indexOf('\n')), /started/); // already shown with the move
  assert.match(await go('run_command', { command: slow, timeout_s: 1 }), /^exit code: timeout sau 1s/);
});
