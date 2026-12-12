import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../browser-globals.ts';

import type { Streaming } from '@/state/store.ts';

const { derivePetState, MASCOT_SPRITES } = await import('@/components/mascot/Mascot.tsx');
const { get, setShowPet, toggleShowPet } = await import('@/state/store.ts');

test('MASCOT_SPRITES defines all 6 sprite sheets with expected frame counts', () => {
  assert.deepEqual(Object.keys(MASCOT_SPRITES).sort(), ['blink', 'happy', 'idle', 'sleepy', 'thinking', 'typing']);
  assert.equal(MASCOT_SPRITES.idle.frames, 8);
  assert.equal(MASCOT_SPRITES.blink.frames, 8);
  assert.equal(MASCOT_SPRITES.thinking.frames, 8);
  assert.equal(MASCOT_SPRITES.typing.frames, 8);
  assert.equal(MASCOT_SPRITES.happy.frames, 8);
  assert.equal(MASCOT_SPRITES.sleepy.frames, 16);
  for (const [k, v] of Object.entries(MASCOT_SPRITES)) {
    assert.equal(v.src, `/mascot/${k}.png`);
  }
});

test('derivePetState maps stream, typing, celebrating, sleepy, and blink cleanly', () => {
  const base = { streaming: null, conversationId: 'c1', celebrating: false, blinking: false, sleepy: false, userTyping: false };
  assert.equal(derivePetState(base), 'idle');
  assert.equal(derivePetState({ ...base, blinking: true }), 'blink');
  assert.equal(derivePetState({ ...base, sleepy: true, blinking: true }), 'sleepy');
  assert.equal(derivePetState({ ...base, userTyping: true, sleepy: true }), 'typing');
  assert.equal(derivePetState({ ...base, celebrating: true, userTyping: true }), 'happy');

  const mkStream = (override: Partial<Streaming> = {}): Streaming => ({
    conversationId: 'c1',
    id: 'm1',
    reasoning: '',
    rounds: [{ content: '', calls: [] }],
    startedAt: 1,
    live: 0,
    ...override,
  });

  // Streaming in another conversation is ignored
  assert.equal(derivePetState({ ...base, streaming: mkStream({ conversationId: 'other' }) }), 'idle');

  // Streaming waiting on phase or empty round -> thinking
  assert.equal(derivePetState({ ...base, streaming: mkStream({ phase: { label: 'Thinking…', at: 1 } }) }), 'thinking');
  assert.equal(derivePetState({ ...base, streaming: mkStream() }), 'thinking');

  // Streaming with round content or running tool call without phase -> typing
  assert.equal(derivePetState({ ...base, streaming: mkStream({ rounds: [{ content: 'hi', calls: [] }] }) }), 'typing');
  assert.equal(
    derivePetState({
      ...base,
      streaming: mkStream({ rounds: [{ content: '', calls: [{ id: 't1', name: 'ws_read', args: '{}', status: 'running' }] }] }),
    }),
    'typing',
  );
  // Active phase overrides round content -> thinking
  assert.equal(
    derivePetState({
      ...base,
      streaming: mkStream({ phase: { label: 'Waiting…', at: 1 }, rounds: [{ content: 'hi', calls: [] }] }),
    }),
    'thinking',
  );
});

test('showPet store preference defaults to true and toggles cleanly', () => {
  assert.equal(get().showPet, true);
  toggleShowPet();
  assert.equal(get().showPet, false);
  toggleShowPet();
  assert.equal(get().showPet, true);
  setShowPet(false);
  assert.equal(get().showPet, false);
  setShowPet(true);
  assert.equal(get().showPet, true);
});
