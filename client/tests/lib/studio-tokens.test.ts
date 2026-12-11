import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studioByChat, studioSpend } from '../../src/lib/studio-tokens.ts';

const out = (conversation_id: string | null, tokens: number | null) => ({ conversation_id, tokens });

test('studioSpend: only the outputs made in that chat; one with no tokens is not an item', () => {
  const list = [out('a', 1000), out('a', 500), out('b', 300), out(null, 200), out('a', null)];
  assert.deepEqual(studioSpend(list, 'a'), { tokens: 1500, items: 2 });
  assert.deepEqual(studioSpend(list, 'b'), { tokens: 300, items: 1 });
  assert.deepEqual(studioSpend(list, null), { tokens: 200, items: 1 });
  assert.deepEqual(studioSpend(list, 'new chat'), { tokens: 0, items: 0 }); // a chat that made none: clearly zero
});

test('studioByChat: each chat that spent something, and the total of all', () => {
  const r = studioByChat([out('a', 1000), out(null, 200), out('b', 300), out('a', 500)]);
  assert.deepEqual(r.chats, [{ id: 'a', tokens: 1500, items: 2 }, { id: null, tokens: 200, items: 1 }, { id: 'b', tokens: 300, items: 1 }]);
  assert.deepEqual(r.total, { tokens: 2000, items: 4 });
  assert.deepEqual(studioByChat([]), { chats: [], total: { tokens: 0, items: 0 } });
});

test('studioSpend and studioByChat sum USD costs when prices are supplied', () => {
  const prices = [{ providerId: 'p1', model: 'm1', input: 1, cached: 0.1, output: 4 }];
  const list = [
    { conversation_id: 'a', provider_id: 'p1', model: 'm1', tokens: 1500, input_tokens: 1000, cached_tokens: 0, output_tokens: 500 },
    { conversation_id: 'b', provider_id: 'p1', model: 'm1', tokens: 2000 }, // legacy estimated
  ];
  const spendA = studioSpend(list, 'a', prices);
  assert.equal(spendA.tokens, 1500);
  assert.equal(spendA.items, 1);
  assert.equal(spendA.estimated, undefined);
  assert.equal(spendA.cost?.toFixed(6), '0.003000');

  const summary = studioByChat(list, prices);
  assert.equal(summary.total.tokens, 3500);
  assert.equal(summary.total.items, 2);
  assert.equal(summary.total.estimated, true);
  // a: 0.003 + b (1500*1 + 500*4)/1e6 = 0.0035 -> total 0.0065
  assert.equal(summary.total.cost?.toFixed(6), '0.006500');
});

test('an item\'s pictures and voices are priced into its cost, a picture\'s own tokens at their price', () => {
  const prices = [
    { providerId: 'p1', model: 'm1', input: 1, cached: 0.1, output: 4 },
    { providerId: 'g', model: 'banana', input: 0.5, cached: null, output: 3, picture: 30 },
    { providerId: 'g', model: 'tts', input: 0.5, cached: null, output: 10 },
  ];
  const media = [
    { provider_id: 'g', model: 'banana', requests: 2, input: 40, cached: 0, output: 0, picture: 2580, usd: null },
    { provider_id: 'g', model: 'tts', requests: 1, input: 50, cached: 0, output: 400, usd: null, picture: 0 },
    { provider_id: 'x', model: 'unpriced', requests: 1, input: 9, cached: 0, output: 9, usd: null, picture: 0 }, // no price: left out
  ];
  const s = studioSpend([{ conversation_id: 'a', provider_id: 'p1', model: 'm1', tokens: 1500, input_tokens: 1000, cached_tokens: 0, output_tokens: 500, media }], 'a', prices);
  // words 0.003; pictures 40*0.5/1e6 + 2580*30/1e6 = 0.07742; voice 50*0.5/1e6 + 400*10/1e6 = 0.004025
  assert.equal(s.cost?.toFixed(6), '0.084445');
  assert.equal(s.tokens, 1500); // the tokens shown stay the words'
});
