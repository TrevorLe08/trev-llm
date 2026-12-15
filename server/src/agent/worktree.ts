import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR, all } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { workspaceRoots } from './tools.ts';

// A run's own git worktree (Agent page, Run settings → Worktree): each project folder in a git repository gets a worktree
// of that repository on a new branch trev/<task>, under the app's data (DATA_DIR/worktrees/<chat id>/<folder>), so the user's
// checkout and its `git status` stay as they were. The run works there instead (conversationDirs); the Git tab commits,
// pushes and opens a pull request; deleting the chat commits what is left as WIP and removes the worktree.
const run = promisify(execFile);
export const WORKTREES_DIR = path.resolve(DATA_DIR, 'worktrees');
const TRAILER = 'Co-authored-by: Trev LLM agent <agent@trev.local>';
// never a prompt for a password or a pick: the server has no terminal to answer it
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1', NO_COLOR: '1' };

export interface Worktree {
  dir: string; // the project folder as the user picked it
  repo: string; // the top of its repository (the user's checkout)
  path: string; // the top of the worktree
  work: string; // where the run works: the folder's place inside the worktree
  branch: string;
  base: string; // the branch (or commit, from a detached HEAD) it started from
  pr?: string; // the pull request opened for it
  kind?: 'worktree' | 'repo'; // 'repo' when operating directly on the user's normal checkout
}

export const git = async (cwd: string, args: string[], timeout = 30_000) =>
  (await run('git', ['-c', 'core.quotepath=false', ...args], { cwd, env: ENV, timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true })).stdout.trim();
const tryGit = (cwd: string, args: string[]) => git(cwd, args).catch(() => null);

const samePath = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

