import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandAgentCommand } from '../../src/agent/commands.ts';

test('/init and /review become their instructions, with what the user added', () => {
  assert.match(expandAgentCommand('/init')!, /write the folder's rules file/);
  assert.match(expandAgentCommand('/init note the Docker setup')!, /The user adds: note the Docker setup$/);
  assert.match(expandAgentCommand('/review')!, /Change nothing[\s\S]*What to review: the uncommitted changes$/);
  assert.match(expandAgentCommand('/review branch feat-x')!, /What to review: branch feat-x$/);
});

test('/plan, /browser and /remember become their instructions, and so does /first-test', () => {
  assert.match(expandAgentCommand('/plan add dark mode')!, /whole plan in "plan"[\s\S]*Proceed with this plan\?[\s\S]*Change no file[\s\S]*The task: add dark mode$/);
  assert.match(expandAgentCommand('/plan')!, /No task given/);
  assert.match(expandAgentCommand('/browser check the login')!, /browser_open[\s\S]*The task: check the login$/);
  assert.match(expandAgentCommand('/remember')!, /"Lessons" heading/);
  assert.equal(expandAgentCommand('/learn'), expandAgentCommand('/remember')); // older chats
  assert.match(expandAgentCommand('/debug the total is wrong')!, /3 to 5 hypotheses[\s\S]*\[debug H<n>\][\s\S]*CONFIRMED, REJECTED or INCONCLUSIVE[\s\S]*Fix only what a log line proved[\s\S]*remove every debug-log line[\s\S]*The bug: the total is wrong$/);
  assert.match(expandAgentCommand('/debug')!, /No bug given/);
  assert.equal(expandAgentCommand('/debugger'), null);
  assert.match(expandAgentCommand('/first-test giảm giá 10%')!, /tests before the code[\s\S]*from the user's request alone[\s\S]*see them fail[\s\S]*the tests are locked[\s\S]*The task: giảm giá 10%$/);
  assert.match(expandAgentCommand('/first-test')!, /No task given/);
});

test('/tutor teaches from the code with the notebook tutor\'s skill map, changing no file', () => {
  assert.match(expandAgentCommand('/tutor va chạm')!, /ONE question[\s\S]*Change no file of the project[\s\S]*# Skill map[\s\S]*# Be strict[\s\S]*The user's request: va chạm$/);
  assert.match(expandAgentCommand('/tutor')!, /No topic given/);
  assert.equal(expandAgentCommand('/tutorial'), null);
});

test('the commands anywhere else, or a longer word, are left alone', () => {
  assert.equal(expandAgentCommand('please /review it'), null);
  assert.equal(expandAgentCommand('/initial plan'), null);
  assert.equal(expandAgentCommand('/reviews'), null);
});

test('/verify runs the change and reports a verdict, fixing nothing', () => {
  assert.match(expandAgentCommand('/verify')!, /Fix nothing: report[\s\S]*off the happy path[\s\S]*Verdict: PASS[\s\S]*What to verify: the uncommitted changes$/);
  assert.match(expandAgentCommand('/verify the refund flow')!, /What to verify: the refund flow$/);
  assert.equal(expandAgentCommand('/verifying'), null);
});
