import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { after, test } from 'node:test';
import {
  closeAllTerminals,
  closeTerminal,
  getTerminal,
  listTerminals,
  MAX_TERMS,
  openTerminal,
  resizeTerminal,
  subscribe,
  writeTerminal,
} from '../../src/agent/terminal.ts';

after(() => {
  closeAllTerminals();
});

test('interactive PTY opens, echoes output, resizes, closes, and enforces limit', async () => {
  const convId = 'conv-term-test';
  const dir = tmpdir();
  const term = openTerminal(convId, dir, 80, 24);
  assert.equal(listTerminals(convId).length, 1);

  const raw = getTerminal(convId, term.id);
  const seen: string[] = [];
  const unsub = subscribe(raw, (ev) => {
    if (ev.type === 'data') seen.push(ev.d);
  });

  try {
    writeTerminal(convId, term.id, 'echo hello-pty\r');
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline && !raw.buf.includes('hello-pty')) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(raw.buf.includes('hello-pty'), `Expected terminal buffer to include hello-pty, got: ${raw.buf}`);
    assert.ok(seen.join('').includes('hello-pty') || raw.buf.includes('hello-pty'));

    assert.doesNotThrow(() => resizeTerminal(convId, term.id, 100, 32));
  } finally {
    unsub();
  }

  closeTerminal(convId, term.id);
  assert.equal(listTerminals(convId).length, 0);

  for (let i = 0; i < MAX_TERMS; i++) {
    openTerminal(convId, dir, 80, 24);
  }
  assert.equal(listTerminals(convId).length, MAX_TERMS);
  assert.throws(() => openTerminal(convId, dir, 80, 24), /At most/);
});
