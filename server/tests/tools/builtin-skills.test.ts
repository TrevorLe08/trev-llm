import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { addBuiltinSkill, builtinSkills, checkSkill, removeSkill, scanSkills, seedBuiltinSkills, suggestedSkills } = await import('../../src/tools/skills.ts');
const { db, SKILLS_DIR } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const FOLDERS = ['trev-brainstorming', 'trev-perspective', 'trev-prompt', 'trev-search-lite'];

test('the built-in skills pass the skill check with no problem or warning, and have the lifecycle fields', () => {
  assert.deepEqual(builtinSkills().map((b) => b.folder).sort(), FOLDERS);
  for (const b of builtinSkills()) {
    assert.equal(b.name, b.folder);
    const md = readFileSync(path.join(import.meta.dirname, '../../src/tools/builtin-skills', b.folder, 'SKILL.md'), 'utf8');
    for (const field of ['risk:', 'source:', 'date_added:']) assert.match(md, new RegExp(`^${field}`, 'm'), `${b.folder} ${field}`);
    const issues = checkSkill({ name: b.name, description: b.description, dir: path.join(import.meta.dirname, '../../src/tools/builtin-skills', b.folder), enabled: true, scope: 'both', manual: false, hasScripts: false });
    assert.deepEqual(issues, [], b.folder);
  }
});

test('only trev-search-lite goes in on start, once; the others are suggested, and a deleted one stays out', () => {
  seedBuiltinSkills();
  assert.deepEqual(scanSkills().map((s) => s.name), ['trev-search-lite']);
  assert.deepEqual(suggestedSkills().map((b) => b.folder).sort(), ['trev-brainstorming', 'trev-perspective', 'trev-prompt']);

  removeSkill(path.join(SKILLS_DIR, 'trev-search-lite'));
  seedBuiltinSkills(); // the next start
  assert.equal(existsSync(path.join(SKILLS_DIR, 'trev-search-lite')), false);
  assert.ok(suggestedSkills().some((b) => b.folder === 'trev-search-lite'));

  addBuiltinSkill('trev-brainstorming');
  assert.ok(existsSync(path.join(SKILLS_DIR, 'trev-brainstorming', 'references', 'lenses.md')));
  assert.throws(() => addBuiltinSkill('trev-brainstorming'), /already installed/);
  assert.throws(() => addBuiltinSkill('../core'), /No built-in skill/);
});

test('the user’s own folder of a built-in name is kept and the built-in is not suggested over it', () => {
  mkdirSync(path.join(SKILLS_DIR, 'trev-prompt'), { recursive: true });
  writeFileSync(path.join(SKILLS_DIR, 'trev-prompt', 'SKILL.md'), '---\nname: trev-prompt\ndescription: Mine. Use when asked.\n---\nMine.\n');
  assert.throws(() => addBuiltinSkill('trev-prompt'), /already installed/);
  assert.match(readFileSync(path.join(SKILLS_DIR, 'trev-prompt', 'SKILL.md'), 'utf8'), /Mine\./);
  assert.ok(!suggestedSkills().some((b) => b.folder === 'trev-prompt'));
});
