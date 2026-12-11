import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolCall } from '../../src/types.ts';

const { groupHelpers, helperUsage, helperName } = await import('../../src/lib/helpers.ts');

const sub = (id: string, subId: string, args: object, usage?: { prompt: number; cached: number; out: number; usd: number; last?: number }): ToolCall =>
  ({ id, name: 'sub_agent', args: JSON.stringify(args), status: 'done', sub: { id: subId, model: 'm', steps: [], usage, window: 1000 } }) as ToolCall;

test('a subagent and its follow-ups are one helper; the ones the agent closed are marked', () => {
  const calls: ToolCall[] = [
    sub('c1', 'a1', { role: 'Price finder', task: 'find' }, { prompt: 300, cached: 0, out: 10, usd: 0.1, last: 300 }),
    sub('c2', 'b2', { task: 'other job here' }),
    sub('c3', 'a1', { task: 'and tax', continue: 'a1' }, { prompt: 500, cached: 0, out: 30, usd: 0.2, last: 500 }),
    { id: 'c4', name: 'sub_agent_close', args: JSON.stringify({ ids: ['b2'] }), status: 'done' } as ToolCall,
  ];
  const hs = groupHelpers(calls);
  assert.deepEqual(hs.map((h) => [h.key, h.id, h.turns.length, h.closed]), [['a1', 'c3', 2, false], ['b2', 'c2', 1, true]]);
  assert.equal(helperName(hs[0]), 'Price finder'); // the first job's role
  const u = helperUsage(hs[0])!;
  assert.deepEqual([u.prompt, u.out, u.usd.toFixed(2), u.fill], [800, 40, '0.30', 0.5]);
});
