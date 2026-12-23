// stable-diffusion.cpp's build, downloaded into the data folder (sd/bin/<release>) when the user says so: on its page,
// or with the box ticked on the desktop app's first start (`installSd` in the config file). One release, with the
// checksums of its files, so what runs is what was checked. A path set by hand wins over it (models/sd.ts).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { readConfig, writeConfig } from '../core/config.ts';
import { DATA_DIR } from '../core/db.ts';
import { HttpError } from '../core/http.ts';

const BIN = path.join(DATA_DIR, 'sd', 'bin');
const SYSTEM32 = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
const EXE = 'sd-server.exe';

export interface Part {
  url: string;
  size: number;
  sha256: string;
}
export const SD_BUILD = 'master-1288-addada6';
const from = (name: string, size: number, sha256: string): Part => ({ url: `https://github.com/leejet/stable-diffusion.cpp/releases/download/${SD_BUILD}/${name}`, size, sha256 });
const CUDA = [
  from('sd-master-addada6-bin-win-cuda12-x64.zip', 450317594, 'dd6fa12bf31e89e6a4fb663f4626191d761faff46563eabad4dac5bbdd4a4a1e'),
  from('cudart-sd-bin-win-cu12-x64.zip', 563452046, 'fe20366827d357c00797eebb58244dddab7fd9a348d70090c3871004c320f38d'),
];
const VULKAN = [from('sd-master-addada6-bin-win-vulkan-x64.zip', 32826391, '0dcd9653125f842912ee925caa1b2f483f1494934fcc5aff9709dcedc55032a0')];

const nvidia = () => existsSync(path.join(SYSTEM32, 'nvidia-smi.exe')); // comes with NVIDIA's driver
const partsHere = () => (nvidia() ? CUDA : VULKAN);
const total = (parts: Part[]) => parts.reduce((n, p) => n + p.size, 0);

interface Job {
  stop: AbortController;
  done: number;
  total: number;
  unpacking: boolean;
}
let job: Job | null = null;
let error = '';

// The build in the data folder: this version's, else one an older version of the app put there.
export function installedSd(): string | null {
  const dirs = existsSync(BIN) ? readdirSync(BIN).filter((d) => d.startsWith('master-')) : [];
  const found = [SD_BUILD, ...dirs].find((d) => existsSync(path.join(BIN, d, EXE)));
  return found ? path.join(BIN, found, EXE) : null;
}
export const installState = () => ({
  can: process.platform === 'win32' && process.arch === 'x64', // elsewhere: a build of one's own
  installed: installedSd(),
  latest: existsSync(path.join(BIN, SD_BUILD, EXE)),
  gpu: nvidia() ? 'NVIDIA (CUDA)' : 'Vulkan',
  size: total(partsHere()),
  progress: job && { done: job.done, total: job.total, unpacking: job.unpacking },
  error,
});
export type InstallState = ReturnType<typeof installState>;

export const cancelInstall = () => job?.stop.abort();

// `beforeSwap`: stops a server that runs from an older build, whose files Windows holds.
export async function installSd(beforeSwap: () => void, parts = partsHere()): Promise<void> {
  if (job) return;
  if (!installState().can) throw new HttpError(400, 'The app only downloads the Windows build: set the path of your own sd-server');
  const mine: Job = { stop: new AbortController(), done: 0, total: total(parts), unpacking: false };
  job = mine;
  error = '';
  const tmp = path.join(BIN, 'download');
  const out = path.join(tmp, 'files');
  try {
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const disk = await statfs(tmp);
    const need = mine.total * 3.5; // the zips and what they unpack to, side by side
    if (disk.bavail * disk.bsize < need) throw new Error(`not enough room on the disk: it needs ${(need / 1e9).toFixed(1)} GB free while it installs`);
    for (const [i, p] of parts.entries()) {
      const zip = path.join(tmp, `${i}.zip`);
      const r = await fetch(p.url, { signal: mine.stop.signal });
      if (!r.ok || !r.body) throw new Error(`the download answered HTTP ${r.status}`);
      const hash = createHash('sha256');
      const count = new Transform({
        transform(chunk: Buffer, _enc, next) {
          hash.update(chunk);
          mine.done += chunk.length;
          next(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(r.body as never), count, createWriteStream(zip), { signal: mine.stop.signal });
      if (hash.digest('hex') !== p.sha256) throw new Error(`${path.posix.basename(p.url)} is not the file that was expected (its checksum differs)`);
    }
    mine.unpacking = true;
    // Windows' own tar reads zips; not one from PATH, which may be another
    for (const i of parts.keys()) await promisify(execFile)(path.join(SYSTEM32, 'tar.exe'), ['-xf', path.join(tmp, `${i}.zip`), '-C', out], { windowsHide: true, signal: mine.stop.signal });
    if (!existsSync(path.join(out, EXE))) throw new Error(`the download holds no ${EXE}`);
    beforeSwap();
    rmSync(path.join(BIN, SD_BUILD), { recursive: true, force: true, maxRetries: 5 });
    renameSync(out, path.join(BIN, SD_BUILD));
    for (const old of readdirSync(BIN)) if (old.startsWith('master-') && old !== SD_BUILD) rmSync(path.join(BIN, old), { recursive: true, force: true, maxRetries: 5 });
  } catch (e) {
    if (!mine.stop.signal.aborted) error = (e as Error).message;
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
    job = null;
  }
}

// Asked for on the desktop app's first start (setup/index.html): once, a failure is shown on its page.
export function installSdIfAsked(beforeSwap: () => void) {
  const { installSd: asked, ...rest } = readConfig();
  if (!asked) return;
  writeConfig(rest);
  if (!installedSd()) void installSd(beforeSwap).catch((e: Error) => console.error(`stable-diffusion.cpp: ${e.message}`));
}
