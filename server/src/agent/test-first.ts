import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { Round } from '../tools/index.ts';

// /first-test (agent/commands.ts): the tests are written and seen to fail before the code, and stay as they are after.
// The prompt says so; this holds the agent to it: code before a test is refused, code before a failing run and any
// change to a test after it ask the user, in every approval mode.
// Where the rules come from: a failure must be the assertion's, not an import's, with empty stubs allowed to get there
// (nizos/tdd-guard); the code broken on purpose to see the tests catch it (obra/superpowers, "mutation check"); tests
// kept from being edited and a way out when one is wrong (ImpossibleBench, arXiv 2510.20270); all cases listed before
// the code, not one at a time (martinfowler.com, "TDD inside the agent loop").
export const FIRST_TEST_COMMAND = /^\/first-test(?=\s|$)/;
export const FIRST_TEST_KEY = 'first-test:'; // after PLAN_KEY, then 'early' or 'locked' (the approval card says why)

const TEST_FILE = /(?:^|\/)(?:[Tt]ests?|__tests__|[Ss]pecs?|e2e)\/|(?:^|\/)test_[^/]+$|[._-](?:tests?|spec)\.[^/.]+$|[a-z](?:Tests?|Spec)\.(?:java|kt|cs|swift|php|scala)$/;
export const isTestFile = (file: string) => TEST_FILE.test(file.replaceAll('\\', '/'));

// The tests never got to check anything: a missing module or name, a typo, no test found. Only when no check failed too.
const NOT_LOADED =
  /Cannot find (?:module|package)|ERR_MODULE_NOT_FOUND|Failed to (?:load url|resolve import)|does not provide an export|ModuleNotFoundError|ImportError|IndentationError|SyntaxError(?!.*JSON)|error TS\d|error\[E\d+\]|cannot find symbol|undefined: \w|\[build failed\]|no tests? (?:ran|found|collected|files)|collected 0 items|not recognized as|command not found/i;
const CHECK_FAILED = /AssertionError|ERR_ASSERTION|assertion .*failed|panicked at|^E\s+assert|^\s*(?:-\s*)?expected\b|\bexpected\b.*\b(?:received|got|to|but|actual)\b|not implemented|NotImplementedError/im;
export const notLoaded = (out: string) => NOT_LOADED.test(out) && !CHECK_FAILED.test(out);

// An empty body that says so, enough for the tests to load and fail at their checks. shortcut: a word and a length, not
// a reading of the code; the user still sees it in the changes
const STUB = /not[ _-]?implemented|NotImplementedError|\b(?:todo|unimplemented)!/i;
export const isStub = (text: string) => STUB.test(text) && text.split('\n').length <= 60;

// red: a test run failed at a check since a test was written. green: passed after that. bitten: failed again after
// passing, the code broken on purpose. sums: the test files as last written, to see one changed by a command.
export type TestFirst = { written: boolean; red: boolean; green: boolean; bitten: boolean; sums: Map<string, string> };
export const newTestFirst = (): TestFirst => ({ written: false, red: false, green: false, bitten: false, sums: new Map() });
const RUNS_TESTS = /test|spec|jest|mocha|\bava\b|\btox\b/i; // not a lint or a build
export function testRan(t: TestFirst, command: string, passed: boolean, out: string) {
  if (!t.written || (!passed && notLoaded(out))) return;
  if (!t.red) t.red = !passed;
  else if (!RUNS_TESTS.test(command)) return;
  else if (passed) t.green = true;
  else if (t.green) t.bitten = true;
}
export const sumOfText = (text: string | Buffer) => createHash('sha1').update(text).digest('hex');
export const sumOf = (full: string) => (existsSync(full) ? sumOfText(readFileSync(full)) : '');

// Where a /first-test task stands from its earlier replies' calls: it asked the user something and goes on now.
export function testFirstFrom(rounds: Round[], isCheck: (command: string) => boolean): TestFirst {
  const t = newTestFirst();
  for (const c of rounds.flatMap((r) => r.calls)) {
    let a: Record<string, unknown>;
    try {
      a = JSON.parse(c.args || '{}') as Record<string, unknown>;
    } catch {
      continue;
    }
    if (/^ws_(write|edit)$/.test(c.name) && c.status === 'done' && isTestFile(String(a.path ?? ''))) t.written = true;
    if (c.name === 'run_command' && /^(done|error)$/.test(c.status) && isCheck(String(a.command ?? ''))) testRan(t, String(a.command), c.status === 'done', c.result ?? '');
  }
  return t;
}
