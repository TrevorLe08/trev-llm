import { spawn, type ChildProcess } from 'node:child_process';
import { get, run } from '../core/db.ts';
import { killWinTree } from '../core/proc.ts';
import { noAnsi } from '../tools/skills.ts';

// Commands an agent left running (a dev server, a watcher), as Claude Code's background Bash and DeepSeek Harness's
// jobs: run_command with `background` starts one, command_output reads what it printed since the last read,
// command_stop ends it (agent/tools.ts). One belongs to a working folder and outlives the reply that started it (the
// user may want the server left up); Stop on that reply and the app's exit end it.
const KEEP = 200_000; // characters of output kept per command: the latest
const SHOWN = 10_000; // characters one read returns: the latest
const MAX_RUNNING = 5; // per folder
const SETTLE_MS = 200; // after the first new output, so one read gets the lines that come together
const STALL_MS = 5 * 60_000; // silent this long while running: the read says it may be stuck
const LIMIT_MS = 24 * 3600_000; // the most a background command runs: one forgotten for days is ended
const FINISHED_TTL_MS = 30 * 60_000; // cap how long finished jobs stay in memory
const TAIL = 1500; // characters of its last output a read shows again when it went silent

interface Bg {
  id: string;
  dir: string; // the working folder of the run that started it, even when it runs in a subfolder
  command: string;
  child: ChildProcess;
  out: string;
  seen: number; // characters of `out` already given to the model
  code: number | string | null; // null: still running
  startedAt: number;
  endedAt?: number;
  lastOutAt: number; // when it last printed something
  wake: Set<() => void>; // reads waiting for output or the end
  chat?: string; // moved here from a running call of this conversation: its agent is told when it ends, unless it read that itself
}
const jobs = new Map<string, Bg>();
let last: number | null = null;

function nextJobId(): string {
  if (last === null) {
    try {
      const row = get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'bg_job_seq'");
      const n = Number(row?.value ?? 0);
      last = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
    } catch {
      last = 0;
    }
  }
  last += 1;
  try {
    run(
      "INSERT INTO app_settings (key, value) VALUES ('bg_job_seq', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      String(last),
    );
  } catch {
    // best effort if DB is closed during shutdown
  }
  return `bg${last}`;
}

/** Resets cached background ID counter so tests can simulate a server restart reading `app_settings`. */
export function resetBackgroundSeqForTest() {
  last = null;
}

// The whole tree: a dev server is a child of the shell that started it.
function kill(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  if (process.platform === 'win32') {
    if (!killWinTree(child.pid)) {
      try {
        child.kill();
      } catch {}
    }
  }
  else {
    const pid = child.pid;
    try {
      process.kill(-pid, 'SIGTERM'); // its process group (spawned detached)
    } catch {
      child.kill();
    }
    // a program that ignores SIGTERM: force it a moment later, unless it already ended
    setTimeout(() => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, 3000).unref();
  }
}
process.on('exit', () => jobs.forEach((j) => kill(j.child)));

