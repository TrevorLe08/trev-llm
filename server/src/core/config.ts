import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// Where the app keeps its data (the database, uploads, Studio's sounds and pictures, models' settings): chosen in
// Settings → Storage, kept in a config file outside the data itself, in the user's config folder (where a desktop
// build, Tauri's included, keeps its own). The DATA_DIR variable still wins (tests, a second instance).
const CONFIG_HOME =
  process.platform === 'win32'
    ? (process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming'))
    : process.platform === 'darwin'
      ? path.join(homedir(), 'Library', 'Application Support')
      : (process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'));
export const CONFIG_FILE = process.env.TREV_CONFIG ?? path.join(CONFIG_HOME, 'trev-llm', 'config.json');
// The desktop app names its own (in the user's folder: its install folder goes with an uninstall or update).
export const DEFAULT_DATA_DIR = path.resolve(process.env.TREV_DEFAULT_DATA || path.join(import.meta.dirname, '../../data'));

// dataDir: the folder chosen; moveFrom: the data to copy there at the next start (set when the user asked to move it).
// llamaDir, llamaMoveFrom: the same for llama.cpp's folder (its build in bin/, its preset files), else <data>/llama.
// installSd: the box ticked on the desktop app's first start, done and cleared by the server (models/sd-install.ts).
// leftBehind: folders a move copied from, kept as they were until Settings → Storage → Clean up deletes them.
// port, appPort: the free port the desktop app (main.rs) or pnpm app (scripts/start.mjs) moved to when another program
// held its own; read and written only by them.
export interface Config {
  port?: number;
  appPort?: number;
  dataDir?: string;
  moveFrom?: string;
  llamaDir?: string;
  llamaMoveFrom?: string;
  installSd?: boolean;
  leftBehind?: string[];
}

export function readConfig(): Config {
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, 'utf8')) as Config;
  } catch {
    return {}; // none yet, or unreadable: the defaults
  }
}

export function writeConfig(c: Config) {
  mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2));
}

// A move asked for last time, done before anything opens the folder: the old one is copied (and left where it was,
// listed to clean up once the new place works), unless the new folder already holds what it would get (marker), which
// is then used as it is.
function moveIn(c: Config, from: string | undefined, to: string, marker: string, done: Partial<Config>) {
  if (!from) return;
  const old = path.resolve(from);
  if (old !== to && existsSync(path.join(old, marker)) && !existsSync(path.join(to, marker))) {
    mkdirSync(to, { recursive: true });
    cpSync(old, to, { recursive: true, errorOnExist: false });
    console.log(`Moved: copied ${old} to ${to}. The old folder is left as it was, to clean up in Settings → Storage.`);
    c.leftBehind = [...new Set([...(c.leftBehind ?? []), old])];
  }
  Object.assign(c, done);
  writeConfig(c);
}

// The data folder for this start (a move asked for done first). The DATA_DIR variable wins.
export function dataDir(): string {
  if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR);
  const c = readConfig();
  const dir = path.resolve(c.dataDir || DEFAULT_DATA_DIR);
  moveIn(c, c.moveFrom, dir, 'app.db', { moveFrom: undefined });
  return dir;
}

// llama.cpp's folder for this start: the one chosen, else inside the data folder (moving with it).
export function llamaDir(data: string): string {
  if (process.env.DATA_DIR) return path.join(data, 'llama');
  const c = readConfig();
  const dir = path.resolve(c.llamaDir || path.join(data, 'llama'));
  moveIn(c, c.llamaMoveFrom, dir, 'bin', { llamaMoveFrom: undefined });
  return dir;
}
