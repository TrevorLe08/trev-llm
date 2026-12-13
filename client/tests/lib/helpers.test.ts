import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolCall } from '../../src/types.ts';

const { groupHelpers, helperUsage, helperName, usageText } = await import('../../src/lib/helpers.ts');

const sub = (
  id: string,
  subId: string,
  args: object,
  usage?: { prompt: number; cached: number; out: number; usd: number; savedUsd?: number; last?: number },
  extra?: { providerKind?: 'openai' | 'anthropic' | 'gemini' | 'llamacpp'; cacheAt?: number; cacheDropped?: boolean },
): ToolCall =>
  ({ id, name: 'sub_agent', args: JSON.stringify(args), status: 'done', sub: { id: subId, model: 'm', ...extra, steps: [], usage, window: 1000 } }) as ToolCall;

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

  const busyCall = { id: 'c5', name: 'sub_agent', args: JSON.stringify({ task: 'still running' }), status: 'running', sub: { id: 'r1', model: 'm', steps: [] } } as ToolCall;
  const visible = groupHelpers([...calls, busyCall], ['a1', 'r1']);
  assert.deepEqual(visible.map((h) => h.key), ['b2', 'r1']);
});

test('helperUsage and usageText aggregate subagent cache metrics and format drops cleanly', () => {
  const turns: ToolCall[] = [
    sub('t1', 'h1', { role: 'Scout', task: 'read' }, { prompt: 10_000, cached: 8_000, out: 500, usd: 0.02, savedUsd: 0.015, last: 10_000 }, { providerKind: 'anthropic', cacheAt: 1000 }),
    sub('t2', 'h1', { task: 'more', continue: 'h1' }, { prompt: 20_000, cached: 12_000, out: 1_000, usd: 0.04, savedUsd: 0.025, last: 20_000 }, { providerKind: 'anthropic', cacheAt: 2000, cacheDropped: true }),
  ];
  const [h] = groupHelpers(turns);
  const u = helperUsage(h)!;
  assert.equal(u.prompt, 30_000);
  assert.equal(u.cached, 20_000);
  assert.equal(u.savedUsd.toFixed(3), '0.040');
  assert.equal(u.at, 2000);
  assert.equal(u.dropped, true);
  assert.equal(u.providerKind, 'anthropic');

  const text = usageText(u);
  assert.match(text, /30K in · 2K out/);
  assert.match(text, /67% cached \(dropped\)/);
  assert.match(text, /saved \$0\.040/);

  const uncached = usageText({ prompt: 1000, cached: 0, out: 50, usd: 0.01 });
  assert.equal(uncached.includes('cached'), false);
});
