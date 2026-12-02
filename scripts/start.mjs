// Runs the app without the dev tools (pnpm app, or "Trev LLM.bat"): builds the page when its code changed, starts the
// server on the address the dev setup uses (the browser keeps its settings per address), and opens it in an app window.
// Already running (this or pnpm dev): just opens the window. Closing this console stops the app.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLIENT = join(ROOT, 'client');

// This app's server answers there: 200, or 401 when it is locked (another program's page answers 404, or nothing does).
const up = (port) => fetch(`http://127.0.0.1:${port}/api/settings/privacy`, { signal: AbortSignal.timeout(2000) }).then((r) => r.status === 200 || r.status === 401, () => false);
// The port taken for a moment: the number the system gave (0 asks for any free one), or null when it is held (a
// program answers there, or it cannot be taken).
const answers = (port) =>
  new Promise((done) => {
    const c = connect(port, '127.0.0.1', () => (c.destroy(), done(true))).once('error', () => done(false));
  });
const take = async (port) =>
  port && (await answers(port))
    ? null
    : new Promise((done) => {
        const s = createServer().once('error', () => done(null));
        s.listen(port, '127.0.0.1', () => {
          const got = s.address().port;
          s.close(() => done(got));
        });
      });

// 7331 (the dev setup's address, so the browser keeps its settings), or, when another program holds it, a free port
// kept in the server's config file (appPort) from then on: the settings belong to the address, so it stays the same.
const CONFIG = process.env.TREV_CONFIG ?? join(process.env.APPDATA ?? join(homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config'), 'trev-llm', 'config.json');
const config = (() => {
  try {
    return JSON.parse(readFileSync(CONFIG, 'utf8'));
  } catch {
    return {};
  }
})();
const validPort = (p) => Number.isInteger(p) && p >= 1 && p <= 65535;
let PORT = validPort(config.appPort) ? config.appPort : 7331;
if (!(await up(PORT)) && !(await take(PORT))) {
  PORT = await take(0);
  if (!validPort(PORT)) throw new Error('Could not acquire a valid local port');
  console.log(`Another program holds port ${validPort(config.appPort) ? config.appPort : 7331}: Trev LLM moves to ${PORT} (kept from now on).`);
  mkdirSync(dirname(CONFIG), { recursive: true });
  writeFileSync(CONFIG, JSON.stringify({ ...config, appPort: PORT }, null, 2));
}
if (!validPort(PORT)) throw new Error('Invalid port');
const ADDRESS = `http://localhost:${PORT}`;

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

if (await up(PORT)) {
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
let ready = await up(PORT);
for (let i = 0; i < 120 && !ready; i++) {
  await new Promise((r) => setTimeout(r, 500));
  ready = await up(PORT);
}
if (ready) {
  console.log(`Trev LLM: ${ADDRESS} (close this window to stop it)`);
  open();
} else console.error(`The server did not answer at ${ADDRESS} within a minute, so the page is not opened: see above. It may still be starting; open ${ADDRESS} yourself.`);
