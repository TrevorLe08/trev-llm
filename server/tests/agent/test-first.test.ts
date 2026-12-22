import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { agentTools, isCheck } = await import('../../src/agent/tools.ts');
const { isTestFile, newTestFirst, notLoaded, testFirstFrom } = await import('../../src/agent/test-first.ts');
const { screenshotTool } = await import('../../src/agent/screenshot.ts');
const work = mkdtempSync(path.join(tmpdir(), 'webgenai-work-'));
const { db } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
});
const signal = () => new AbortController().signal;

test('which files are tests', () => {
  for (const yes of ['tests/cart.ts', 'src/cart.test.ts', 'pkg\\cart_test.go', 'test_cart.py', 'src/CartTest.java', 'spec/cart_spec.rb', 'src/__tests__/a.js']) assert.ok(isTestFile(yes), yes);
  for (const no of ['src/cart.ts', 'src/latest.ts', 'src/contest.py', 'src/testing-tools.ts', 'src/inspect.ts']) assert.ok(!isTestFile(no), no);
});

test('/first-test: no code before a test, none unasked before a failing run, and the tests locked after it, whatever the approval mode', async () => {
  const check = { note: '', testFirst: newTestFirst() };
  const t = Object.fromEntries(agentTools(work, 'all', false, check));
  const code = { path: 'add.js', content: 'exports.add = (a, b) => a + b;\n' };
  const spec = { path: 'add.test.js', content: "const { add } = require('./add.js');\nif (add(2, 3) !== 5) process.exit(1);\n" };

  assert.equal(t.ws_write.approvalKey(code), null); // no card for a refusal
  assert.match((await t.ws_write.run(code, signal())).text, /no test is written yet/);
  assert.ok(!existsSync(path.join(work, 'add.js')));
  assert.equal((await t.ws_write.run({ path: 'package.json', content: '{}' }, signal())).ok, true); // what running tests needs
  assert.equal(t.ws_write.approvalKey(spec), null);
  assert.equal((await t.ws_write.run(spec, signal())).ok, true);

  assert.equal(t.ws_write.approvalKey(code), 'plan-first:first-test:early');
  assert.equal((await t.run_command.run({ command: 'node add.test.js' }, signal())).ok, false); // there is no add.js: nothing was checked
  assert.equal(check.testFirst.red, false);
  assert.equal(t.ws_write.approvalKey(code), 'plan-first:first-test:early');
  const stub = { path: 'add.js', content: "exports.add = () => { throw new Error('not implemented'); };\n" };
  assert.equal(t.ws_write.approvalKey(stub), null);
  assert.equal((await t.ws_write.run(stub, signal())).ok, true);
  assert.equal(t.ws_edit.approvalKey({ path: 'add.js', old_str: "throw new Error('not implemented');", new_str: 'return 5;' }), 'plan-first:first-test:early');
  assert.equal((await t.run_command.run({ command: 'node add.test.js' }, signal())).ok, false);
  assert.equal(check.testFirst.red, true);
  assert.equal(t.ws_write.approvalKey(code), null);
  assert.equal((await t.ws_write.run(code, signal())).ok, true);
  assert.equal((await t.run_command.run({ command: 'node add.test.js' }, signal())).ok, true);

  assert.equal(t.ws_edit.approvalKey({ path: 'add.test.js' }), 'plan-first:first-test:locked');
  assert.equal(t.ws_delete.approvalKey({ path: 'add.test.js' }), 'plan-first:first-test:locked');
  assert.equal(t.ws_move.approvalKey({ from: 'add.test.js', to: 'old.js' }), 'plan-first:first-test:locked');
  assert.equal(t.ws_write.approvalKey({ path: 'more.test.js', content: '' }), null); // one more test is fine
  // it passes, but nothing has shown it can fail: asked once to break the code
  const bare = await t.finish.run({ summary: 'ok' }, signal());
  assert.equal(bare.ok, false);
  assert.match(bare.text, /Break the code on purpose/);
  for (const body of ['a - b', 'a + b']) {
    assert.equal((await t.ws_edit.run({ path: 'add.js', old_str: body === 'a - b' ? 'a + b' : 'a - b', new_str: body }, signal())).ok, true);
    await t.run_command.run({ command: 'node add.test.js' }, signal());
  }
  assert.equal(check.testFirst.bitten, true);
  assert.doesNotMatch((await t.finish.run({ summary: 'ok' }, signal())).text, /Tests changed|on purpose/);

  writeFileSync(path.join(work, 'add.test.js'), 'process.exit(0)\n'); // as a command could
  const sent = await t.finish.run({ summary: 'ok' }, signal());
  assert.equal(sent.ok, false);
  assert.match(sent.text, /had locked: add\.test\.js\. Put back/);
  assert.equal(t.ws_write.approvalKey(spec), null); // the same text again
  assert.equal(t.ws_write.approvalKey({ ...spec, content: 'process.exit(0)\n' }), 'plan-first:first-test:locked');
  assert.match((await t.finish.run({ summary: 'ok' }, signal())).text, /Tests changed by a command after they were locked, without asking you: add\.test\.js\./);
  assert.match(readFileSync(path.join(work, 'add.js'), 'utf8'), /a \+ b/);
});

