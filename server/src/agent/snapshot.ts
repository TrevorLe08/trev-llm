import { execFile } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from '../core/db.ts';

// Undo for agent runs: before each reply the folder is committed to a git repository of the app's own
// (data/agent-git/<conversation>), never the user's .git, and tagged with the reply's id; after it, again as `last-run-end`.
// Undo puts back the files the runs changed since that tag and deletes the ones they added.
const run = promisify(execFile);
const SKIP = ['.git/', 'node_modules/', '.venv/', '__pycache__/', 'dist/', 'build/', '.next/'];
const MAX_FILES = 20_000;
const MAX_BYTES = 500 * 1024 * 1024; // a bigger folder gets no snapshot: copying it would be slow and fill the disk
const MAX_FILE = 20 * 1024 * 1024; // a bigger file (a video, a dataset) is left out of the snapshot, so Undo does not touch it

export const gitDir = (conversationId: string) => path.join(DATA_DIR, 'agent-git', conversationId);

// Whether git can be run at all: without it no run can be undone, which the Agent page says before a task is given.
let gitFound: Promise<boolean> | undefined;
export const hasGit = () =>
  (gitFound ??= run('git', ['--version'], { windowsHide: true }).then(
    () => true,
    () => false,
  ));

const git = (conversationId: string, dir: string, args: string[]) =>
  run('git', ['--git-dir', gitDir(conversationId), '--work-tree', dir, '-c', 'core.autocrlf=false', '-c', 'user.name=Trev LLM agent', '-c', 'user.email=agent@trev.local', ...args], {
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
async function stage(conversationId: string, dir: string) {
  const big = bigFiles(dir);
  if (!big) throw new Error(`the folder has more than ${MAX_FILES} files or ${MAX_BYTES / 1024 / 1024} MB`);
  writeFileSync(path.join(gitDir(conversationId), 'info', 'exclude'), [...SKIP, ...literal(big)].join('\n') + '\n');
  await git(conversationId, dir, ['add', '-A']);
}

// One git job at a time per conversation: a review reading the folder must not meet a snapshot's index lock.
const queues = new Map<string, Promise<unknown>>();
function locked<T>(conversationId: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(conversationId) ?? Promise.resolve()).then(job, job);
  queues.set(conversationId, next.catch(() => {}));
  return next;
}

// Commits the folder as it is now under `tag`. Throws when it cannot (no git, folder too big): the run goes on without undo.
export const snapshot = (conversationId: string, dir: string, tag: string) => locked(conversationId, () => commit(conversationId, dir, tag));
async function commit(conversationId: string, dir: string, tag: string) {
  if (!existsSync(gitDir(conversationId))) await run('git', ['init', '-q', '--bare', gitDir(conversationId)], { windowsHide: true });
  await stage(conversationId, dir);
  await git(conversationId, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', tag]);
  await git(conversationId, dir, ['tag', '-f', tag]);
}

// The folder as the last run left it, so Undo can tell the runs' changes from the user's own later ones.
const END = 'last-run-end';
export const markEnd = (conversationId: string, dir: string) => snapshot(conversationId, dir, END);

// Path -> git status letter (A, M, D…) of the files that differ between two commits (`to` undefined: between `from`
// and what `git add -A` last put in the index, which is the folder as it is).
async function changes(conversationId: string, dir: string, from: string, to?: string) {
  const { stdout } = await git(conversationId, dir, ['diff', '--name-status', '-z', '--no-renames', ...(to ? [from, to] : ['--cached', from])]);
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

// Review: the replies of `tags` that have a snapshot, and what differs in the folder now from how it was before the
// reply `from` (default: the first of them). It is exactly what Undo of that reply would take back, plus the user's own
// later changes. `file`: also that file's diff, as git writes it.
export const review = (conversationId: string, dir: string, tags: string[], from?: string, file?: string) =>
  locked(conversationId, async () => {
    if (!existsSync(gitDir(conversationId))) return { runs: [] as string[], from: null, files: [] as Changed[] };
    const have = new Set((await git(conversationId, dir, ['tag', '-l'])).stdout.split(/\r?\n/));
    const runs = tags.filter((t) => have.has(t));
    const base = from && runs.includes(from) ? from : runs[0];
    if (!base) return { runs, from: null, files: [] as Changed[] };
    await stage(conversationId, dir); // the index is this repository's own: the user's git never sees it
    const status = await changes(conversationId, dir, base);
    const lines = new Map<string, [number, number]>();
    for (const row of (await git(conversationId, dir, ['diff', '--numstat', '-z', '--no-renames', '--cached', base])).stdout.split('\0')) {
      const m = /^(\d+)\t(\d+)\t([\s\S]+)$/.exec(row); // a binary file has "-" for both
      if (m) lines.set(m[3], [+m[1], +m[2]]);
    }
    const files = [...status].map(([p, s]): Changed => ({ path: p, status: s, add: lines.get(p)?.[0], del: lines.get(p)?.[1] })).sort((a, b) => a.path.localeCompare(b.path));
    if (!file) return { runs, from: base, files };
    const { stdout } = await git(conversationId, dir, ['--literal-pathspecs', 'diff', '--no-renames', '--no-color', '--cached', base, '--', file]);
    return { runs, from: base, files, patch: stdout.length > MAX_PATCH ? `${stdout.slice(0, MAX_PATCH)}\n…[the diff is longer: only its start is shown]` : stdout };
  });

// Undoes what the runs since `tag` did: files they changed or deleted come back, files they added are deleted.
// A file the user changed after the last run is kept as it is (`kept`), so Undo never throws away the user's work.
// Files the folder's .gitignore leaves out, and the skipped folders, are not touched. `only`: just these files.
export const undo = (conversationId: string, dir: string, tag: string, only?: string[]) => locked(conversationId, () => goBack(conversationId, dir, tag, only));
async function goBack(conversationId: string, dir: string, tag: string, only?: string[]) {
  if (!existsSync(gitDir(conversationId))) throw new Error('This run has no snapshot to go back to');
  await git(conversationId, dir, ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]).catch(() => {
    throw new Error('This reply has no snapshot to go back to');
  });
  // No end mark after `tag` (its mark failed, a run from before marks existed): the runs' changes cannot be told from the
  // user's later ones, so all of them are kept, unless the user picked the files (`only`) after seeing their diff.
  const ended = await git(conversationId, dir, ['merge-base', '--is-ancestor', tag, END]).then(
    () => true,
    () => false,
  );
  await stage(conversationId, dir);
  await git(conversationId, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', `before undo of ${tag}`]);
  const byRuns = await changes(conversationId, dir, tag, ended ? END : 'HEAD');
  const byUser = ended ? await changes(conversationId, dir, END, 'HEAD') : new Map<string, string>();
  const restored: string[] = [];
  const removed: string[] = [];
  const kept: string[] = [];
  const sinceTag = ended ? await changes(conversationId, dir, tag, 'HEAD') : byRuns; // a file already as it was at `tag` needs nothing (undone one by one before)
  for (const [f, status] of byRuns) if (sinceTag.has(f) && (!only || only.includes(f))) (byUser.has(f) || (!ended && !only) ? kept : status === 'A' ? removed : restored).push(f);
  for (const f of removed) rmSync(path.join(dir, f), { force: true });
  if (restored.length) {
    // a list file, not arguments: Windows caps a command line at 32k characters
    const list = path.join(gitDir(conversationId), 'undo-paths');
    writeFileSync(list, restored.join('\0'));
    await git(conversationId, dir, ['--literal-pathspecs', 'checkout', tag, `--pathspec-from-file=${list}`, '--pathspec-file-nul']);
  }
  // The runs since `tag` are undone, so as far as runs go the folder is as it was at `tag`; what differs from it now is the user's.
  // After undoing some files only, the mark stays: the other files still hold the runs' work.
  // Without a mark nothing was undone: the files stay the runs' for an undo the user picks them for.
  if (!only && ended) await git(conversationId, dir, ['tag', '-f', END, tag]);
  return { restored, removed, kept };
}

export const dropSnapshots = (conversationId: string) => rmSync(gitDir(conversationId), { recursive: true, force: true });
