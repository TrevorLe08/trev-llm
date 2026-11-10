import { execFile } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from '../core/db.ts';

// Undo for agent runs: before each reply the folder is committed to a git repository of the app's own
// (data/agent-git/<conversation>), never the user's .git, and tagged with the reply's id. Undo puts back every file
// changed since that tag and deletes the files added since.
const run = promisify(execFile);
const SKIP = ['.git/', 'node_modules/', '.venv/', '__pycache__/', 'dist/', 'build/', '.next/'];
const MAX_FILES = 20_000;
const MAX_BYTES = 500 * 1024 * 1024; // a bigger folder gets no snapshot: copying it would be slow and fill the disk

export const gitDir = (conversationId: string) => path.join(DATA_DIR, 'agent-git', conversationId);

const git = (conversationId: string, dir: string, args: string[]) =>
  run('git', ['--git-dir', gitDir(conversationId), '--work-tree', dir, '-c', 'core.autocrlf=false', '-c', 'user.name=Trev AI agent', '-c', 'user.email=agent@trev.local', ...args], {
    cwd: dir,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });

// Whether the folder is small enough to copy: files and bytes outside the skipped folders.
function small(dir: string) {
  let files = 0;
  let bytes = 0;
  const go = (d: string): boolean => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP.includes(`${e.name}/`) && !go(path.join(d, e.name))) return false;
      } else if (++files > MAX_FILES || (bytes += statSync(path.join(d, e.name)).size) > MAX_BYTES) return false;
    }
    return true;
  };
  return go(dir);
}

// Commits the folder as it is now under `tag`. Throws when it cannot (no git, folder too big): the run goes on without undo.
export async function snapshot(conversationId: string, dir: string, tag: string) {
  if (!small(dir)) throw new Error(`the folder has more than ${MAX_FILES} files or ${MAX_BYTES / 1024 / 1024} MB`);
  if (!existsSync(gitDir(conversationId))) {
    await run('git', ['init', '-q', '--bare', gitDir(conversationId)], { windowsHide: true });
    writeFileSync(path.join(gitDir(conversationId), 'info', 'exclude'), SKIP.join('\n') + '\n');
  }
  await git(conversationId, dir, ['add', '-A']);
  await git(conversationId, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', tag]);
  await git(conversationId, dir, ['tag', '-f', tag]);
}

// Puts the folder back as it was at `tag`: files changed or deleted since come back, files added since are deleted.
// Files the folder's .gitignore leaves out, and the skipped folders, are not touched.
export async function undo(conversationId: string, dir: string, tag: string) {
  if (!existsSync(gitDir(conversationId))) throw new Error('This run has no snapshot to go back to');
  await git(conversationId, dir, ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]).catch(() => {
    throw new Error('This reply has no snapshot to go back to');
  });
  await git(conversationId, dir, ['add', '-A']);
  await git(conversationId, dir, ['commit', '-q', '--allow-empty', '--no-verify', '-m', `before undo of ${tag}`]);
  const { stdout } = await git(conversationId, dir, ['diff', '--name-status', '-z', '--no-renames', tag, 'HEAD']);
  const parts = stdout.split('\0').filter(Boolean);
  const restored: string[] = [];
  const removed: string[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) (parts[i] === 'A' ? removed : restored).push(parts[i + 1]);
  for (const f of removed) rmSync(path.join(dir, f), { force: true });
  if (restored.length) await git(conversationId, dir, ['checkout', tag, '--', '.']); // "." not the list: Windows caps a command line at 32k characters
  await git(conversationId, dir, ['add', '-A']); // the index follows the folder again, for the next snapshot
  return { restored, removed };
}

export const dropSnapshots = (conversationId: string) => rmSync(gitDir(conversationId), { recursive: true, force: true });
