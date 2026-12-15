import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-nm-data-'));
const workDir = mkdtempSync(path.join(tmpdir(), 'webgenai-nm-work-'));
process.env.DATA_DIR = dataDir;

const { db } = await import('../../src/core/db.ts');
const { agentTools } = await import('../../src/agent/tools.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(workDir, { recursive: true, force: true });
});

mkdirSync(path.join(workDir, 'src'), { recursive: true });
mkdirSync(path.join(workDir, 'node_modules', 'three', 'build'), { recursive: true });
mkdirSync(path.join(workDir, 'sub', 'node_modules', 'foo'), { recursive: true });
writeFileSync(path.join(workDir, 'src', 'app.ts'), 'export const appReady = true;\n');
writeFileSync(path.join(workDir, 'node_modules', 'three', 'index.d.ts'), 'export class Scene {}\nexport class Mesh {}\n');
writeFileSync(path.join(workDir, 'node_modules', 'three', 'build', 'three.module.js'), 'export const THREE_VERSION = 170;\n');
writeFileSync(path.join(workDir, 'sub', 'node_modules', 'foo', 'a.js'), 'export const foo = 1;\n');

const tools = new Map(agentTools(workDir));
const wsList = tools.get('ws_list')!;
const wsSearch = tools.get('ws_search')!;
const sig = new AbortController().signal;

test('ws_list and ws_search block bare node_modules root while allowing targeted packages and normal workspace scans', async () => {
  for (const badPath of ['node_modules', 'node_modules/', './node_modules', 'sub/node_modules']) {
    const listed = await wsList.run({ path: badPath }, sig);
    assert.equal(listed.ok, false, `ws_list should reject bare ${badPath}`);
    assert.match(listed.text, /node_modules\/<package>/);

    const searched = await wsSearch.run({ query: 'Scene', path: badPath }, sig);
    assert.equal(searched.ok, false, `ws_search should reject bare ${badPath}`);
    assert.match(searched.text, /node_modules\/<package>/);
  }

  // Targeted package inside node_modules stays readable/searchable.
  const listThree = await wsList.run({ path: 'node_modules/three' }, sig);
  assert.equal(listThree.ok, true);
  assert.match(listThree.text, /index\.d\.ts/);

  const searchThree = await wsSearch.run({ query: 'Scene', path: 'node_modules/three' }, sig);
  assert.equal(searchThree.ok, true);
  assert.match(searchThree.text, /index\.d\.ts:1:/);

  const searchSingleFile = await wsSearch.run({ query: 'THREE_VERSION', path: 'node_modules/three/build/three.module.js' }, sig);
  assert.equal(searchSingleFile.ok, true);
  assert.match(searchSingleFile.text, /THREE_VERSION/);

  // Root workspace search works and skips node_modules via walk().
  const rootSearch = await wsSearch.run({ query: 'Scene' }, sig);
  assert.equal(rootSearch.ok, true);
  assert.equal(rootSearch.text, 'No matches.');

  const appSearch = await wsSearch.run({ query: 'appReady' }, sig);
  assert.equal(appSearch.ok, true);
  assert.match(appSearch.text, /src\/app\.ts:1:/);
});
