import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { strToU8, zipSync } from 'fflate';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { checkSkill, expandSkillCommand, installFiles, installZip, listSkillFiles, readSkillFile, readSkillText, saveSkillForm, scanSkills } = await import('../../src/tools/skills.ts');
const { db } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

// two skills named "dup" (a and b); the tests that read them install it when it is not there, so each runs on its own
const PACK = { 'pack/a/SKILL.md': '---\nname: dup\ndescription: A\n---\n', 'pack/a/refs/x/SKILL.md': 'nested', 'pack/b/SKILL.md': '---\nname: dup\ndescription: B\n---\n' };
const withPack = () => existsSync(path.join(dataDir, 'skills/a')) || installZip(zip(PACK), 'pack.zip');

test('zip with several skills installs each; nested SKILL.md stays inside its parent', () => {
  const installed = installZip(zip(PACK), 'pack.zip');
  assert.deepEqual(installed.sort(), ['a', 'b']);
  assert.ok(existsSync(path.join(dataDir, 'skills/a/refs/x/SKILL.md')));
  // same front-matter name twice: still addressable separately
  assert.deepEqual(scanSkills().map((s) => s.name).sort(), ['dup', 'dup-2']);
});

test('zip-slip rejects the whole zip and writes nothing', () => {
  assert.throws(() => installZip(zip({ 'SKILL.md': 'x', '../../evil.txt': 'pwned' }), 'evil.zip'), /Invalid path/);
  assert.ok(!existsSync(path.join(dataDir, 'skills/evil')));
  assert.ok(!existsSync(path.join(dataDir, 'evil.txt')));
});

test('skill_read cannot leave the skill folder', () => {
  withPack();
  const skill = scanSkills().find((s) => s.dir.endsWith(`${path.sep}a`))!;
  assert.match(readSkillFile(skill), /refs\/x\/SKILL.md[\s\S]*--- SKILL.md ---/);
  assert.throws(() => readSkillFile(skill, '../b/SKILL.md'), /outside the skill/);
  assert.throws(() => readSkillFile(skill, path.join(dataDir, 'app.db')), /outside the skill/);
});

test('/skill-name inlines that skill; other text is untouched', () => {
  withPack();
  const skills = scanSkills();
  const out = expandSkillCommand('/dup-2 tóm tắt file này', skills);
  assert.match(out, /^The user called the skill "dup-2"/);
  assert.match(out, /<skill name="dup-2">[\s\S]*description: B[\s\S]*<\/skill>\n\ntóm tắt file này$/);
  assert.match(expandSkillCommand('/dup-2', skills), /The user wrote nothing else/);
  assert.equal(expandSkillCommand('/khong-co tóm tắt', skills), '/khong-co tóm tắt');
  // anywhere as its own word; the text stays as written
  assert.match(expandSkillCommand('dùng /dup-2 ở giữa câu', skills), /<skill name="dup-2">[\s\S]*<\/skill>\n\ndùng \/dup-2 ở giữa câu$/);
  assert.equal(expandSkillCommand('xem a/dup-2 và https://x.io/dup-2', skills), 'xem a/dup-2 và https://x.io/dup-2');
  const twice = expandSkillCommand('/dup-2 rồi /dup-2 lần nữa', skills);
  assert.equal(twice.match(/<skill name=/g)?.length, 1);
  const disabled = skills.map((s) => ({ ...s, enabled: false }));
  assert.equal(expandSkillCommand('/dup-2 x', disabled), '/dup-2 x');
});

test('folder upload installs under its folder name; binary files are flagged, not dumped', () => {
  const installed = installFiles(
    {
      'my-folder/SKILL.md': strToU8('---\nname: folder-skill\ndescription: từ thư mục\n---\nXem assets/logo.png'),
      'my-folder/assets/logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 1]),
    },
    'skill',
  );
  assert.deepEqual(installed, ['my-folder']);
  const skill = scanSkills().find((s) => s.name === 'folder-skill')!;
  assert.deepEqual(listSkillFiles(skill).sort(), ['SKILL.md', 'assets/', 'assets/logo.png']);
  assert.deepEqual(readSkillText(skill, 'assets/logo.png'), { text: '', binary: true, size: 7 });
  assert.match(readSkillText(skill, 'SKILL.md').text, /từ thư mục/);
  assert.match(readSkillFile(skill, 'assets/logo.png'), /is a binary file/);
});

