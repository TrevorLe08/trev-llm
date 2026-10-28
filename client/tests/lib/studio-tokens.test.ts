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
