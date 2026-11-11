import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run } = await import('../../src/core/db.ts');
const { appAgentTools } = await import('../../src/agent/app.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

run('INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, 0, 0)', 'p1111111', 'C++ lab');
run('INSERT INTO notebooks (id, name, created_at, updated_at) VALUES (?, ?, 0, 0)', 'n2222222', 'English');

const tools = (approval: 'ask' | 'all' = 'all', mustPlan = false) => new Map(appAgentTools({ approval, mustPlan }));
const call = (name: string, args: Record<string, unknown>, t = tools()) => t.get(name)!.run(args, new AbortController().signal);

test('app_set_icon sets an emoji on a Trev or notebook, and refuses text', async () => {
  assert.equal((await call('app_set_icon', { kind: 'trev', name: 'c++ lab', icon: '🧠' })).ok, true);
  assert.equal(get<{ icon: string }>('SELECT icon FROM projects WHERE id = ?', 'p1111111')!.icon, '🧠');
  assert.equal((await call('app_set_icon', { kind: 'notebook', name: 'n222', icon: '🇬🇧' })).ok, true);
  assert.equal(get<{ icon: string }>('SELECT icon FROM notebooks WHERE id = ?', 'n2222222')!.icon, '🇬🇧');
  assert.equal((await call('app_set_icon', { kind: 'trev', name: 'C++ lab', icon: 'brain' })).ok, false);
  await assert.rejects(call('app_set_icon', { kind: 'trev', name: 'Nope', icon: '🧠' }), /No Trev "Nope"\. Trevs: C\+\+ lab/);
  // asks in the ask mode; held while a plan-first run has not shown its plan
  assert.equal(tools('ask').get('app_set_icon')!.approvalKey({}), 'agent:app:write');
  await assert.rejects(call('app_set_icon', { kind: 'trev', name: 'C++ lab', icon: '' }, tools('all', true)), /plan first/);
});

test('app_overview and app_help read the app', async () => {
  const o = await call('app_overview', {});
  assert.match(o.text, /Trevs \(1\): C\+\+ lab 🧠/);
  assert.match(o.text, /Notebooks \(1\): English 🇬🇧/);
  const h = await call('app_help', { guide: 'agent', lang: 'vi' });
  assert.equal(h.ok, true);
  assert.doesNotMatch(h.text, /\(help:/);
  assert.equal((await call('app_help', { guide: 'nope' })).ok, false);
});
