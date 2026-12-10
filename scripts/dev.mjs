// pnpm dev: the server, then the client once the API listens, so a page left open does not hit Vite's proxy before
// there is anything behind it (a screen of ECONNREFUSED on every start). With a stdin that is not a terminal (the
// Browser pane of the Claude app) pnpm -r --parallel hung for good, with no port open and no error, so it gets none
// there; in a terminal nothing changes.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const API_PORT = Number(process.env.API_PORT ?? 7332); // as server/src/index.ts and client/vite.config.ts read it
// Dev keeps its own data: the installed app's folder (config.json's dataDir) holds paid API keys. DATA_DIR still wins.
process.env.DATA_DIR ??= fileURLToPath(new URL('../server/data', import.meta.url));
const WAIT_MS = 60_000; // a server that fails to start must not keep the page from starting too

const stdio = [process.stdin.isTTY ? 'inherit' : 'ignore', 'inherit', 'inherit'];
// -r --parallel keeps pnpm's "server dev:" / "client dev:" line prefixes
const run = (pkg) => spawn(`pnpm -r --parallel --filter ${pkg} dev`, { stdio, shell: true });

const listening = () =>
  new Promise((resolve) => {
    const s = net.connect(API_PORT, '127.0.0.1');
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });

const children = [];
let ending = false;
function end(code) {
  if (ending) return;
  ending = true;
  // shell: true puts a shell between us and pnpm: on Windows only a tree kill reaches the dev servers under it
  for (const c of children) if (c.exitCode === null) process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' }) : c.kill();
  process.exit(code);
}
function watch(child) {
  children.push(child);
  child.on('exit', (code, signal) => end(code ?? (signal ? 1 : 0))); // killed by a signal is a failure, not a clean exit
}

watch(run('server'));
const start = Date.now();
while (!(await listening()) && Date.now() - start < WAIT_MS && !ending) await new Promise((r) => setTimeout(r, 200));
if (!ending) watch(run('client'));
