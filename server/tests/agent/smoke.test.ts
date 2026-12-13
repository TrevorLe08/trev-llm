import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { describeExitCode, smokeRun } from '../../src/agent/smoke.ts';

function runNode(code: string, opts: Omit<Parameters<typeof smokeRun>[0], 'cmd' | 'args' | 'cwd' | 'env'> = {}) {
  return smokeRun({
    cmd: process.execPath,
    args: ['-e', code],
    cwd: tmpdir(),
    env: process.env,
    ...opts,
  });
}

test('smokeRun verdicts cover until-match, alive, crash exit, expectExit, fail pattern, and quick exit', async () => {
  const r1 = await runNode("console.log('SMOKE_OK'); setInterval(()=>{},1000)", { seconds: 10, until: /SMOKE_OK/i });
  assert.equal(r1.verdict, 'PASS');
  assert.equal(r1.ok, true);
  assert.ok(r1.ms < 8000, `Expected early return on until match, took ${r1.ms}ms`);

  const r2 = await runNode('setInterval(()=>{},1000)', { seconds: 2 });
  assert.equal(r2.verdict, 'ALIVE');
  assert.equal(r2.ok, true);

  const r3 = await runNode('process.exit(3)', { seconds: 5 });
  assert.equal(r3.verdict, 'FAIL');
  assert.equal(r3.ok, false);
  assert.ok(r3.text.includes('code 3'), r3.text);

  const r4 = await runNode("console.log('done')", { expectExit: true, seconds: 5 });
  assert.equal(r4.verdict, 'PASS');
  assert.equal(r4.ok, true);

  const r5 = await runNode('setInterval(()=>{},1000)', { expectExit: true, seconds: 2 });
  assert.equal(r5.verdict, 'FAIL');
  assert.equal(r5.ok, false);

  const r6 = await runNode("console.error('Traceback (most recent call last):'); setInterval(()=>{},1000)", { seconds: 5 });
  assert.equal(r6.verdict, 'FAIL');
  assert.equal(r6.ok, false);
  assert.ok(r6.ms < 4000, `Expected early stop on failure pattern, took ${r6.ms}ms`);

  const r7 = await runNode("console.log('bye')");
  assert.equal(r7.verdict, 'EXITED');
  assert.equal(r7.ok, true);
});

test('describeExitCode decodes signed and unsigned Windows NTSTATUS codes', () => {
  assert.ok(describeExitCode(-1073741819).includes('access violation'));
  assert.ok(describeExitCode(3221225781).includes('DLL'));
});