test('without /first-test nothing is held; a task that asked the user goes on where it stood', () => {
  const t = Object.fromEntries(agentTools(work, 'all'));
  assert.equal(t.ws_edit.approvalKey({ path: 'add.test.js' }), null);
  const call = (name: string, args: object, status: 'done' | 'error') => ({ id: name, name, args: JSON.stringify(args), status });
  const wrote = call('ws_write', { path: 'tests/a.ts' }, 'done');
  const failed = call('run_command', { command: 'npm test' }, 'error');
  const passed = call('run_command', { command: 'npm test' }, 'done');
  const at = (...calls: ReturnType<typeof call>[]) => {
    const { sums: _, ...s } = testFirstFrom([{ content: '', calls }], isCheck);
    return Object.keys(s).filter((k) => s[k as keyof typeof s]);
  };
  assert.deepEqual(at(failed, wrote), ['written']); // failed before the test was there
  assert.deepEqual(at(wrote, failed), ['written', 'red']);
  assert.deepEqual(at(wrote, passed), ['written']); // passed at once: proves nothing
  assert.deepEqual(at(wrote, failed, passed, failed), ['written', 'red', 'green', 'bitten']);
  assert.deepEqual(at(wrote, failed, passed, call('run_command', { command: 'npx eslint src' }, 'error')), ['written', 'red', 'green']); // a lint is not a test
});

test('a run whose tests could not load is not a failing test', () => {
  for (const out of ["Error: Cannot find module './add.js'", "E   ModuleNotFoundError: No module named 'cart'", "src/a.test.ts(1,10): error TS2305: Module has no exported member", 'No test files found, exiting with code 1', "cart_test.go:8: undefined: Total\nFAIL [build failed]"]) assert.ok(notLoaded(out), out);
  for (const out of ['AssertionError [ERR_ASSERTION]: 6 !== 5', 'E   assert 4 == 5', "expected 'a' to be 'b'", 'Error: not implemented', "Cannot find module './b'\nAssertionError: 1 !== 2", 'exit code 1']) assert.ok(!notLoaded(out), out);
});

test('without /browser, screenshot shows picture files only', async () => {
  const shot = screenshotTool(work, () => true, true, 'all', false)[1];
  writeFileSync(path.join(work, 'dot.png'), Buffer.from('iVBORw0KGgo=', 'base64'));
  assert.equal((await shot.run({ target: 'dot.png' }, signal())).ok, true);
  for (const target of ['http://localhost:5173/', 'http://localhost:5173/a.png', 'index.html']) assert.match((await shot.run({ target }, signal())).text, /only when the user runs \/browser/);
});
