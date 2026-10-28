import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterSummary, descend, pathTo } from '../../src/chat/tree.ts';

test('tree path and descend', () => {
  const n = (id: string, parent_id: string | null) => ({ id, parent_id });
  // u1 -> a1, a2 (regenerated) ; a2 -> u2 -> a3
  const nodes = [n('u1', null), n('a1', 'u1'), n('a2', 'u1'), n('u2', 'a2'), n('a3', 'u2')];
  assert.deepEqual(pathTo(nodes, 'a3').map((x) => x.id), ['u1', 'a2', 'u2', 'a3']);
  assert.deepEqual(pathTo(nodes, null), []);
  assert.equal(descend(nodes, 'u1'), 'a3');
  assert.equal(descend(nodes, 'a1'), 'a1');
});

test('afterSummary: the latest summary replaces everything before it', () => {
  const m = (role: string, content: string) => ({ role, content });
  const path = [m('user', 'a'), m('assistant', 'b'), m('summary', 'S1'), m('user', 'c'), m('assistant', 'd'), m('summary', 'S2'), m('user', 'e')];
  assert.deepEqual(afterSummary(path), { summary: 'S2', rest: [m('user', 'e')] });
  assert.deepEqual(afterSummary(path.slice(0, 5)), { summary: 'S1', rest: [m('user', 'c'), m('assistant', 'd')] });
  assert.deepEqual(afterSummary(path.slice(0, 2)), { summary: '', rest: path.slice(0, 2) });
  // an empty (failed / stopped) summary is ignored
  assert.deepEqual(afterSummary([m('user', 'a'), m('summary', ' '), m('user', 'b')]), { summary: '', rest: [m('user', 'a'), m('user', 'b')] });
});