export function parseWorktrees(json: string | null | undefined): Worktree[] {
  try {
    const v = json ? JSON.parse(json) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

// The folders a run works in: each in its worktree when it has one.
export const withWorktrees = (dirs: string[], json: string | null | undefined) => {
  const wts = parseWorktrees(json);
  return wts.length ? dirs.map((d) => wts.find((w) => samePath(w.dir, d))?.work ?? d) : dirs;
};

// A folder's repository: its top and the branch checked out there (a commit when detached), its local branches; null
// when it is not in a repository or the repository has no commit yet (a worktree needs one to start from).
export async function repoOf(dir: string) {
  const top = await tryGit(dir, ['rev-parse', '--show-toplevel']);
  if (!top || !(await tryGit(dir, ['rev-parse', '--verify', '-q', 'HEAD']))) return null;
  const branch = (await tryGit(dir, ['branch', '--show-current'])) || (await git(dir, ['rev-parse', '--short', 'HEAD']));
  const branches = ((await tryGit(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])) ?? '').split('\n').filter(Boolean);
  // origin's default branch as git last heard it (origin/main), a base a worktree can start from after a quick fetch
  const remote = (await tryGit(dir, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'])) || null;
  return { top: path.resolve(top), branch, branches, remote };
}

/** Resolves deduplicated git repository targets for non-worktree runs operating directly on project folders. */
export async function repoTargets(dirs: string[]): Promise<Worktree[]> {
  const out: Worktree[] = [];
  for (const dir of dirs) {
    const repo = await repoOf(dir).catch(() => null);
    if (!repo) continue;
    if (out.some((x) => samePath(x.repo, repo.top))) continue;
    const currentBranch = await tryGit(repo.top, ['branch', '--show-current']);
    out.push({
      dir,
      repo: repo.top,
      path: repo.top,
      work: dir,
      branch: currentBranch || repo.branch,
      base: repo.remote ?? '',
      kind: 'repo',
    });
  }
  return out;
}

// <prefix><the task's first words>, in ASCII: "Sửa lỗi đăng nhập" → trev/sua-loi-dang-nhap. The prefix keeps only what a
// branch name may hold ("feature/", "me-"); none given: trev/
export function branchSlug(task: string, fallback: string, prefix = 'trev/') {
  const pre = prefix.replace(/[^A-Za-z0-9._/-]/g, '').replace(/\/{2,}/g, '/').replace(/\.{2,}/g, '.').replace(/^[/.-]+/, '').slice(0, 30);
  const words = task
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  const slug = (words ?? []).slice(0, 6).join('-').slice(0, 40).replace(/-+$/, '');
  return `${pre}${slug || fallback}`;
}

// Copies the files .worktreeinclude names (gitignore patterns) that git ignores, such as .env, into the new worktree:
// never a link, never over a file that is there (Claude Code and Codex do the same)
async function copyIncluded(top: string, wt: string) {
  const list = path.join(top, '.worktreeinclude');
  if (!existsSync(list)) return;
  const named = ((await tryGit(top, ['ls-files', '--others', '--ignored', `--exclude-from=${list}`])) ?? '').split('\n').filter(Boolean).slice(0, 500);
  if (!named.length) return;
  // check-ignore exits 1 when none is ignored
  const ignored = ((await tryGit(top, ['check-ignore', '--', ...named])) ?? '').split('\n').filter(Boolean);
  for (const f of ignored) {
    const from = path.join(top, f);
    const to = path.join(wt, f);
    if (lstatSync(from).isSymbolicLink() || !lstatSync(from).isFile() || existsSync(to)) continue;
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
}

// A worktree for every folder in a repository (folders of one repository share it), on branch `name` (-2, -3… when
// taken) from `bases[dir]` or the branch checked out there. Folders outside a repository are left out: they stay shared.
export async function createWorktrees(conversationId: string, dirs: string[], name: string, bases: Record<string, string> = {}): Promise<Worktree[]> {
  const made: Worktree[] = [];
  const names = new Map(workspaceRoots(dirs).map((r) => [r.dir, r.name]));
  try {
    for (const dir of dirs) {
      const repo = await repoOf(dir);
      if (!repo) continue;
      const same = made.find((w) => samePath(w.repo, repo.top));
      if (same) {
        made.push({ ...same, dir, work: path.join(same.path, path.relative(repo.top, dir)) });
        continue;
      }
      // only a branch of its own or origin's default: never an option
      const want = bases[dir];
      const base = want && (repo.branches.includes(want) || want === repo.remote) ? want : repo.branch;
      // origin's default as it is now: a fetch of 5 s at most, with no prompt; offline, the last one fetched (Claude Code)
      if (base === repo.remote) await git(repo.top, ['fetch', '--quiet', 'origin', base.slice('origin/'.length)], 5000).catch(() => undefined);
      await git(repo.top, ['check-ref-format', '--branch', name]).catch(() => {
        throw new Error(`"${name}" is not a branch name git takes: change the branch prefix in Run settings`);
      });
      let branch = name;
      for (let n = 2; (await tryGit(repo.top, ['show-ref', '--verify', '-q', `refs/heads/${branch}`])) !== null; n++) branch = `${name}-${n}`; // -q prints nothing: the exit code says
      const wt = path.join(WORKTREES_DIR, conversationId, names.get(dir) ?? path.basename(repo.top));
      mkdirSync(path.dirname(wt), { recursive: true });
      // --no-track: from origin/main the new branch would otherwise follow it, and look pushed when it is not
      await git(repo.top, ['worktree', 'add', '--no-track', '-b', branch, wt, base], 120_000);
      const w: Worktree = { dir, repo: repo.top, path: wt, work: path.join(wt, path.relative(repo.top, dir)), branch, base };
      made.push(w);
      // locked, so a `git worktree prune` in the user's checkout leaves it while the chat is there
      await tryGit(repo.top, ['worktree', 'lock', '--reason', `Trev LLM chat ${conversationId}`, wt]);
      await copyIncluded(repo.top, wt).catch(() => undefined);
    }
  } catch (err) {
    await dropWorktrees(made, '').catch(() => undefined);
    throw new HttpError(400, `Could not make the worktree: ${(err as { stderr?: string }).stderr?.trim() || (err as Error).message}`);
  }
  return made;
}

// One entry per worktree: folders of one repository share theirs.
export const distinct = (wts: Worktree[]) => wts.filter((w, i) => wts.findIndex((x) => samePath(x.path, w.path)) === i);

// When the chat is deleted: what is not committed is committed to the branch as WIP (no hooks: it only keeps the work),
// the worktree is removed, and the branch too when it has nothing of its own. A worktree whose WIP could not be
// committed (no git name set, say) is kept as it is. Files git ignores (.env) go with the worktree. Returns the kept ones.
export async function dropWorktrees(wts: Worktree[], label: string) {
  const kept: string[] = [];
  for (const w of distinct(wts)) {
    if (!existsSync(w.repo)) continue; // the checkout moved or was deleted: nothing to tell git
    if (existsSync(w.path)) {
      if (await tryGit(w.path, ['status', '--porcelain'])) {
        const saved = (await tryGit(w.path, ['add', '-A'])) !== null && (await tryGit(w.path, ['commit', '--no-verify', '-m', `WIP: ${label || 'Trev LLM agent run'}`, '-m', TRAILER])) !== null;
        if (!saved) {
          kept.push(w.path);
          continue;
        }
      }
      await tryGit(w.repo, ['worktree', 'unlock', w.path]);
      await tryGit(w.repo, ['worktree', 'remove', '--force', w.path]);
    }
    if (w.base && w.branch && (await tryGit(w.repo, ['rev-list', '--count', `${w.base}..${w.branch}`])) === '0') await tryGit(w.repo, ['branch', '-D', w.branch]);
    await tryGit(w.repo, ['worktree', 'prune']);
    const parent = path.dirname(w.path);
    if (existsSync(parent) && !readdirSync(parent).length) rmdirSync(parent);
  }
  return kept;
}

export interface GitFile {
  path: string;
  added: number;
  removed: number;
  binary?: boolean;
}

// git diff --numstat lines into files; "-" is a binary file
const numstat = (out: string): GitFile[] =>
  out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [a, r, ...p] = l.split('\t');
      return a === '-' ? { path: p.join('\t'), added: 0, removed: 0, binary: true } : { path: p.join('\t'), added: Number(a), removed: Number(r) };
    });

// A new file's lines, counted here: `wc -l` is not on Windows and misses a last line with no newline
function linesOf(file: string): GitFile | null {
  try {
    const st = statSync(file);
    if (!st.isFile()) return null;
    if (st.size > 5 * 1024 * 1024) return { path: '', added: 0, removed: 0, binary: true };
    const b = readFileSync(file);
    if (b.subarray(0, 8000).includes(0)) return { path: '', added: 0, removed: 0, binary: true };
    const n = b.length ? b.toString('utf8').split('\n').length - (b[b.length - 1] === 10 ? 1 : 0) : 0;
    return { path: '', added: n, removed: 0 };
  } catch {
    return null;
  }
}

let ghChecked: { at: number; ok: Promise<boolean> } | undefined;
// gh installed and signed in: asked again after a minute, so signing in meanwhile counts
const ghReady = () => {
  if (!ghChecked || Date.now() - ghChecked.at > 60_000)
    ghChecked = { at: Date.now(), ok: run('gh', ['auth', 'status'], { env: ENV, timeout: 15_000, windowsHide: true }).then(() => true, () => false) };
  return ghChecked.ok;
};

// https://github.com/<owner>/<repo> of the origin remote, or null when it is elsewhere
export function githubOf(url: string | null) {
  const m = url?.trim().match(/github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

// What the Git tab shows of one worktree or normal repo checkout: its changed files,
// the lines added and removed, and where it stands with the remote.
export async function worktreeStatus(w: Worktree) {
  if (!existsSync(w.path)) return { ...w, missing: true as const };
  const curBranch = await tryGit(w.path, ['branch', '--show-current']);
  const detached = !curBranch;
  const files = new Map<string, GitFile>();
  const add = (f: GitFile) => {
    const was = files.get(f.path);
    files.set(f.path, was ? { ...was, added: was.added + f.added, removed: was.removed + f.removed, binary: was.binary || f.binary } : f);
  };
  if (w.kind === 'repo') {
    numstat((await tryGit(w.path, ['diff', '--numstat', '--no-renames', 'HEAD'])) ?? '').forEach(add);
  } else {
    // since where it left the base (three dots: the base moving on later is not counted), then what is not committed
    numstat((await tryGit(w.path, ['diff', '--numstat', '--no-renames', `${w.base}...HEAD`])) ?? '').forEach(add);
    numstat((await tryGit(w.path, ['diff', '--numstat', '--no-renames', 'HEAD'])) ?? '').forEach(add);
  }
  for (const f of ((await tryGit(w.path, ['ls-files', '--others', '--exclude-standard'])) ?? '').split('\n').filter(Boolean)) {
    const n = linesOf(path.join(w.path, f));
    if (n) add({ ...n, path: f });
  }
  const list = [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
  const upstream = await tryGit(w.path, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  const unpushed = upstream ? Number((await tryGit(w.path, ['rev-list', '--count', '@{u}..HEAD'])) ?? 0) : null; // null: never pushed
  const branch = curBranch || w.branch;
  const defaultBase = w.base ? w.base.replace(/^origin\//, '') : '';
  const commits =
    w.kind === 'repo'
      ? upstream
        ? unpushed ?? 0
        : w.base && !detached && branch !== defaultBase
          ? Number((await tryGit(w.path, ['rev-list', '--count', `${w.base}..HEAD`])) ?? 0)
          : 0
      : Number((await tryGit(w.path, ['rev-list', '--count', `${w.base}..HEAD`])) ?? 0);
  return {
    ...w,
    kind: (w.kind ?? 'worktree') as 'worktree' | 'repo',
    detached,
    branch,
    base: w.kind === 'repo' ? upstream ?? w.base : w.base,
    files: list,
    added: list.reduce((s, f) => s + f.added, 0),
    removed: list.reduce((s, f) => s + f.removed, 0),
    uncommitted: ((await tryGit(w.path, ['status', '--porcelain'])) ?? '').split('\n').filter(Boolean).length,
    commits,
    unpushed,
    github: githubOf(await tryGit(w.path, ['remote', 'get-url', 'origin'])),
    local: w.kind === 'repo' ? false : (await tryGit(w.path, ['show-ref', '--verify', '-q', `refs/heads/${w.base}`])) !== null, // squash goes into a branch of this computer
    gh: await ghReady(),
  };
}

const failed = (err: unknown) => (err as { stderr?: string }).stderr?.trim() || (err as Error).message;

export async function commitAll(w: Worktree, message: string) {
  try {
    await git(w.path, ['add', '-A']);
    await git(w.path, ['commit', '-m', message, '-m', TRAILER], 120_000); // the repository's hooks run: it is the user's commit
  } catch (err) {
    throw new HttpError(400, failed(err));
  }
}

export async function push(w: Worktree) {
  const cur = await tryGit(w.path, ['branch', '--show-current']);
  if (!cur) throw new HttpError(400, 'Detached HEAD: switch to a branch before pushing');
  try {
    await git(w.path, ['push', '-u', 'origin', cur], 120_000);
  } catch (err) {
    throw new HttpError(400, failed(err));
  }
}

// Pushes what is not pushed, then opens the pull request with gh; with no gh signed in, `open` is GitHub's page to
// open one. A pull request already there is given back.
export async function pullRequest(w: Worktree): Promise<{ url: string } | { open: string }> {
  const s = await worktreeStatus(w);
  if ('missing' in s) throw new HttpError(400, 'The worktree is gone');
  if (s.detached) throw new HttpError(400, 'Detached HEAD: switch to a branch before creating a pull request');
  if (!s.github) throw new HttpError(400, 'A pull request is made for a GitHub remote named origin; push the branch and open one on its site');
  const into = (w.base || '').replace(/^origin\//, ''); // the branch on GitHub
  if (w.kind === 'repo' && (!into || into === s.branch)) {
    throw new HttpError(400, 'Already on the default branch: switch to a feature branch or use a worktree to open a pull request');
  }
  if (s.unpushed !== 0) await push({ ...w, branch: s.branch });
  const targetBase = into || w.base.replace(/^origin\//, '');
  if (!s.gh) return { open: `${s.github}/compare/${encodeURIComponent(targetBase)}...${encodeURIComponent(s.branch)}?expand=1` };
  try {
    const out = (await run('gh', ['pr', 'create', '--base', targetBase, '--head', s.branch, '--fill'], { cwd: w.path, env: ENV, timeout: 120_000, windowsHide: true })).stdout;
    return { url: out.match(/https:\/\/\S+/g)?.at(-1) ?? out.trim() };
  } catch (err) {
    const msg = failed(err);
    const there = /already exists/i.test(msg) && msg.match(/https:\/\/\S+/)?.[0];
    if (there) return { url: there };
    throw new HttpError(400, msg);
  }
}

// What a commit message is written from: what is not committed (`branch`: all the branch did since its base), cut short
export async function diffFor(w: Worktree, branch = false) {
  const from = branch && w.base ? `${w.base}...HEAD` : 'HEAD';
  const stat = (await tryGit(w.path, ['diff', from, '--stat'])) ?? '';
  const diff = (await tryGit(w.path, ['diff', from])) ?? '';
  const added = branch ? '' : ((await tryGit(w.path, ['ls-files', '--others', '--exclude-standard'])) ?? '');
  return `${stat}\n${added ? `New files:\n${added}\n` : ''}\n${diff}`.slice(0, 6000);
}

// The agent prompt's line on its worktrees: where it is, and that pushing is the user's
export function worktreeNote(json: string | null | undefined) {
  const wts = distinct(parseWorktrees(json));
  if (!wts.length) return '';
  const each = wts.map((w) => `${w.path} on branch ${w.branch} (from ${w.base}; the user's own checkout ${w.repo} is not yours to change)`).join('; ');
  return `# Git worktree\nThis run works in its own git worktree: ${each}. Commit there when the user asks. Pushing and pull requests are the user's (the Git tab): do not push unless asked.`;
}

// Squash into the base, in the app (Crystal's way): the branch is put on top of the base as it is now (a conflict stops
// it, the branch as it was), its commits become one with `message`, and the base moves on to it, only forward: in the
// checkout that has the base, with a merge --ff-only that git refuses when it would overwrite changes there. A branch
// already pushed is merged with its pull request instead, so nothing needs a force push.
export async function squashInto(w: Worktree, message: string) {
  const s = await worktreeStatus(w);
  if ('missing' in s) throw new HttpError(400, 'The worktree is gone');
  if (!s.local) throw new HttpError(400, `${w.base} is not a branch on this computer: open a pull request instead`);
  if (s.uncommitted) throw new HttpError(400, 'Commit the changes first');
  if (s.unpushed !== null) throw new HttpError(400, 'This branch is pushed: merge its pull request instead');
  if (!s.commits) throw new HttpError(400, `Nothing to put into ${w.base}`);
  try {
    await git(w.path, ['rebase', w.base], 120_000);
  } catch (err) {
    const files = (await tryGit(w.path, ['diff', '--name-only', '--diff-filter=U'])) ?? '';
    await tryGit(w.path, ['rebase', '--abort']);
    throw new HttpError(409, `${w.branch} conflicts with ${w.base}${files ? ` in ${files.split('\n').join(', ')}` : ''}: nothing was changed. Ask the agent to merge ${w.base} into the branch, then try again. (${failed(err)})`);
  }
  const before = await git(w.path, ['rev-parse', 'HEAD']);
  await git(w.path, ['reset', '--soft', w.base]);
  try {
    await git(w.path, ['commit', '-m', message, '-m', TRAILER], 120_000);
  } catch (err) {
    await tryGit(w.path, ['reset', '--soft', before]); // the commits as they were
    throw new HttpError(400, failed(err));
  }
  // the checkout that has the base, if any: `worktree <path>` … `branch refs/heads/<base>` blocks
  const list = (await git(w.repo, ['worktree', 'list', '--porcelain'])).split(/\n\s*\n/);
  const holder = list.find((b) => b.split('\n').includes(`branch refs/heads/${w.base}`))?.match(/^worktree (.+)$/m)?.[1];
  try {
    if (holder) await git(holder, ['merge', '--ff-only', w.branch], 120_000);
    else await git(w.repo, ['fetch', '.', `${w.branch}:${w.base}`]); // no force: only forward
  } catch (err) {
    throw new HttpError(409, `The branch is one commit on top of ${w.base} now, but ${w.base} could not move to it: ${failed(err)}`);
  }
}

// At start: worktrees whose chat is gone (deleted while the app was stopped, or its removal cut short) are removed as a
// deleted chat's are, their work committed as WIP on their branch, which stays. One whose repository cannot be found is left.
export async function sweepWorktrees() {
  if (!existsSync(WORKTREES_DIR)) return;
  const live = new Set(all<{ id: string }>('SELECT id FROM conversations WHERE agent_worktrees IS NOT NULL').map((r) => r.id));
  for (const id of readdirSync(WORKTREES_DIR)) {
    if (live.has(id)) continue;
    const dir = path.join(WORKTREES_DIR, id);
    if (!statSync(dir).isDirectory()) continue;
    for (const name of readdirSync(dir)) {
      const wt = path.join(dir, name);
      const common = await tryGit(wt, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
      if (!common || path.basename(common) !== '.git') continue;
      const branch = (await tryGit(wt, ['branch', '--show-current'])) ?? '';
      await dropWorktrees([{ dir: '', repo: path.dirname(path.resolve(common)), path: wt, work: wt, branch, base: '' }], 'left by a deleted chat');
    }
    if (existsSync(dir) && !readdirSync(dir).length) rmdirSync(dir);
  }
}
