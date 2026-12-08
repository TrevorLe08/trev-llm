import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../../src/core/db.ts';

// Its own file: the limit is read when stream.ts loads.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.STREAM_FIRST_MS = '300';
const { db } = await import('../../src/core/db.ts');
const { streamRound } = await import('../../src/chat/stream.ts');

// A gateway that takes the request, sends an empty first chunk, then (after `answerAfter` ms, or never) the answer.
let answerAfter = Infinity;
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write('data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n');
  if (answerAfter === Infinity) return;
  setTimeout(() => res.end('data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'), answerAfter);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
after(() => {
  server.closeAllConnections();
  server.close();
  db.close();
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

const provider = (location: 'local' | 'cloud') =>
  ({ id: 'g', name: 'Gateway', kind: 'openai', base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, api_key: 'k', location, icon: '' }) as ProviderRow;
const ask = (location: 'local' | 'cloud') => {
  let text = '';
  return streamRound(
    provider(location),
    { model: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true } as ChatCompletionCreateParamsStreaming,
    new AbortController().signal,
    () => {},
    (c) => (text += c),
    { kind: 'chat' },
  ).then(() => text);
};

test('a cloud model that sends nothing after the request is cut with an error, not waited on forever', async () => {
  answerAfter = Infinity;
  const t0 = Date.now();
  await assert.rejects(ask('cloud'), /Gateway sent nothing for \d+ minutes after the request/);
  assert.ok(Date.now() - t0 < 5000);
});

test('the limit is only for the first words: a model on this computer, or one that answers in time, is not cut', async () => {
  answerAfter = 600; // past the limit
  assert.equal(await ask('local'), 'hi');
  answerAfter = 50;
  assert.equal(await ask('cloud'), 'hi');
});
