import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from '../core/db.ts';
import { HttpError, isSafeId } from '../core/http.ts';
import { workspaceRoots, type WorkspaceRoot } from './tools.ts';

// Undo for agent runs: before each reply the folder is committed to a git repository of the app's own
// (data/agent-git/<conversation>), never the user's .git, and tagged with the reply's id; after it, again as `last-run-end`.
// Multi-folder runs keep one bare git repository per root under data/agent-git/<conversation>/roots/<hash>.
// Undo puts back the files the runs changed since that tag and deletes the ones they added.
const run = promisify(execFile);
const SKIP = ['.git/', 'node_modules/', '.venv/', '__pycache__/', 'dist/', 'build/', '.next/'];
const MAX_FILES = 20_000;
const MAX_BYTES = 500 * 1024 * 1024; // a bigger folder gets no snapshot: copying it would be slow and fill the disk
const MAX_FILE = 20 * 1024 * 1024; // a bigger file (a video, a dataset) is left out of the snapshot, so Undo does not touch it

const AGENT_GIT_DIR = path.resolve(DATA_DIR, 'agent-git');
export const gitDir = (conversationId: string) => {
  if (!isSafeId(conversationId)) throw new HttpError(400, 'Invalid conversation id');
  const dir = path.resolve(AGENT_GIT_DIR, conversationId);
  if (path.dirname(dir) !== AGENT_GIT_DIR) throw new HttpError(400, 'Invalid conversation id');
  return dir;
};

const samePath = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const hashDir = (dir: string) => createHash('sha1').update(process.platform === 'win32' ? dir.toLowerCase() : dir).digest('hex').slice(0, 12);

// Resolves the bare git repository path for `dir` inside `gitDir(conversationId)`.
// Single-folder runs keep the legacy bare repository directly at `gitDir(conversationId)`.
function repoDirFor(conversationId: string, dir: string, allDirs: string[]) {
  const base = gitDir(conversationId);
  if (existsSync(path.join(base, 'HEAD'))) {
    const primaryFile = path.join(base, 'primary-dir');
    const primary = existsSync(primaryFile) ? readFileSync(primaryFile, 'utf8').trim() : allDirs[0];
    if (primary && samePath(primary, dir)) return base;
    return path.join(base, 'roots', hashDir(dir));
  }
  if (!existsSync(base) && allDirs.length === 1) return base;
  return path.join(base, 'roots', hashDir(dir));
}

// Whether git can be run at all: without it no run can be undone, which the Agent page says before a task is given.
let gitFound: Promise<boolean> | undefined;
export const hasGit = () =>
  (gitFound ??= run('git', ['--version'], { windowsHide: true }).then(
    () => true,
    () => false,
  ));

const git = (repoDir: string, dir: string, args: string[]) =>
  run('git', ['--git-dir', repoDir, '--work-tree', dir, '-c', 'core.autocrlf=false', '-c', 'user.name=Trev LLM agent', '-c', 'user.email=agent@trev.local', ...args], {
    cwd: dir,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });

// The files over MAX_FILE (paths from `dir`, with /), or null when the rest is too much to copy: files and bytes outside
// the skipped folders.
function bigFiles(dir: string) {
  let files = 0;
  let bytes = 0;
  const big: string[] = [];
  const go = (d: string): boolean => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!SKIP.includes(`${e.name}/`) && !go(full)) return false;
        continue;
      }
      const size = lstatSync(full).size; // a link's own size: git keeps the link, and a broken one does not throw
      if (size > MAX_FILE) big.push(path.relative(dir, full).split(path.sep).join('/'));
      else if (++files > MAX_FILES || (bytes += size) > MAX_BYTES) return false;
    }
    return true;
  };
  return go(dir) ? big : null;
}

// git exclude lines for exactly these files: anchored at the folder, with git's pattern characters escaped
const literal = (files: string[]) => files.map((f) => `/${f.replace(/([\\*?[\]!#])/g, '\\$1')}`);

// The folder as it is now into the index. Big files are looked for each time: one that appeared since the last snapshot
// (a model, a video) would otherwise be copied whole into the app's data.
async function stage(repoDir: string, dir: string) {
  const big = bigFiles(dir);
  if (!big) throw new Error(`the folder has more than ${MAX_FILES} files or ${MAX_BYTES / 1024 / 1024} MB`);
  writeFileSync(path.join(repoDir, 'info', 'exclude'), [...SKIP, ...literal(big)].join('\n') + '\n');
  await git(repoDir, dir, ['add', '-A']);
}

