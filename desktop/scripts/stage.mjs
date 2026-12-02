// Puts together what the installer carries (src-tauri/app, a resource of the Tauri build): Node itself, the server
// with only the packages it runs on, the built page, and the client files the server imports. The desktop app runs
// `node --experimental-transform-types server/src/index.ts` from there (src-tauri/src/main.rs).
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const APP = fileURLToPath(new URL('../src-tauri/app', import.meta.url));
// No shell: the folder path (with spaces, like "My PC") goes through as one argument. pnpm is pnpm.cmd on Windows, which
// Node only starts through a shell, so there the arguments are quoted for cmd instead.
const sh = (...args) => {
  console.log(`> pnpm ${args.join(' ')}`);
  const win = process.platform === 'win32';
  const r = win
    ? spawnSync(`pnpm ${args.map((a) => `"${a.replaceAll('"', '')}"`).join(' ')}`, { cwd: ROOT, stdio: 'inherit', shell: true })
    : spawnSync('pnpm', args, { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) process.exit(1);
};

rmSync(APP, { recursive: true, force: true });
mkdirSync(APP, { recursive: true });
sh('--filter', 'client', 'build');
// a flat node_modules of real folders: the installer copies files, not pnpm's links
sh('--filter', 'server', 'deploy', '--prod', '--legacy', '--config.node-linker=hoisted', join(APP, 'server'));
cpSync(join(ROOT, 'client', 'dist'), join(APP, 'client', 'dist'), { recursive: true });
cpSync(join(ROOT, 'client', 'src'), join(APP, 'client', 'src'), { recursive: true }); // parse.ts, guides.ts: shared with the server
// the Node this was built with (22.18 or newer: node:sqlite, type stripping), named for the app: Task Manager shows the
// server as trev-llm-server, not "Node.js JavaScript Runtime" (src-tauri/src/main.rs starts it by this name)
copyFileSync(process.execPath, join(APP, process.platform === 'win32' ? 'trev-llm-server.exe' : 'trev-llm-server'));
console.log(`Staged in ${APP}`);
