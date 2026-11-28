// Retakes the Help screenshots (client/public/help-img), light and dark: pnpm help-shots [name…]
// Builds the page, starts a made-up provider (mock.mjs, port 7390) and a sandbox app (port 7381) on its own data in
// the temp folder, fills it (seed.mjs), shoots (capture.mjs), then stops both. Your own data and settings are not used.
import { execSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const HERE = import.meta.dirname;
const DIR = path.join(tmpdir(), 'trev-help-shots');
const env = { ...process.env, SHOTS_DIR: DIR };
const names = process.argv.slice(2);

rmSync(DIR, { recursive: true, force: true });
mkdirSync(path.join(DIR, 'data'), { recursive: true });
execSync('pnpm --filter client build', { cwd: ROOT, stdio: 'inherit' });

const kids = [
  spawn(process.execPath, [path.join(HERE, 'mock.mjs')], { stdio: 'inherit' }),
  spawn('pnpm --filter server start', {
    cwd: ROOT,
    shell: true,
    stdio: 'inherit',
    env: { ...env, DATA_DIR: path.join(DIR, 'data'), TREV_CONFIG: path.join(DIR, 'config.json'), API_PORT: '7381' },
  }),
];
// pnpm's shell keeps the server as a grandchild: end the whole tree
const stop = () => kids.forEach((k) => (process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(k.pid), '/T', '/F'], { stdio: 'ignore' }) : k.kill()));
process.on('exit', stop);

try {
  for (let i = 0; ; i++) {
    const up = await Promise.all(['http://127.0.0.1:7381/api/providers', 'http://127.0.0.1:7390/v1/models'].map((u) => fetch(u).then((r) => r.ok, () => false)));
    if (up.every(Boolean)) break;
    if (i > 60) throw new Error('The sandbox app or the mock provider did not start');
    await new Promise((r) => setTimeout(r, 1000));
  }
  for (const [script, args] of [['seed.mjs', []], ['capture.mjs', names]]) {
    const r = spawnSync(process.execPath, [path.join(HERE, script), ...args], { stdio: 'inherit', env });
    if (r.status) throw new Error(`${script} failed`);
  }
} finally {
  stop();
}