test('checkSkill flags what makes a skill hard for the AI to pick or follow', () => {
  installFiles(
    {
      'good/SKILL.md': strToU8('---\nname: good-one\ndescription: Converts CSV files to charts. Use when the user asks for a chart from a CSV.\n---\nRun `scripts/plot.py <file>`, read references/style.md for colours.'),
      'good/scripts/plot.py': strToU8('print(1)'),
      'good/references/style.md': strToU8('x'),
      'bad/SKILL.md': strToU8('---\nname: Bad Skill\ndescription: charts\n---\nRun scripts/missing.py first.'),
      'bad/scripts/run.rb': strToU8('puts 1'),
      'bad/references/extra.md': strToU8('x'),
      'empty/SKILL.md': strToU8('---\nname: empty\n---\n'),
    },
    'skill',
  );
  const byName = (n: string) => checkSkill(scanSkills().find((s) => s.name === n)!);
  assert.deepEqual(byName('good-one'), []);
  const bad = byName('Bad Skill').map((i) => `${i.level}: ${i.text}`).join('\n');
  assert.match(bad, /warn: The description is very short/);
  assert.match(bad, /warn: The name "Bad Skill"/);
  assert.match(bad, /error: SKILL.md mentions scripts\/missing.py/);
  assert.match(bad, /info: Never mentioned .*references\/extra.md/);
  assert.match(bad, /info: Never mentioned .*scripts\/run.rb/);
  assert.match(bad, /warn: scripts\/run.rb can't be run here/);
  const empty = byName('empty').map((i) => i.level);
  assert.deepEqual(empty, ['error', 'error']); // no description, no instructions
});

test('Stop ends a running skill script with what it started, instead of waiting for it', async () => {
  const { runSkillScript } = await import('../../src/tools/skills.ts');
  const { writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(path.join(tmpdir(), 'webgenai-skill-'));
  const win = process.platform === 'win32';
  writeFileSync(path.join(dir, win ? 'slow.cmd' : 'slow.sh'), win ? '@ping -n 30 127.0.0.1 >nul\r\n' : 'sleep 30\n'); // cmd runs ping as its own child
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 300);
  const t = Date.now();
  const r = await runSkillScript({ dir }, win ? 'slow.cmd' : 'slow.sh', [], ac.signal);
  assert.ok(Date.now() - t < 5000, `took ${Date.now() - t} ms`);
  assert.match(r.text, /stopped by the user/);
  rmSync(dir, { recursive: true, force: true });
});

test('two skills of one upload that would share a folder are refused, and nothing is written', () => {
  assert.throws(() => installZip(zip({ 'my skill/SKILL.md': 'a', 'my!skill/SKILL.md': 'b' }), 'two.zip'), /both go in the folder "my-skill"/);
  assert.ok(!existsSync(path.join(dataDir, 'skills/my-skill')));
});

test('a toolset limited to some skills offers only those, and none when the set is empty (a notebook chat)', async () => {
  withPack();
  const { buildToolset } = await import('../../src/tools/index.ts');
  const named = await buildToolset(false, new Set(['dup-2']));
  assert.deepEqual(named.skillLines.map((s) => s.name), ['dup-2']);
  assert.ok(named.entries.has('skill_read'));
  const none = await buildToolset(false, new Set());
  assert.equal(none.skillLines.length, 0);
  assert.ok(!none.entries.has('skill_read'));
  assert.equal(none.prompt, '');
});

test('a chat lists each skill by the start of its description, in a short prompt; an agent run gets them whole', async () => {
  const { buildToolset, chatLine } = await import('../../src/tools/index.ts');
  assert.equal(chatLine('Short one.'), 'Short one.');
  const long = `Sourced web search on any topic, with links. Use when the user asks for sources or a fact-check. ${'Not for code. '.repeat(20)}`;
  assert.equal(chatLine(long), 'Sourced web search on any topic, with links. Use when the user asks for sources or a fact-check. Not for code. Not for code. Not for code. Not for code. Not for code. Not for code. Not for code. Not for code.');
  assert.ok(chatLine('x'.repeat(300)).endsWith('…')); // no sentence end: cut, marked
  installZip(zip({ 'long-skill/SKILL.md': `---\nname: long-skill\ndescription: ${long}\n---\n` }), 'long.zip');
  const chat = await buildToolset(false, new Set(['long-skill']));
  const agent = await buildToolset({ approval: 'ask', mustPlan: false }, new Set(['long-skill']));
  assert.ok(chat.skillLines[0].line.length < agent.skillLines[0].line.length);
  assert.ok(agent.skillLines[0].line.includes(long.trim()));
  assert.ok(chat.prompt.length < agent.prompt.length / 1.5, 'the chat prompt is the short one');
  assert.match(chat.prompt, /cannot run a skill's scripts/);
  assert.match(agent.prompt, /skill_run exactly as SKILL\.md shows/);
});

test('scope defaults to agent when scripts/ exists, respects frontmatter, and filters Chat vs Agent + manual mode', async () => {
  const { buildToolset } = await import('../../src/tools/index.ts');
  installFiles(
    {
      'auto-script/SKILL.md': strToU8('---\nname: auto-script\ndescription: Runs a script. Use when testing scripted default scope.\n---\nRun scripts/go.js.'),
      'auto-script/scripts/go.js': strToU8('console.log("ok")'),
      'chat-only/SKILL.md': strToU8('---\nname: chat-only\ndescription: Chat helper. Use when chatting.\nscope: chat\n---\nChat rules.'),
      'manual-skill/SKILL.md': strToU8('---\nname: manual-skill\ndescription: Manual helper.\ndisable-model-invocation: true\n---\nManual instructions.'),
    },
    'skill',
  );
  const byName = new Map(scanSkills().map((s) => [s.name, s]));
  assert.equal(byName.get('auto-script')!.hasScripts, true);
  assert.equal(byName.get('auto-script')!.scope, 'agent');
  assert.equal(byName.get('chat-only')!.scope, 'chat');
  assert.equal(byName.get('manual-skill')!.manual, true);
  // manual skills do not warn about missing "Use when…" phrasing
  assert.equal(checkSkill(byName.get('manual-skill')!).some((i) => i.text.includes('does not say when to use')), false);

  const chat = await buildToolset(false);
  const chatNames = chat.skillLines.map((s) => s.name);
  assert.ok(chatNames.includes('chat-only'));
  assert.ok(!chatNames.includes('auto-script'));
  assert.ok(!chatNames.includes('manual-skill'));

  const agent = await buildToolset({ approval: 'ask', mustPlan: false });
  const agentNames = agent.skillLines.map((s) => s.name);
  assert.ok(agentNames.includes('auto-script'));
  assert.ok(!agentNames.includes('chat-only'));
  assert.ok(!agentNames.includes('manual-skill'));

  // manual skill is omitted from prompt catalog, yet readable once explicitly invoked with /manual-skill
  await assert.rejects(() => chat.entries.get('skill_read')!.run({ skill: 'manual-skill' }, new AbortController().signal));
  const chatInvoked = await buildToolset(false, undefined, true, new Set(['manual-skill']));
  assert.ok(!chatInvoked.skillLines.some((s) => s.name === 'manual-skill'));
  const readManual = await chatInvoked.entries.get('skill_read')!.run({ skill: 'manual-skill' }, new AbortController().signal);
  assert.equal(readManual.ok, true);
  assert.match(readManual.text, /Manual instructions\./);

  // expandSkillCommand enforces mode and drops skill_run guidance in chat mode
  const all = scanSkills();
  assert.equal(expandSkillCommand('/auto-script run it', all, { mode: 'chat' }), '/auto-script run it');
  const chatExpanded = expandSkillCommand('/chat-only hi', all, { mode: 'chat' });
  assert.doesNotMatch(chatExpanded, /skill_run/);
  assert.match(chatExpanded, /This chat cannot run the skill.s scripts/);
});

test('runSkillScript sets WORKSPACE_DIR/WORKSPACE_DIRS and supports cwd="workspace"', async () => {
  const { runSkillScript } = await import('../../src/tools/skills.ts');
  installFiles(
    {
      'ws-skill/SKILL.md': strToU8('---\nname: ws-skill\ndescription: Inspects workspace. Use when checking workspace env.\n---\nRun scripts/env.js'),
      'ws-skill/scripts/env.js': strToU8('console.log(JSON.stringify({ cwd: process.cwd(), ws: process.env.WORKSPACE_DIR || null, all: process.env.WORKSPACE_DIRS || null, skill: process.env.SKILL_DIR || null }))'),
    },
    'skill',
  );
  const skill = scanSkills().find((s) => s.name === 'ws-skill')!;
  const ws1 = mkdtempSync(path.join(tmpdir(), 'webgenai-ws1-'));
  const ws2 = mkdtempSync(path.join(tmpdir(), 'webgenai-ws2-'));
  try {
    const defRun = await runSkillScript(skill, 'scripts/env.js', [], undefined, { workspaceDirs: [ws1, ws2] });
    assert.equal(defRun.ok, true);
    const defJson = JSON.parse(defRun.text.split('stdout:\n')[1]);
    assert.equal(path.resolve(defJson.cwd), path.resolve(skill.dir));
    assert.equal(path.resolve(defJson.ws), path.resolve(ws1));
    assert.equal(defJson.all, [ws1, ws2].join(path.delimiter));
    assert.equal(path.resolve(defJson.skill), path.resolve(skill.dir));

    const wsRun = await runSkillScript(skill, 'scripts/env.js', [], undefined, { workspaceDirs: [ws1, ws2], cwd: 'workspace' });
    assert.equal(wsRun.ok, true);
    const wsJson = JSON.parse(wsRun.text.split('stdout:\n')[1]);
    assert.equal(path.resolve(wsJson.cwd), path.resolve(ws1));

    const noWs = await runSkillScript(skill, 'scripts/env.js', [], undefined, { cwd: 'workspace' });
    assert.equal(noWs.ok, false);
    assert.match(noWs.text, /no working folder/);
  } finally {
    rmSync(ws1, { recursive: true, force: true });
    rmSync(ws2, { recursive: true, force: true });
  }
});

test('saveSkillForm protects SKILL.md case-insensitively and blocks symlink escapes', async () => {
  const { readFileSync, symlinkSync } = await import('node:fs');
  const dir = saveSkillForm({ name: 'safe-skill', description: 'desc', instructions: 'Keep this', files: {}, remove: [] });
  assert.throws(() => saveSkillForm({ name: 'safe-skill', description: 'desc', instructions: 'Keep this', files: { 'skill.md': strToU8('hacked') }, remove: [] }, dir), /Invalid file path/);
  saveSkillForm({ name: 'safe-skill', description: 'desc', instructions: 'Keep this', files: {}, remove: ['skill.md'] }, dir);
  assert.match(readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), /Keep this/);

  const outside = mkdtempSync(path.join(tmpdir(), 'webgenai-outside-'));
  try {
    symlinkSync(outside, path.join(dir, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(
      () => saveSkillForm({ name: 'safe-skill', description: 'desc', instructions: 'Keep this', files: { 'escape/pwn.txt': strToU8('x') }, remove: [] }, dir),
      /Invalid file path/,
    );
    assert.equal(existsSync(path.join(outside, 'pwn.txt')), false);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});
