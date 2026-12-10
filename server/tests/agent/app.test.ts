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
const { appLine, appPrompt } = await import('../../src/agent/app.ts');
const call = (name: string, args: Record<string, unknown>, t = tools()) => t.get(name)!.run(args, new AbortController().signal);

test('a run gets the app tools and skill_create only when asked for, and their prompt lines with them', () => {
  assert.deepEqual([...tools().keys()], ['app_overview', 'app_help', 'skill_create', 'skill_write']);
  assert.deepEqual([...new Map(appAgentTools({ approval: 'all', mustPlan: false, app: false, skill: false })).keys()], []);
  assert.deepEqual([...new Map(appAgentTools({ approval: 'all', mustPlan: false, app: false, skill: true })).keys()], ['skill_create', 'skill_write']);
  assert.equal(appPrompt({ app: false, skill: false }), appLine('agent'));
  assert.match(appLine('agent'), /^You run inside Trev LLM, .*This is an Agent run\. .*unless they name Trev LLM\.$/);
  assert.match(appPrompt({ app: true, skill: false }), /app_help reads/);
  assert.doesNotMatch(appPrompt({ app: true, skill: false }), /skill_create/);
});

test('app_overview and app_help read the app', async () => {
  const o = await call('app_overview', {});
  assert.match(o.text, /Trevs \(1\): C\+\+ lab \(default icon\)/);
  assert.match(o.text, /Notebooks \(1\): English \(default icon\)/);
  const h = await call('app_help', { guide: 'agent', lang: 'vi' });
  assert.equal(h.ok, true);
  assert.doesNotMatch(h.text, /\(help:/);
  assert.equal((await call('app_help', { guide: 'nope' })).ok, false);
});

test('skill_create writes a skill the agent can run at once, refuses bad names, paths out and silent overwrites', async () => {
  const { buildToolset } = await import('../../src/tools/index.ts');
  // a run's toolset taken before the skill existed still finds it; a plain chat has no skill_run
  const agentTools = await buildToolset({ approval: 'ask', mustPlan: false });
  const made = await call('skill_create', {
    name: 'say-hi',
    description: 'Says hi. Use when the user asks for a greeting.',
    instructions: 'Run `node scripts/hi.js <name>`.',
    files: [{ path: 'scripts/hi.js', content: 'console.log("hi " + process.argv[2])' }],
  });
  assert.equal(made.ok, true, made.text);
  const ran = await agentTools.entries.get('skill_run')!.run({ skill: 'say-hi', script: 'scripts/hi.js', args: ['Trev'] }, new AbortController().signal);
  assert.match(ran.text, /hi Trev/);
  // "Never ask" asks nothing; before a plan-first run's plan is OK'd, a script asks even then, and only this once
  const args = { skill: 'say-hi', script: 'scripts/hi.js' };
  assert.equal(agentTools.entries.get('skill_run')!.approvalKey(args), 'skill_run:say-hi/scripts/hi.js');
  assert.equal((await buildToolset({ approval: 'all', mustPlan: false })).entries.get('skill_run')!.approvalKey(args), null);
  assert.equal((await buildToolset({ approval: 'all', mustPlan: true })).entries.get('skill_run')!.approvalKey(args), 'plan-first:skill_run:say-hi/scripts/hi.js');
  assert.equal((await buildToolset(false)).entries.has('skill_run'), false);
  assert.equal((await call('skill_create', { name: 'say-hi', description: 'x', instructions: 'y' })).ok, false);
  assert.equal((await call('skill_create', { name: 'Say Hi', description: 'x', instructions: 'y' })).ok, false);
  await assert.rejects(call('skill_create', { name: 'evil', description: 'x', instructions: 'y', files: [{ path: '../escape.txt', content: 'x' }] }), /Invalid path/);
  assert.equal(tools('ask').get('skill_create')!.approvalKey({}), 'agent:app:write');
});

test('skill_write changes one file of a skill and leaves the rest, adds new ones, and refuses paths out', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const { SKILLS_DIR } = await import('../../src/core/db.ts');
  await call('skill_create', { name: 'tidy-up', description: 'Tidies. Use when asked to tidy.', instructions: 'Old steps.', files: [{ path: 'scripts/t.js', content: 'keep me' }] });
  const dir = path.join(SKILLS_DIR, 'tidy-up');
  const md = '---\nname: tidy-up\ndescription: Tidies. Use when asked to tidy.\n---\n\nNew steps.\n';
  assert.equal((await call('skill_write', { name: 'tidy-up', path: 'SKILL.md', content: md })).ok, true);
  assert.equal(readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), md);
  assert.equal(readFileSync(path.join(dir, 'scripts/t.js'), 'utf8'), 'keep me'); // the other files stay
  assert.equal((await call('skill_write', { name: 'tidy-up', path: 'references/rules.md', content: 'Rules.' })).ok, true);
  assert.equal(readFileSync(path.join(dir, 'references/rules.md'), 'utf8'), 'Rules.');
  assert.equal((await call('skill_write', { name: 'tidy-up', path: 'SKILL.md', content: 'no front matter' })).ok, false);
  assert.equal((await call('skill_write', { name: 'tidy-up', path: '../out.txt', content: 'x' })).ok, false);
  assert.equal(existsSync(path.join(SKILLS_DIR, 'out.txt')), false);
  assert.equal((await call('skill_write', { name: 'nope', path: 'SKILL.md', content: md })).ok, false);
  assert.equal(tools('ask').get('skill_write')!.approvalKey({}), 'agent:app:write');
});
