import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { db } = await import('../../src/core/db.ts');
const { agentTools, readOnlyGit } = await import('../../src/agent/tools.ts');
const { branchSlug, createWorktrees, dropWorktrees, diffFor, githubOf, repoTargets, withWorktrees, worktreeStatus, commitAll, push, squashInto, sweepWorktrees, repoOf, WORKTREES_DIR } = await import('../../src/agent/worktree.ts');
const repo = mkdtempSync(path.join(tmpdir(), 'webgenai-wt-'));
after(() => {
  db.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});
const g = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();
g(repo, 'init', '-q', '-b', 'main');
g(repo, 'config', 'user.name', 't');
g(repo, 'config', 'user.email', 't@t');
mkdirSync(path.join(repo, 'app'));
writeFileSync(path.join(repo, 'app', 'a.txt'), 'one\ntwo\n');
writeFileSync(path.join(repo, '.gitignore'), '.env\n');
writeFileSync(path.join(repo, '.worktreeinclude'), '.env\n');
writeFileSync(path.join(repo, '.env'), 'KEY=1\n');
g(repo, 'add', '-A');
g(repo, 'commit', '-q', '-m', 'first');

test('branch names come from the task, in ASCII', () => {
  assert.equal(branchSlug('Sửa lỗi đăng nhập ở trang chủ', 'x'), 'trev/sua-loi-dang-nhap-o-trang');
  assert.equal(branchSlug('!!!', 'abc12345'), 'trev/abc12345');
  assert.equal(githubOf('git@github.com:me/repo.git'), 'https://github.com/me/repo');
  assert.equal(githubOf('https://github.com/me/repo'), 'https://github.com/me/repo');
  assert.equal(githubOf('https://gitlab.com/me/repo.git'), null);
  assert.equal(branchSlug('Fix the bug', 'x', 'feature/'), 'feature/fix-the-bug');
  assert.equal(branchSlug('Fix', 'x', '/my feature//~^:'), 'myfeature/fix'); // only what a branch name may hold; git check-ref-format has the last word
  assert.equal(branchSlug('Fix', 'x', ''), 'fix');
});

test('a run works in a worktree of a folder: its own branch, .env copied, changes counted, WIP kept on delete', async () => {
  const dir = path.join(repo, 'app'); // a folder inside the repository: the worktree is of the whole repository
  const wts = await createWorktrees('conv-0001-test', [dir], 'trev/task');
  assert.equal(wts.length, 1);
  const w = wts[0];
  assert.equal(w.branch, 'trev/task');
  assert.equal(w.base, 'main');
  assert.equal(w.work, path.join(w.path, 'app'));
  assert.deepEqual(withWorktrees([dir], JSON.stringify(wts)), [w.work]);
  assert.equal(readFileSync(path.join(w.path, '.env'), 'utf8'), 'KEY=1\n'); // gitignored and named in .worktreeinclude
  assert.equal(g(repo, 'status', '--porcelain'), ''); // the user's checkout is untouched

  // a second run on the same task gets the next name
  const again = await createWorktrees('conv-0002-test', [dir], 'trev/task');
  assert.equal(again[0].branch, 'trev/task-2');
  await dropWorktrees(again, 'x');
  assert.equal(existsSync(again[0].path), false);
  assert.equal(g(repo, 'branch', '--list', 'trev/task-2'), ''); // nothing of its own: the branch goes too

  // read-only git in the worktree (its .git is a file) needs no approval; a push always asks, even in "all"
  assert.ok(readOnlyGit('git status', w.work));
  const run = new Map(agentTools(w.work, 'all')).get('run_command')!;
  assert.equal(run.approvalKey({ command: 'git diff' }), null);
  for (const c of ['git push', 'git status && git push -f origin x', 'gh pr create --fill', 'git reset --hard HEAD~1', 'git clean -fd', 'git branch -D main'])
    assert.match(String(run.approvalKey({ command: c })), /^plan-first:/, c);
  assert.equal(run.approvalKey({ command: 'npm test' }), null); // "all" still lets the rest through
  // config of the shared repository that runs a program is still asked
  appendFileSync(path.join(repo, '.git', 'config'), '[core]\n\tfsmonitor = evil.exe\n');
  assert.equal(readOnlyGit('git status', w.work), false);
  g(repo, 'config', '--unset', 'core.fsmonitor');

  writeFileSync(path.join(w.work, 'a.txt'), 'one\n2\nthree\n'); // 2 added, 1 removed
  writeFileSync(path.join(w.work, 'new.txt'), 'x\ny'); // new, no final newline: 2 lines
  let s = await worktreeStatus(w);
  assert.ok(!('missing' in s));
  assert.equal(s.added, 4);
  assert.equal(s.removed, 1);
  assert.equal(s.uncommitted, 2);
  assert.equal(s.unpushed, null);
  await commitAll(w, 'Change a');
  s = await worktreeStatus(w);
  assert.ok(!('missing' in s));
  assert.equal(s.added, 4); // committed changes still count against the base
  assert.equal(s.commits, 1);
  assert.match(g(w.path, 'log', '-1', '--format=%B'), /Co-authored-by: Trev LLM agent/);

  writeFileSync(path.join(w.work, 'later.txt'), 'not committed\n');
  assert.deepEqual(await dropWorktrees(wts, 'Task'), []);
  assert.equal(existsSync(w.path), false);
  assert.equal(g(repo, 'log', '-1', '--format=%s', 'trev/task'), 'WIP: Task'); // the work left is on the branch
  assert.equal(g(repo, 'worktree', 'list').split('\n').length, 1);
});

