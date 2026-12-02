import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APPROVAL_MODES, approvalMeta, parseApproval } from '../../src/lib/approval.ts';

test('parseApproval reads valid agent_json values and falls back to ask', () => {
  assert.equal(parseApproval(null), 'ask');
  assert.equal(parseApproval(undefined), 'ask');
  assert.equal(parseApproval(''), 'ask');
  assert.equal(parseApproval('{broken'), 'ask');
  assert.equal(parseApproval(JSON.stringify({ approval: 'unknown' })), 'ask');
  assert.equal(parseApproval(JSON.stringify({ approval: 'edits' })), 'edits');
  assert.equal(parseApproval(JSON.stringify({ approval: 'all' })), 'all');
});

test('approvalMeta returns each mode and defaults unknown ids to ask', () => {
  assert.deepEqual(
    APPROVAL_MODES.map((m) => m.id),
    ['ask', 'edits', 'all'],
  );
  assert.equal(approvalMeta('ask').badge, 'Default');
  assert.equal(approvalMeta('edits').short, 'Auto edits');
  assert.equal(approvalMeta('all').danger, true);
  assert.equal(approvalMeta(undefined).id, 'ask');
});
