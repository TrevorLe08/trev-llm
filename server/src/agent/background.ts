import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { noAnsi } from '../tools/skills.ts';

// Commands an agent left running (a dev server, a watcher), as Claude Code's background Bash and DeepSeek Harness's
// jobs: run_command with `background` starts one, command_output reads what it printed since the last read,
// command_stop ends it (agent/tools.ts). One belongs to a working folder and outlives the reply that started it (the
// user may want the server left up); Stop on that reply and the app's exit end it.
const KEEP = 200_000; // characters of output kept per command: the latest
const SHOWN = 10_000; // characters one read returns: the latest
const MAX_RUNNING = 5; // per folder
const SETTLE_MS = 200; // after the first new output, so one read gets the lines that come together

interface Bg {
  id: string;
  dir: string;
  command: string;
  child: ChildProcess;
  out: string;
  seen: number; // characters of `out` already given to the model
  code: number | string | null; // null: still running
  startedAt: number;
  endedAt?: number;
  wake: Set<() => void>; // reads waiting for output or the end
}
const jobs = new Map<string, Bg>();
let last = 0;

// The whole tree: a dev server is a child of the shell that started it.
function kill(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true });
  else {
    try {
      process.kill(-child.pid, 'SIGTERM'); // its process group (spawned detached)
    } catch {
      child.kill();
    }
  }
}
process.on('exit', () => jobs.forEach((j) => kill(j.child)));

const secs = (j: Bg) => Math.round(((j.endedAt ?? Date.now()) - j.startedAt) / 1000);
const state = (j: Bg) => (j.code === null ? `running for ${secs(j)} s` : `ended after ${secs(j)} s, exit code: ${j.code}`);
const keyOf = (d: string) => (process.platform === 'win32' ? d.toLowerCase() : d);
const mine = (dirs: string | string[]) => {
  const set = new Set((Array.isArray(dirs) ? dirs : [dirs]).map(keyOf));
  return [...jobs.values()].filter((j) => set.has(keyOf(j.dir)));
};
const inDirs = (dirs: string | string[], dir: string) => {
  const k = keyOf(dir);
  return (Array.isArray(dirs) ? dirs : [dirs]).some((d) => keyOf(d) === k);
};
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done) => {
    // the listener goes when the wait ends: a run's signal would otherwise collect one per wait (Node warns past 10)
    const end = () => (clearTimeout(timer), signal?.removeEventListener('abort', end), done());
    const timer = setTimeout(end, ms);
    signal?.addEventListener('abort', end, { once: true });
  });

function find(dirs: string | string[], id: unknown) {
  const j = jobs.get(String(id ?? '').trim());
  if (!j || !inDirs(dirs, j.dir)) throw new Error(`No background command ${String(id)} in this folder. ${listBackground(dirs)}`);
  return j;
}