// A repository of its own with main checked out, for the tests below
function freshRepo() {
  const r = mkdtempSync(path.join(tmpdir(), 'webgenai-wt-'));
  g(r, 'init', '-q', '-b', 'main');
  g(r, 'config', 'user.name', 't');
  g(r, 'config', 'user.email', 't@t');
  g(r, 'config', 'core.autocrlf', 'false');
  writeFileSync(path.join(r, 'a.txt'), 'one\n');
  g(r, 'add', '-A');
  g(r, 'commit', '-q', '-m', 'first');
  after(() => rmSync(r, { recursive: true, force: true }));
  return r;
}

test('squash puts the branch on main as one commit; a conflict changes nothing; a pushed branch is refused', async () => {
  const r = freshRepo();
  const [w] = await createWorktrees('conv-squash-1', [r], 'trev/sq');
  writeFileSync(path.join(w.path, 'b.txt'), 'b\n');
  await commitAll(w, 'Add b');
  writeFileSync(path.join(w.path, 'c.txt'), 'c\n');
  await commitAll(w, 'Add c');
  writeFileSync(path.join(r, 'other.txt'), 'main moved on\n'); // main gets a commit meanwhile: the branch goes on top of it
  g(r, 'add', '-A');
  g(r, 'commit', '-q', '-m', 'main moves');
  await squashInto(w, 'Add b and c');
  assert.deepEqual(g(r, 'log', '--format=%s', '-3').split('\n'), ['Add b and c', 'main moves', 'first']);
  assert.equal(readFileSync(path.join(r, 'c.txt'), 'utf8'), 'c\n'); // the checkout on main has the files
  const s = await worktreeStatus(w);
  assert.ok(!('missing' in s) && s.commits === 0);

  // a conflict: the branch and main change one line
  writeFileSync(path.join(w.path, 'a.txt'), 'branch\n');
  await commitAll(w, 'Branch a');
  writeFileSync(path.join(r, 'a.txt'), 'main\n');
  g(r, 'add', '-A');
  g(r, 'commit', '-q', '-m', 'Main a');
  const tip = g(w.path, 'rev-parse', 'HEAD');
  await assert.rejects(squashInto(w, 'x'), (e: Error & { status: number }) => e.status === 409 && /conflicts with main in a\.txt/.test(e.message));
  assert.equal(g(w.path, 'rev-parse', 'HEAD'), tip); // the branch as it was, no rebase left open
  assert.equal(g(w.path, 'status', '--porcelain'), '');
  assert.equal(g(r, 'log', '-1', '--format=%s'), 'Main a');

  // pushed: its pull request merges it
  const bare = mkdtempSync(path.join(tmpdir(), 'webgenai-origin-'));
  after(() => rmSync(bare, { recursive: true, force: true }));
  g(bare, 'init', '-q', '--bare');
  g(r, 'remote', 'add', 'origin', bare);
  await push(w);
  await assert.rejects(squashInto(w, 'x'), /pushed: merge its pull request/);
  await dropWorktrees([w], 'x');
});

