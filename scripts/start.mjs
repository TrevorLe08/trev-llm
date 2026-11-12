// Runs the app without the dev tools (pnpm app, or "Trev LLM.bat"): builds the page when its code changed, starts the
// server on the address the dev setup uses (the browser keeps its settings per address), and opens it in an app window.
// Already running (this or pnpm dev): just opens the window. Closing this console stops the app.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLIENT = join(ROOT, 'client');
const PORT = 7331;
const ADDRESS = `http://localhost:${PORT}`;

const up = () => fetch(`http://127.0.0.1:${PORT}/api/network`, { signal: AbortSignal.timeout(2000) }).then((r) => r.status < 500, () => false);

// The newest change among the files the page is built from.
const newest = (p) => {
  const s = statSync(p);
  if (!s.isDirectory()) return s.mtimeMs;
  return Math.max(0, ...readdirSync(p).map((f) => newest(join(p, f))));
};

// An Edge app window (no tabs or address bar; `start` finds Edge though it is not on PATH), else the default browser.
function open() {
  const cmd =
    process.platform === 'win32' ? `start "" msedge --app=${ADDRESS} || start "" ${ADDRESS}` : `${process.platform === 'darwin' ? 'open' : 'xdg-open'} ${ADDRESS}`;
  spawn(cmd, { shell: true, stdio: 'ignore', detached: true }).unref();
}

if (await up()) {
  console.log(`Trev LLM is already running: opening ${ADDRESS}`);
  open();
  process.exit(0);
}

const built = join(CLIENT, 'dist', 'index.html');
const sources = ['src', 'public', 'index.html', 'vite.config.ts', 'package.json'].map((f) => join(CLIENT, f)).filter(existsSync);
if (!existsSync(built) || Math.max(...sources.map(newest)) > statSync(built).mtimeMs) {
  console.log('Building the page (its code changed)…');
  if (spawnSync('pnpm --filter client build', { cwd: ROOT, stdio: 'inherit', shell: true }).status !== 0) {
    console.error('The build failed: see above.');
    process.exit(1);
  }
}

// The server starts itself again (Settings → Storage, a new data folder) by writing this file before it stops: pnpm
// turns its exit code into 1, so the file says it, not the code.
const RESTART = join(tmpdir(), `trev-llm-restart-${process.pid}`);
function serve() {
  const server = spawn('pnpm --filter server start', { cwd: ROOT, stdio: 'inherit', shell: true, env: { ...process.env, API_PORT: String(PORT), TREV_RESTART_FLAG: RESTART } });
  server.on('exit', (code) => {
    if (!existsSync(RESTART)) process.exit(code ?? 0);
    rmSync(RESTART);
    console.log('Starting again…');
    serve();
  });
}
serve();
for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
console.log(`Trev LLM: ${ADDRESS} (close this window to stop it)`);
open();