// Starts `command` (already wrapped for the shell as cmd + args) and returns its id; `signal`: the reply's Stop.
export function startBackground(dir: string, command: string, cmd: string, args: string[], env: NodeJS.ProcessEnv, signal?: AbortSignal) {
  const running = mine(dir).filter((j) => j.code === null);
  if (running.length >= MAX_RUNNING) throw new Error(`${MAX_RUNNING} background commands already run in this folder (${running.map((j) => j.id).join(', ')}): stop one with command_stop first.`);
  for (const j of mine(dir)) if (j.code !== null && j.seen >= j.out.length) jobs.delete(j.id); // ended and read to its end
  const child = spawn(cmd, args, { cwd: dir, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  const job: Bg = { id: `bg${++last}`, dir, command, child, out: '', seen: 0, code: null, startedAt: Date.now(), wake: new Set() };
  const woke = () => job.wake.forEach((w) => w());
  const add = (text: string) => {
    job.out += noAnsi(text); // shortcut: a colour code split across two chunks stays; the page strips it again
    const over = job.out.length - KEEP;
    if (over > 0) {
      job.out = job.out.slice(over);
      job.seen = Math.max(0, job.seen - over);
    }
    woke();
  };
  const stop = () => kill(child);
  const ended = (code: number | string) => {
    if (job.code !== null) return;
    job.code = code;
    job.endedAt = Date.now();
    signal?.removeEventListener('abort', stop);
    woke();
  };
  for (const s of [child.stdout!, child.stderr!]) s.setEncoding('utf8').on('data', add);
  child.on('error', (err) => (add(`\n${err.message}\n`), ended('could not start')));
  child.on('close', (code, sig) => ended(code ?? sig ?? 1));
  signal?.addEventListener('abort', stop, { once: true });
  jobs.set(job.id, job);
  return job.id;
}

// What a command printed since the last read and how it stands, waiting up to `waitMs` for something new or its end.
export async function readBackground(dirs: string | string[], id: unknown, waitMs = 0, signal?: AbortSignal) {
  const j = find(dirs, id);
  if (waitMs > 0 && j.code === null && j.seen >= j.out.length) {
    await new Promise<void>((done) => {
      const end = () => {
        clearTimeout(timer);
        j.wake.delete(end);
        signal?.removeEventListener('abort', end);
        done();
      };
      const timer = setTimeout(end, waitMs);
      j.wake.add(end);
      signal?.addEventListener('abort', end, { once: true });
    });
    if (j.code === null) await sleep(SETTLE_MS, signal);
  }
  const fresh = j.out.slice(j.seen);
  j.seen = j.out.length;
  const shown = fresh.length > SHOWN ? `…[earlier output cut]\n${fresh.slice(-SHOWN)}` : fresh;
  return `[${j.id}] ${state(j)} · ${j.command}\n${shown.trim() || (j.code === null ? '(nothing new: read again later, with wait_s to wait for it)' : '(no more output)')}`;
}

export function listBackground(dirs: string | string[]) {
  const list = mine(dirs);
  return list.length ? `Background commands of this folder:\n${list.map((j) => `- ${j.id}: ${state(j)} · ${j.command}`).join('\n')}` : 'No background command was started in this folder.';
}

// Ends a command with all it started, and gives what it printed last.
export async function stopBackground(dirs: string | string[], id: unknown) {
  const j = find(dirs, id);
  const was = j.code === null;
  kill(j.child);
  for (let i = 0; i < 30 && j.code === null; i++) await sleep(100); // its close event
  const text = await readBackground(dirs, id);
  return was ? `Stopped. ${text}` : `It had already ended. ${text}`;
}

// The address a dev server says it serves on, from what it printed: the first one on this computer ("Local:
// http://localhost:5173/", "Server running at http://127.0.0.1:3000"), else a port it listens on ("listening on port 8080").
// shortcut: read from its output only, so a server that prints neither is not one; probe its ports if that bites
const LOCAL_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d{2,5})?(?:\/[^\s'"`<>)\]]*)?/i;
const PORT = /\b(?:port|listening on|running on)\s*:?\s*(\d{2,5})\b/i;
export function serverUrl(out: string) {
  const url = LOCAL_URL.exec(out)?.[0].replace(/\/\/(?:0\.0\.0\.0|\[::\])/, '//localhost').replace(/[.,;:]+$/, '');
  if (url) return url;
  const port = PORT.exec(out)?.[1];
  return port ? `http://localhost:${port}` : null;
}

// The folder's commands for the run panel: how each stands and the end of what it printed (not marked as read by the
// model), and the address of one still running that serves on this computer.
export const jobsIn = (dirs: string | string[]) =>
  mine(dirs).map((j) => ({ id: j.id, command: j.command, code: j.code, startedAt: j.startedAt, endedAt: j.endedAt ?? null, out: j.out.slice(-SHOWN), url: j.code === null ? serverUrl(j.out) : null }));

// Whether a folder has commands still running, for finish to remind of them.
export const runningIn = (dirs: string | string[]) => mine(dirs).filter((j) => j.code === null).map((j) => `${j.id} (${j.command})`);
