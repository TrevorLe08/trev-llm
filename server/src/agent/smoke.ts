import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { noAnsi } from '../tools/skills.ts';

const EXIT_CODES: Record<number, string> = {
  0xc0000005: 'access violation (crash: bad pointer / null dereference)',
  0xc0000135: 'a required DLL was not found',
  0xc0000409: 'stack buffer overrun / fast-fail abort',
  0xc00000fd: 'stack overflow',
  0xc000013a: 'terminated by Ctrl+C',
  0xc0000374: 'heap corruption',
  0x40010004: 'killed by debugger/OS',
};

export const DEFAULT_FAIL =
  /Traceback \(most recent call last\)|Segmentation fault|core dumped|panicked at|Unhandled exception|Fatal error|terminate called after throwing/i;

export type SmokeVerdict = 'PASS' | 'ALIVE' | 'EXITED' | 'FAIL';

export type SmokeResult = {
  ok: boolean;
  verdict: SmokeVerdict;
  text: string;
  ms: number;
};

/** Formats numeric process exit codes with readable Windows crash descriptions when known. */
export function describeExitCode(code: number): string {
  const u = code >>> 0;
  const name = EXIT_CODES[u];
  if (!name) return `code ${code}`;
  return `code ${code} (0x${u.toString(16).toUpperCase().padStart(8, '0')} ${name})`;
}

function formatOut(out: string): string {
  const clean = noAnsi(out).trim();
  if (!clean) return '(it printed nothing)';
  const tail = clean.split(/\r?\n/).slice(-60).join('\n');
  return `output (last lines):\n${tail.length > 6000 ? tail.slice(-6000) : tail}`;
}

function killTreeAndWait(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (child.exitCode !== null || child.signalCode !== null || !pid) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      resolve();
    };
    const guard = setTimeout(finish, 3000);
    guard.unref();
    child.once('close', finish);

    if (process.platform === 'win32') {
      execFile('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true, timeout: 1000 }, () => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill();
          } catch {
            finish();
          }
        }
      });
      return;
    }
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        finish();
      }
    }
  });
}

/** Runs a desktop program or game for up to `seconds` and evaluates startup, output, and crash signals. */
export async function smokeRun(o: {
  cmd: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  seconds?: number;
  until?: RegExp;
  fail?: RegExp;
  expectExit?: boolean;
  signal?: AbortSignal;
}): Promise<SmokeResult> {
  const start = Date.now();
  const seconds = o.seconds ?? 8;
  const failRe = o.fail ?? DEFAULT_FAIL;

  if (o.signal?.aborted) {
    return { ok: false, verdict: 'FAIL', text: 'verdict: FAIL – stopped by the user\n(it printed nothing)', ms: 0 };
  }

  return new Promise((resolve) => {
    let out = '';
    let settled = false;
    let exited = false;

    const child = spawn(o.cmd, o.args, {
      cwd: o.cwd,
      env: o.env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const elapsedSec = () => ((Date.now() - start) / 1000).toFixed(1);

    const conclude = async (verdict: SmokeVerdict, ok: boolean, reason: string, killFirst: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      o.signal?.removeEventListener('abort', onAbort);
      if (killFirst && !exited) {
        await killTreeAndWait(child);
      }
      resolve({
        ok,
        verdict,
        text: `verdict: ${verdict} – ${reason}\n${formatOut(out)}`,
        ms: Date.now() - start,
      });
    };

    const onChunk = (chunk: string | Buffer) => {
      if (settled) return;
      const s = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      out = (out + s).slice(-64_000);
      const clean = noAnsi(out);
      if (o.until) {
        o.until.lastIndex = 0;
        if (o.until.test(clean)) {
          void conclude('PASS', true, `printed a match for /${o.until.source}/ after ${elapsedSec()} s`, true);
          return;
        }
      }
      failRe.lastIndex = 0;
      const fm = failRe.exec(clean);
      if (fm) {
        void conclude('FAIL', false, `printed a failure: ${fm[0]} after ${elapsedSec()} s`, true);
      }
    };

    child.stdout?.on('data', onChunk);
    child.stderr?.on('data', onChunk);

    child.on('error', (err) => {
      exited = true;
      void conclude('FAIL', false, err.message, false);
    });

    child.on('close', (code, sig) => {
      exited = true;
      if (settled) return;
      if (code === 0) {
        if (o.expectExit && o.until) {
          void conclude('FAIL', false, `exited with code 0 but never printed /${o.until.source}/`, false);
        } else if (o.expectExit) {
          void conclude('PASS', true, `exited by itself with code 0 after ${elapsedSec()} s (smoke-test mode)`, false);
        } else {
          void conclude(
            'EXITED',
            true,
            `exited by itself with code 0 after ${elapsedSec()} s. A GUI or game that closes at once may have failed to open its window: check the output.`,
            false,
          );
        }
        return;
      }
      const why = code !== null ? describeExitCode(code) : `signal ${sig ?? 'unknown'}`;
      void conclude('FAIL', false, `crashed/exited after ${elapsedSec()} s: ${why}`, false);
    });

    const deadline = setTimeout(() => {
      if (settled) return;
      if (o.expectExit) {
        void conclude('FAIL', false, `expected it to exit by itself, but it still ran after ${seconds} s (stopped it)`, true);
      } else {
        void conclude(
          'ALIVE',
          true,
          `still running after ${seconds} s with no crash or failure output; stopped it. This shows it starts and keeps running, not that it looks or plays right.`,
          true,
        );
      }
    }, seconds * 1000);

    const onAbort = () => {
      void conclude('FAIL', false, 'stopped by the user', true);
    };
    o.signal?.addEventListener('abort', onAbort, { once: true });
  });
}
