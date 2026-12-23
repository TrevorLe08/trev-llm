import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Downloading stable-diffusion.cpp's build, from a server here with small zips (Windows' own tar unpacks them).
const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-sd-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.TREV_CONFIG = path.join(dir, 'config.json');
const { db } = await import('../../src/core/db.ts');
const { SD_BUILD, cancelInstall, installSd, installSdIfAsked, installState, installedSd } = await import('../../src/models/sd-install.ts');
const { saveSdSettings, sdBinary } = await import('../../src/models/sd.ts');

const zips: Record<string, Buffer> = {};
const web = http.createServer((req, res) => {
  if (req.url === '/slow') return void res.writeHead(200).write('x'); // never ends
  const z = zips[req.url!];
  res.writeHead(z ? 200 : 404).end(z);
});
web.listen(0, '127.0.0.1');
await once(web, 'listening');
const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
after(() => {
  web.close();
  web.closeAllConnections();
  db.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const bin = path.join(process.env.DATA_DIR, 'sd', 'bin');
const part = (name: string, file: string, text: string) => {
  const src = mkdtempSync(path.join(dir, 'src-'));
  writeFileSync(path.join(src, file), text);
  const zip = path.join(dir, `${name}.zip`);
  execFileSync(path.join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', src, file]);
  const bytes = readFileSync(zip);
  zips[`/${name}.zip`] = bytes;
  return { url: `${url}/${name}.zip`, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
};

test('the build: checked, unpacked together, put in place of an older one; a wrong, missing or stopped download leaves what was there', { skip: process.platform !== 'win32' }, async () => {
  const exe = part('sd', 'sd-server.exe', 'new');
  const dll = part('cuda', 'cudart.dll', 'dll');
  let swaps = 0;
  const swap = () => void swaps++;

  assert.equal(installedSd(), null);
  await installSd(swap, [{ ...exe, sha256: 'f'.repeat(64) }]);
  assert.match(installState().error, /sd\.zip is not the file that was expected/);
  await installSd(swap, [{ ...exe, url: `${url}/gone.zip` }]);
  assert.match(installState().error, /HTTP 404/);
  await installSd(swap, [dll]);
  assert.match(installState().error, /holds no sd-server\.exe/);
  assert.deepEqual([installedSd(), swaps, readdirSync(bin)], [null, 0, []]);

  // an older one works until the new one is there
  const old = path.join(bin, 'master-1-old');
  mkdirSync(old);
  writeFileSync(path.join(old, 'sd-server.exe'), 'old');
  assert.deepEqual([installedSd(), installState().latest], [path.join(old, 'sd-server.exe'), false]);

  const stopped = installSd(swap, [{ ...exe, url: `${url}/slow` }]);
  while (!installState().progress?.done) await new Promise((r) => setTimeout(r, 20));
  cancelInstall();
  await stopped;
  assert.deepEqual([installState().error, installState().progress, readdirSync(bin)], ['', null, ['master-1-old']]);

  await installSd(swap, [exe, dll]);
  assert.deepEqual([installState().error, swaps, readdirSync(bin)], ['', 1, [SD_BUILD]]);
  assert.deepEqual(readdirSync(path.join(bin, SD_BUILD)).sort(), ['cudart.dll', 'sd-server.exe']);
  assert.equal(readFileSync(installedSd()!, 'utf8'), 'new');

  // used without a path set by hand, which wins when there is one
  assert.equal(sdBinary(), installedSd());
  const own = path.join(dir, 'own.exe');
  writeFileSync(own, '');
  saveSdSettings({ binary: own, models: [] });
  assert.equal(sdBinary(), own);
});

test("the first start's box: cleared from the config file, the rest of it kept", () => {
  writeFileSync(process.env.TREV_CONFIG!, JSON.stringify({ dataDir: 'D:\\x', installSd: true }));
  if (!installedSd()) mkdirSync(path.join(bin, SD_BUILD), { recursive: true }), writeFileSync(path.join(bin, SD_BUILD, 'sd-server.exe'), ''); // nothing to download
  installSdIfAsked(() => {});
  assert.deepEqual(JSON.parse(readFileSync(process.env.TREV_CONFIG!, 'utf8')), { dataDir: 'D:\\x' });
  assert.equal(installState().progress, null);
  assert.ok(existsSync(bin));
});