// One git job at a time per conversation: a review reading the folder must not meet a snapshot's index lock.
const queues = new Map<string, Promise<unknown>>();
const dropped = new Set<string>();
function locked<T>(conversationId: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(conversationId) ?? Promise.resolve();
  const next = prev.then(job, job);
  const tail = next.catch(() => {}).finally(() => {
    if (queues.get(conversationId) === tail) queues.delete(conversationId);
  });
  queues.set(conversationId, tail);
  return next;
}

const dirList = (dirs: string | string[]) => (Array.isArray(dirs) ? dirs : dirs ? [dirs] : []).filter(Boolean);

// Commits the folder(s) as they are now under `tag` (and `also`). Throws when it cannot (no git, folder too big): the run
// goes on without undo.
export const snapshot = (conversationId: string, dirs: string | string[], tag: string, also?: string) =>
  locked(conversationId, async () => {
    if (dropped.has(conversationId)) return;
    const list = dirList(dirs);
    for (const dir of list) {
      if (!existsSync(dir)) continue;
      await commit(conversationId, repoDirFor(conversationId, dir, list), dir, tag, also);
    }
  });
async function commit(conversationId: string, repoDir: string, dir: string, tag: string, also?: string) {
  if (!existsSync(path.join(repoDir, 'HEAD'))) {
    mkdirSync(path.dirname(repoDir), { recursive: true });
    await run('git', ['init', '-q', '--bare', repoDir], { windowsHide: true });
    if (repoDir === gitDir(conversationId)) writeFileSync(path.join(repoDir, 'primary-dir'), dir);
  }
  await stage(repoDir, dir);
  await git(repoDir, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', tag]);
  await git(repoDir, dir, ['tag', '-f', tag]);
  if (also) await git(repoDir, dir, ['tag', '-f', also]);
}

// The folder as the last run left it, so Undo can tell the runs' changes from the user's own later ones; also tagged
// `<reply>.end`, so that reply alone can be undone later. After a step that may have changed files, `<reply>.s<n>`: the
// folder as step n left it (n counts the reply's steps that called tools), for Go back to a step.
const END = 'last-run-end';
export const markEnd = (conversationId: string, dirs: string | string[], replyId?: string) => snapshot(conversationId, dirs, END, replyId && `${replyId}.end`);
export const stepTag = (replyId: string, step: number) => `${replyId}.s${step}`;
// The steps of a reply that can be gone back to (runs from before step snapshots have none).
export const replySteps = (conversationId: string, dirs: string | string[], replyId: string) =>
  locked(conversationId, async () => {
    const list = dirList(dirs);
    const steps = new Set<number>();
    for (const dir of list) {
      const repoDir = repoDirFor(conversationId, dir, list);
      if (!existsSync(path.join(repoDir, 'HEAD'))) continue;
      for (const t of (await git(repoDir, dir, ['tag', '-l', `${replyId}.s*`])).stdout.split(/\r?\n/)) {
        const n = Number(t.slice(replyId.length + 2));
        if (t.startsWith(`${replyId}.s`) && Number.isInteger(n) && n > 0) steps.add(n);
      }
    }
    return [...steps].sort((a, b) => a - b);
  });
// Steps that only read or talk: no snapshot after them. The page shows Go back on the other steps (client StepsGroup).
export const READ_ONLY_TOOL = /^(?:ws_list|ws_read|ws_search|command_output|command_wait|command_remove|sub_agent_wait|sub_agent_close|todo_write|exit_plan_mode|enter_plan_mode|finish|ask_user|web_\w+|browser_\w+|screenshot|mcp_schema|tool_schema|ui_format)$/;

// Path -> git status letter (A, M, D…) of the files that differ between two commits (`to` undefined: between `from`
// and what `git add -A` last put in the index, which is the folder as it is).
async function changes(repoDir: string, dir: string, from: string, to?: string) {
  const { stdout } = await git(repoDir, dir, ['diff', '--name-status', '-z', '--no-renames', ...(to ? [from, to] : ['--cached', from])]);
  const parts = stdout.split('\0').filter(Boolean);
  const out = new Map<string, string>();
  for (let i = 0; i + 1 < parts.length; i += 2) out.set(parts[i + 1], parts[i]);
  return out;
}

const MAX_PATCH = 400_000; // characters of one file's diff sent to the page
export interface Changed {
  path: string;
  status: string; // git's letter: A added, M changed, D deleted
  add?: number; // lines; none for a binary file
  del?: number;
}

async function rootChanges(repoDir: string, dir: string, base: string) {
  await stage(repoDir, dir); // the index is this repository's own: the user's git never sees it
  const status = await changes(repoDir, dir, base);
  const lines = new Map<string, [number, number]>();
  for (const row of (await git(repoDir, dir, ['diff', '--numstat', '-z', '--no-renames', '--cached', base])).stdout.split('\0')) {
    const m = /^(\d+)\t(\d+)\t([\s\S]+)$/.exec(row); // a binary file has "-" for both
    if (m) lines.set(m[3], [+m[1], +m[2]]);
  }
  return [...status].map(([p, s]): Changed => ({ path: p, status: s, add: lines.get(p)?.[0], del: lines.get(p)?.[1] }));
}

// Review: the replies of `tags` that have a snapshot, and what differs in the folder now from how it was before the
// reply `from` (default: the first of them). It is exactly what Undo of that reply would take back, plus the user's own
// later changes. `file`: also that file's diff, as git writes it.
export const review = (conversationId: string, dirs: string | string[], tags: string[], from?: string, file?: string) =>
  locked(conversationId, async () => {
    const roots = workspaceRoots(dirs);
    if (!roots.length) return { runs: [] as string[], from: null, files: [] as Changed[] };
    const allDirs = roots.map((r) => r.dir);
    if (roots.length === 1) {
      const dir = roots[0].dir;
      const repoDir = repoDirFor(conversationId, dir, allDirs);
      if (!existsSync(path.join(repoDir, 'HEAD'))) return { runs: [] as string[], from: null, files: [] as Changed[] };
      const have = new Set((await git(repoDir, dir, ['tag', '-l'])).stdout.split(/\r?\n/));
      const runs = tags.filter((t) => have.has(t));
      const base = from && runs.includes(from) ? from : runs[0];
      if (!base) return { runs, from: null, files: [] as Changed[] };
      const files = (await rootChanges(repoDir, dir, base)).sort((a, b) => a.path.localeCompare(b.path));
      if (!file) return { runs, from: base, files };
      const { stdout } = await git(repoDir, dir, ['--literal-pathspecs', 'diff', '--no-renames', '--no-color', '--cached', base, '--', file]);
      return { runs, from: base, files, patch: stdout.length > MAX_PATCH ? `${stdout.slice(0, MAX_PATCH)}\n…[the diff is longer: only its start is shown]` : stdout };
    }
    const rootState = await Promise.all(
      roots.map(async (r) => {
        const repoDir = repoDirFor(conversationId, r.dir, allDirs);
        if (!existsSync(path.join(repoDir, 'HEAD')) || !existsSync(r.dir)) return { r, repoDir, tags: new Set<string>() };
        const t = new Set((await git(repoDir, r.dir, ['tag', '-l'])).stdout.split(/\r?\n/));
        return { r, repoDir, tags: t };
      }),
    );
    const have = new Set(rootState.flatMap((s) => [...s.tags]));
    const runs = tags.filter((t) => have.has(t));
    const base = from && runs.includes(from) ? from : runs[0];
    if (!base) return { runs, from: null, files: [] as Changed[] };
    const files: Changed[] = [];
    for (const s of rootState) {
      if (!s.tags.has(base)) continue;
      for (const c of await rootChanges(s.repoDir, s.r.dir, base)) files.push({ ...c, path: `${s.r.name}/${c.path}` });
    }
    files.sort((a, b) => a.path.localeCompare(b.path));
    if (!file) return { runs, from: base, files };
    const hit = rootState.find((s) => file.startsWith(`${s.r.name}/`) && s.tags.has(base));
    if (!hit) return { runs, from: base, files, patch: '' };
    const relFile = file.slice(hit.r.name.length + 1);
    const { stdout } = await git(hit.repoDir, hit.r.dir, ['--literal-pathspecs', 'diff', '--no-renames', '--no-color', '--cached', base, '--', relFile]);
    return { runs, from: base, files, patch: stdout.length > MAX_PATCH ? `${stdout.slice(0, MAX_PATCH)}\n…[the diff is longer: only its start is shown]` : stdout };
  });

// Undoes what the runs since `tag` did: files they changed or deleted come back, files they added are deleted.
// A file the user changed after the last run is kept as it is (`kept`), so Undo never throws away the user's work.
// Files the folder's .gitignore leaves out, and the skipped folders, are not touched. `only`: just these files.
// `until`: only what was done from `tag` to the first of these tags there is (one reply alone, the later ones kept).
export const undo = (conversationId: string, dirs: string | string[], tag: string, only?: string[], until?: string[]) =>
  locked(conversationId, async () => {
    const roots = workspaceRoots(dirs);
    if (!roots.length) throw new Error('This run has no snapshot to go back to');
    const allDirs = roots.map((r) => r.dir);
    if (roots.length === 1) return goBack(repoDirFor(conversationId, roots[0].dir, allDirs), roots[0].dir, tag, only, until);
    const prefix = (name: string, list: string[]) => list.map((p) => `${name}/${p}`);
    const out = { restored: [] as string[], removed: [] as string[], kept: [] as string[] };
    if (only) {
      const grouped = new Map<WorkspaceRoot, string[]>();
      for (const p of only) {
        const root = roots.find((r) => p.startsWith(`${r.name}/`));
        if (!root) throw new Error(`Path "${p}" does not belong to any project folder`);
        grouped.set(root, [...(grouped.get(root) ?? []), p.slice(root.name.length + 1)]);
      }
      for (const [r, paths] of grouped) {
        const res = await goBack(repoDirFor(conversationId, r.dir, allDirs), r.dir, tag, paths, until);
        out.restored.push(...prefix(r.name, res.restored));
        out.removed.push(...prefix(r.name, res.removed));
        out.kept.push(...prefix(r.name, res.kept));
      }
      return out;
    }
    let any = false;
    for (const r of roots) {
      const repoDir = repoDirFor(conversationId, r.dir, allDirs);
      if (!existsSync(path.join(repoDir, 'HEAD'))) continue;
      if (!(await tagged(repoDir, r.dir, tag))) continue;
      any = true;
      const res = await goBack(repoDir, r.dir, tag, undefined, until);
      out.restored.push(...prefix(r.name, res.restored));
      out.removed.push(...prefix(r.name, res.removed));
      out.kept.push(...prefix(r.name, res.kept));
    }
    if (!any) throw new Error('This reply has no snapshot to go back to');
    return out;
  });

const tagged = (repoDir: string, dir: string, tag: string) =>
  git(repoDir, dir, ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]).then(
    () => true,
    () => false,
  );

