import { execFile } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
      const size = statSync(full).size;
      if (size > MAX_FILE) big.push(path.relative(dir, full).split(path.sep).join('/'));
      else if (++files > MAX_FILES || (bytes += size) > MAX_BYTES) return false;
    }
    return true;
  };
  return go(dir) ? big : null;
}

// git exclude lines for exactly these files: anchored at the folder, with git's pattern characters escaped
const literal = (files: string[]) => files.map((f) => `/${f.replace(/([\\*?[\]!#])/g, '\\$1')}`);

// Commits the folder as it is now under `tag`. Throws when it cannot (no git, folder too big): the run goes on without undo.
export async function snapshot(conversationId: string, dir: string, tag: string) {
  const big = bigFiles(dir);
  if (!big) throw new Error(`the folder has more than ${MAX_FILES} files or ${MAX_BYTES / 1024 / 1024} MB`);
  if (!existsSync(gitDir(conversationId))) await run('git', ['init', '-q', '--bare', gitDir(conversationId)], { windowsHide: true });
  writeFileSync(path.join(gitDir(conversationId), 'info', 'exclude'), [...SKIP, ...literal(big)].join('\n') + '\n'); // big files change between runs
  await git(conversationId, dir, ['add', '-A']);
  await git(conversationId, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', tag]);
  await git(conversationId, dir, ['tag', '-f', tag]);
}

// The folder as the last run left it, so Undo can tell the runs' changes from the user's own later ones.
const END = 'last-run-end';
export const markEnd = (conversationId: string, dir: string) => snapshot(conversationId, dir, END);

// Path -> git status letter (A, M, D…) of the files that differ between two commits.
async function changes(conversationId: string, dir: string, from: string, to: string) {
  const { stdout } = await git(conversationId, dir, ['diff', '--name-status', '-z', '--no-renames', from, to]);
  const parts = stdout.split('\0').filter(Boolean);
  const out = new Map<string, string>();
  for (let i = 0; i + 1 < parts.length; i += 2) out.set(parts[i + 1], parts[i]);
  return out;
}

// Undoes what the runs since `tag` did: files they changed or deleted come back, files they added are deleted.
// A file the user changed after the last run is kept as it is (`kept`), so Undo never throws away the user's work.
// Files the folder's .gitignore leaves out, and the skipped folders, are not touched. `only`: just these files.
export async function undo(conversationId: string, dir: string, tag: string, only?: string[]) {
  if (!existsSync(gitDir(conversationId))) throw new Error('This run has no snapshot to go back to');
  await git(conversationId, dir, ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]).catch(() => {
    throw new Error('This reply has no snapshot to go back to');
  });
  // no end mark after `tag` (a run from before marks existed, or its mark failed): everything since counts as the runs'
  const ended = await git(conversationId, dir, ['merge-base', '--is-ancestor', tag, END]).then(
    () => true,
    () => false,
  );
  await git(conversationId, dir, ['add', '-A']);
  await git(conversationId, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', `before undo of ${tag}`]);
  const byRuns = await changes(conversationId, dir, tag, ended ? END : 'HEAD');
  const byUser = ended ? await changes(conversationId, dir, END, 'HEAD') : new Map<string, string>();
  const restored: string[] = [];
  const removed: string[] = [];
  const kept: string[] = [];
  const sinceTag = ended ? await changes(conversationId, dir, tag, 'HEAD') : byRuns; // a file already as it was at `tag` needs nothing (undone one by one before)
  for (const [f, status] of byRuns) if (sinceTag.has(f) && (!only || only.includes(f))) (byUser.has(f) ? kept : status === 'A' ? removed : restored).push(f);
  for (const f of removed) rmSync(path.join(dir, f), { force: true });
  if (restored.length) {
    // a list file, not arguments: Windows caps a command line at 32k characters
    const list = path.join(gitDir(conversationId), 'undo-paths');
    writeFileSync(list, restored.join('\0'));
    await git(conversationId, dir, ['--literal-pathspecs', 'checkout', tag, `--pathspec-from-file=${list}`, '--pathspec-file-nul']);
  }
  // The runs since `tag` are undone, so as far as runs go the folder is as it was at `tag`; what differs from it now is the user's.
  // After undoing some files only, the mark stays: the other files still hold the runs' work.
  if (!only) await git(conversationId, dir, ['tag', '-f', END, tag]);
  return { restored, removed, kept };
}

export const dropSnapshots = (conversationId: string) => rmSync(gitDir(conversationId), { recursive: true, force: true });
