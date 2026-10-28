import assert from 'node:assert/strict';
import { test } from 'node:test';

test('internetUp: true if any probe connects, false when none do', async () => {
  const { createServer } = await import('node:net');
  const { internetUp } = await import('../../src/core/network.ts');
  const server = createServer((s) => s.end()).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const open = (server.address() as { port: number }).port;
  const closed = { host: '127.0.0.1', port: 1 };
  assert.equal(await internetUp([closed, { host: '127.0.0.1', port: open }], 1000), true);
  assert.equal(await internetUp([closed], 1000), false);
  server.close();
});