async function goBack(repoDir: string, dir: string, tag: string, only?: string[], until?: string[]) {
  if (!existsSync(path.join(repoDir, 'HEAD'))) throw new Error('This run has no snapshot to go back to');
  if (!(await tagged(repoDir, dir, tag))) throw new Error('This reply has no snapshot to go back to');
  // one reply alone: what it did is what changed from `tag` to its end; what changed after (later runs, the user) is kept
  let end: string | undefined;
  for (const t of until ?? []) if (!end && (await tagged(repoDir, dir, t))) end = t;
  if (until && !end) throw new Error('The end of this reply was not saved, so it cannot be undone alone');
  // No end mark after `tag` (its mark failed, a run from before marks existed): the runs' changes cannot be told from the
  // user's later ones, so all of them are kept, unless the user picked the files (`only`) after seeing their diff.
  const ended =
    !!end ||
    (await git(repoDir, dir, ['merge-base', '--is-ancestor', tag, END]).then(
      () => true,
      () => false,
    ));
  await stage(repoDir, dir);
  await git(repoDir, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', `before undo of ${tag}`]);
  const stop = end ?? (ended ? END : 'HEAD');
  const byRuns = await changes(repoDir, dir, tag, stop);
  const byUser = ended ? await changes(repoDir, dir, stop, 'HEAD') : new Map<string, string>();
  const restored: string[] = [];
  const removed: string[] = [];
  const kept: string[] = [];
  const sinceTag = ended ? await changes(repoDir, dir, tag, 'HEAD') : byRuns; // a file already as it was at `tag` needs nothing (undone one by one before)
  for (const [f, status] of byRuns) if (sinceTag.has(f) && (!only || only.includes(f))) (byUser.has(f) || (!ended && !only) ? kept : status === 'A' ? removed : restored).push(f);
  for (const f of removed) rmSync(path.join(dir, f), { recursive: true, force: true });
  if (restored.length) {
    // a list file, not arguments: Windows caps a command line at 32k characters
    const list = path.join(repoDir, 'undo-paths');
    writeFileSync(list, restored.join('\0'));
    await git(repoDir, dir, ['--literal-pathspecs', 'checkout', tag, `--pathspec-from-file=${list}`, '--pathspec-file-nul']);
  }
  // The runs since `tag` are undone, so as far as runs go the folder is as it was at `tag`; what differs from it now is the user's.
  // After undoing some files only, the mark stays: the other files still hold the runs' work.
  // Without a mark nothing was undone: the files stay the runs' for an undo the user picks them for.
  // A reply undone alone leaves the later runs' work: the mark stays.
  if (!only && ended && !end) await git(repoDir, dir, ['tag', '-f', END, tag]);
  return { restored, removed, kept };
}

export const dropSnapshots = (conversationId: string) => {
  if (!isSafeId(conversationId)) return;
  dropped.add(conversationId);
  if (dropped.size > 1000) dropped.delete(dropped.values().next().value!);
  if (!queues.has(conversationId)) {
    rmSync(gitDir(conversationId), { recursive: true, force: true });
    return;
  }
  void locked(conversationId, async () => {
    rmSync(gitDir(conversationId), { recursive: true, force: true });
  });
};