test("a worktree can start from origin's default branch, fetched first, and is not taken as pushed", async () => {
  const bare = mkdtempSync(path.join(tmpdir(), 'webgenai-origin-'));
  after(() => rmSync(bare, { recursive: true, force: true }));
  g(bare, 'init', '-q', '--bare', '-b', 'main');
  const r = freshRepo();
  g(r, 'remote', 'add', 'origin', bare);
  g(r, 'push', '-q', '-u', 'origin', 'main');
  g(r, 'remote', 'set-head', 'origin', 'main');
  // someone else pushes to origin after this checkout last fetched
  const other = mkdtempSync(path.join(tmpdir(), 'webgenai-other-'));
  after(() => rmSync(other, { recursive: true, force: true }));
  g(other, 'clone', '-q', bare, '.');
  writeFileSync(path.join(other, 'new.txt'), 'pushed by someone\n');
  g(other, 'add', '-A');
  g(other, 'commit', '-q', '-m', 'theirs');
  g(other, 'push', '-q', 'origin', 'main');

  assert.equal((await repoOf(r))?.remote, 'origin/main');
  const [w] = await createWorktrees('conv-remote-1', [r], 'trev/rb', { [r]: 'origin/main' });
  assert.equal(w.base, 'origin/main');
  assert.ok(existsSync(path.join(w.path, 'new.txt'))); // fetched before it started
  const s = await worktreeStatus(w);
  assert.ok(!('missing' in s));
  assert.equal(s.unpushed, null); // --no-track: not following origin/main
  assert.equal(s.local, false); // squash needs a branch of this computer: a pull request instead
  await dropWorktrees([w], 'x');
});

test('at start, worktrees of chats that are gone are removed and their work kept on the branch', async () => {
  const r = freshRepo();
  await assert.rejects(createWorktrees('conv-bad-0001', [r], 'trev/.bad'), /not a branch name git takes/);
  const [w] = await createWorktrees('conv-gone-0001', [r], 'trev/gone');
  writeFileSync(path.join(w.path, 'left.txt'), 'unsaved\n');
  await sweepWorktrees(); // no chat in the database has it
  assert.equal(existsSync(w.path), false);
  assert.equal(existsSync(path.join(WORKTREES_DIR, 'conv-gone-0001')), false);
  assert.equal(g(r, 'log', '-1', '--format=%s', 'trev/gone'), 'WIP: left by a deleted chat');
});

test('worktreeStatus and copyIncluded handle Vietnamese / non-ASCII filenames cleanly', async () => {
  const r = freshRepo();
  writeFileSync(path.join(r, '.gitignore'), 'bí mật.env\n');
  writeFileSync(path.join(r, '.worktreeinclude'), 'bí mật.env\n');
  writeFileSync(path.join(r, 'bí mật.env'), 'SECRET=1\n');
  g(r, 'add', '-A');
  g(r, 'commit', '-q', '-m', 'ignore vn');
  const [w] = await createWorktrees('conv-vn-0001', [r], 'trev/vn');
  assert.equal(readFileSync(path.join(w.path, 'bí mật.env'), 'utf8'), 'SECRET=1\n');
  writeFileSync(path.join(w.path, 'báo cáo.md'), 'dòng 1\ndòng 2\n');
  const s = await worktreeStatus(w);
  assert.ok(!('missing' in s));
  assert.deepEqual(s.files.map((f) => f.path), ['báo cáo.md']);
  assert.equal(s.added, 2);
  await dropWorktrees([w], 'vn');
});

test('repoTargets and worktreeStatus work for normal non-worktree git repositories', async () => {
  const r = freshRepo();
  mkdirSync(path.join(r, 'app'), { recursive: true });
  writeFileSync(path.join(r, 'app', 'a.txt'), 'one\ntwo\nthree\n');
  writeFileSync(path.join(r, 'new.txt'), 'brand new\n');

  const targets = await repoTargets([path.join(r, 'app')]);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].kind, 'repo');

  const s = await worktreeStatus(targets[0]);
  assert.ok(!('missing' in s));
  assert.equal(s.kind, 'repo');
  assert.equal(s.detached, false);
  assert.equal(s.local, false);
  assert.deepEqual(s.files.map((f) => f.path), ['app/a.txt', 'new.txt']);
  assert.equal(s.uncommitted, 2);
  assert.match(await diffFor(targets[0]), /new\.txt/);

  await commitAll(targets[0], 'commit normal repo change');
  const afterCommit = await worktreeStatus(targets[0]);
  assert.ok(!('missing' in afterCommit));
  assert.equal(afterCommit.uncommitted, 0);
  assert.equal(afterCommit.files.length, 0);
});