const span = (ms: number) => (ms < 120_000 ? `${Math.round(ms / 1000)} s` : ms < 2 * 3600_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3600_000).toFixed(1)} h`);
const quiet = (j: Bg) => Date.now() - j.lastOutAt;
const state = (j: Bg) =>
  j.code === null
    ? `running for ${span(Date.now() - j.startedAt)}${quiet(j) >= 60_000 ? `, nothing printed for ${span(quiet(j))}` : ''}`
    : `ended after ${span(j.endedAt! - j.startedAt)}, exit code: ${j.code}`;
const keyOf = (d: string) => (process.platform === 'win32' ? d.toLowerCase() : d);
// the same folder only: a run opened on a parent folder must not reach another chat's commands
const inDirs = (dirs: string | string[], dir: string) => (Array.isArray(dirs) ? dirs : [dirs]).some((d) => keyOf(d) === keyOf(dir));
const mine = (dirs: string | string[]) => [...jobs.values()].filter((j) => inDirs(dirs, j.dir));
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

function pruneFinishedJobs() {
  const now = Date.now();
  for (const [id, j] of jobs) {
    if (j.code === null) continue;
    const age = now - (j.endedAt ?? j.startedAt);
    if ((j.seen >= j.out.length && !j.chat && age > 60_000) || age > FINISHED_TTL_MS) jobs.delete(id);
  }
}

function makeRoom(dir: string) {
  pruneFinishedJobs();
  const running = mine(dir).filter((j) => j.code === null);
  if (running.length >= MAX_RUNNING) throw new Error(`${MAX_RUNNING} background commands already run in this folder (${running.map((j) => j.id).join(', ')}): stop one with command_stop first.`);
  for (const j of mine(dir)) if (j.code !== null && j.seen >= j.out.length && !j.chat) jobs.delete(j.id); // ended and read to its end
}

// Starts `command` (already wrapped for the shell as cmd + args) in `cwd` and returns its id; `signal`: the reply's
// Stop; `dir`: the run's working folder that owns it (defaults to `cwd`).
export function startBackground(cwd: string, command: string, cmd: string, args: string[], env: NodeJS.ProcessEnv, signal?: AbortSignal, dir = cwd) {
  makeRoom(dir);
  const child = spawn(cmd, args, { cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  return track(dir, command, child, '', signal);
}

// A command run_command started in the foreground that outran its time limit, kept running as a background one
// instead of being killed. `shown`: what it printed so far, which the model gets with the move (marked as read).
// Throws when the folder already runs the most it may: the caller then stops it as before.
export function adoptBackground(dir: string, command: string, child: ChildProcess, shown: string, since: number, signal?: AbortSignal, o: { chat?: string; limitMs?: number } = {}) { // dir: the owning working folder
  makeRoom(dir);
  const id = track(dir, command, child, shown, signal, since, o.limitMs);
  jobs.get(id)!.chat = o.chat;
  return id;
}

// The commands a conversation's agent waits for in the call itself (run_command), for the user's Run in background.
export const foreground = new Set<{ chat: string; command: string; move: () => string }>();

const movedBy = (chat: string) => [...jobs.values()].filter((j) => j.chat === chat);
export const movedEnded = (chat: string) => movedBy(chat).filter((j) => j.code !== null).map((j) => j.id);
// One that serves on this computer is meant to stay: nobody waits for its end.
export const movedRunning = (chat: string) => movedBy(chat).filter((j) => j.code === null && !serverUrl(j.out)).map((j) => j.id);
export const forgetMoved = (chat: string) => movedBy(chat).forEach((j) => (j.chat = undefined));

function track(dir: string, command: string, child: ChildProcess, shown: string, signal?: AbortSignal, since = Date.now(), limitMs = LIMIT_MS) {
  const out = noAnsi(shown).slice(-KEEP);
  const job: Bg = { id: nextJobId(), dir, command, child, out, seen: out.length, code: null, startedAt: since, lastOutAt: Date.now(), wake: new Set() };
  const woke = () => job.wake.forEach((w) => w());
  const add = (text: string) => {
    job.out += noAnsi(text); // shortcut: a colour code split across two chunks stays; the page strips it again
    job.lastOutAt = Date.now();
    const over = job.out.length - KEEP;
    if (over > 0) {
      job.out = job.out.slice(over);
      job.seen = Math.max(0, job.seen - over);
    }
    woke();
  };
  const stop = () => kill(child);
  const limit = setTimeout(() => (add(`\n[Stopped by the app: it reached its time limit]\n`), stop()), limitMs);
  limit.unref(); // never what keeps the app (or a test) from exiting
  const ended = (code: number | string) => {
    if (job.code !== null) return;
    job.code = code;
    job.endedAt = Date.now();
    clearTimeout(limit);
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

export type Wake = { has: () => boolean; listen: (fn: () => void) => () => void } | (() => boolean);
export interface BgWaitInfo {
  id: string;
  command: string;
  waitMs: number;
  until?: string;
}

// Resolves when `ready` holds after some output, or the command ends, or `ms` pass, or `signal` aborts, or `wake` fires.
function waitOn(j: Bg, ms: number, ready: () => boolean, signal?: AbortSignal, wake?: Wake): Promise<'done' | 'wake'> {
  const hasWake = typeof wake === 'function' ? wake : wake ? wake.has : () => false;
  return new Promise<'done' | 'wake'>((done) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wakeTimer: ReturnType<typeof setInterval> | undefined;
    let unlisten: (() => void) | undefined;
    const finish = (why: 'done' | 'wake') => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (wakeTimer) clearInterval(wakeTimer);
      unlisten?.();
      j.wake.delete(check);
      signal?.removeEventListener('abort', onAbort);
      done(why);
    };
    const onAbort = () => finish('done');
    const check = () => {
      if (j.code !== null || ready() || signal?.aborted) return finish('done');
      if (hasWake()) return finish('wake');
    };
    timer = setTimeout(() => finish('done'), ms);
    if (typeof wake === 'function') wakeTimer = setInterval(check, 500);
    else if (wake) unlisten = wake.listen(check);
    j.wake.add(check);
    signal?.addEventListener('abort', onAbort, { once: true });
    check();
  });
}
// `until` (a regular expression): wait for unread output that matches it, not for any new line (a build printing its
// progress every second would end every wait at once).
export const untilOf = (until: unknown) => (String(until ?? '').trim() ? new RegExp(String(until), 'i') : null); // a bad one throws: the model sees why

// What a command printed since the last read and how it stands, waiting up to `waitMs` for something new (or for
// `until`) or its end. Silent for long while running: it says so, with its last lines again.
export async function readBackground(
  dirs: string | string[],
  id: unknown,
  waitMs = 0,
  signal?: AbortSignal,
  until?: RegExp | null,
  opts?: { wake?: Wake; onWait?: (waiting: boolean, info: BgWaitInfo) => void },
) {
  const j = find(dirs, id);
  pruneFinishedJobs();
  const ready = () => (until ? until.test(j.out.slice(j.seen)) : j.out.length > j.seen);
  let wokeByUser = false;
  if (waitMs > 0 && j.code === null && !ready()) {
    const info: BgWaitInfo = { id: j.id, command: j.command, waitMs, ...(until ? { until: until.source } : {}) };
    opts?.onWait?.(true, info);
    try {
      const why = await waitOn(j, waitMs, ready, signal, opts?.wake);
      wokeByUser = why === 'wake';
      if (!wokeByUser && j.code === null) await sleep(SETTLE_MS, signal);
    } finally {
      opts?.onWait?.(false, info);
    }
  }
  const fresh = j.out.slice(j.seen);
  j.seen = j.out.length;
  if (j.code !== null) j.chat = undefined; // told now
  const shown = fresh.length > SHOWN ? `…[earlier output cut]\n${fresh.slice(-SHOWN)}` : fresh;
  const stalled = j.code === null && quiet(j) >= STALL_MS;
  const nothing = j.code === null ? '(nothing new: read again later, with wait_s to wait for it, or command_wait for a long wait)' : '(no more output)';
  return [
    `[${j.id}] ${state(j)} · ${j.command}`,
    shown.trim() || nothing,
    wokeByUser && '(The user wrote meanwhile — see their message next.)',
    until && j.code === null && !until.test(fresh) && `(nothing matching "${until.source}" yet)`,
    stalled && !shown.trim() && j.out.trim() && `Its last lines:\n${j.out.slice(-TAIL).trim()}`,
    stalled &&
      `It printed nothing for ${span(quiet(j))}: it may be stuck. Look at its last lines. If it asks something (y/n, a key, a password), it waits for input it never gets: stop it with command_stop and run it again so it asks nothing (--yes, -y, CI=1). If it is a long silent step, wait longer with command_wait. If you cannot tell, stop it and run it again once with more output (--verbose); stuck again, call ask_user.`,
  ]
    .filter(Boolean)
    .join('\n');
}

// Calls `wake` once when the command ends, prints unread output matching `until`, or `ms` pass ('ended' | 'matched' |
// 'timeout'), and returns what cancels it: command_wait's watch (agent/waits.ts). Throws for one not running.
export function watchBackground(dirs: string | string[], id: unknown, until: RegExp | null, ms: number, wake: (why: 'ended' | 'matched' | 'timeout') => void) {
  const j = find(dirs, id);
  if (j.code !== null) throw new Error(`${j.id} has already ended: read it with command_output.`);
  const ac = new AbortController();
  const matched = () => !!until && until.test(j.out.slice(j.seen));
  if (matched()) {
    queueMicrotask(() => {
      if (ac.signal.aborted) return;
      ac.abort();
      wake(j.code !== null ? 'ended' : 'matched');
    });
    return () => ac.abort();
  }
  void waitOn(j, ms, matched, ac.signal).then(() => {
    if (ac.signal.aborted) return;
    ac.abort();
    wake(j.code !== null ? 'ended' : matched() ? 'matched' : 'timeout');
  });
  return () => ac.abort();
}

export const commandOf = (dirs: string | string[], id: unknown) => find(dirs, id).command;

export function listBackground(dirs: string | string[]) {
  pruneFinishedJobs();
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

// Removes a background command from the folder list (optionally stopping a running one first).
export async function removeBackground(dirs: string | string[], id: unknown, opts?: { stopRunning?: boolean }) {
  const j = find(dirs, id);
  const wasRunning = j.code === null;
  if (wasRunning) {
    if (!opts?.stopRunning) throw new Error(`${j.id} is still running: stop it with command_stop first or pass force: true.`);
    kill(j.child);
    for (let i = 0; i < 30 && j.code === null; i++) await sleep(100);
  }
  jobs.delete(j.id);
  return `${wasRunning ? 'Stopped and removed' : 'Removed'} ${j.id} (${j.command}).`;
}

// Removes finished, failed, or all background commands for the folder(s).
export async function pruneBackground(
  dirs: string | string[],
  filter: 'finished' | 'failed' | 'all' = 'finished',
  opts?: { stopRunning?: boolean },
): Promise<{ removed: string[]; skippedRunning: string[] }> {
  const removed: string[] = [];
  const skippedRunning: string[] = [];
  for (const j of mine(dirs)) {
    const isRunning = j.code === null;
    const isFailed = j.code !== null && j.code !== 0;
    if (filter === 'failed' && !isFailed) continue;
    if (filter === 'finished' && isRunning) continue;
    if (isRunning) {
      if (!opts?.stopRunning) {
        skippedRunning.push(j.id);
        continue;
      }
      kill(j.child);
      for (let i = 0; i < 30 && j.code === null; i++) await sleep(100);
    }
    jobs.delete(j.id);
    removed.push(j.id);
  }
  return { removed, skippedRunning };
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
export const jobsIn = (dirs: string | string[]) => {
  pruneFinishedJobs();
  return mine(dirs).map((j) => ({ id: j.id, command: j.command, code: j.code, startedAt: j.startedAt, endedAt: j.endedAt ?? null, out: j.out.slice(-SHOWN), url: j.code === null ? serverUrl(j.out) : null }));
};

// Whether a folder has commands still running, for finish to remind of them.
export const runningIn = (dirs: string | string[]) => mine(dirs).filter((j) => j.code === null).map((j) => `${j.id} (${j.command})`);
