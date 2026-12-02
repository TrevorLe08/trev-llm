import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../browser-globals.ts';
import { sse } from '@/api/client.ts';

// A response whose body arrives in exactly these pieces; `cancelled` says whether the reader let the connection go.
function serve(pieces: string[]) {
  const state = { cancelled: false };
  const enc = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < pieces.length) c.enqueue(enc.encode(pieces[i++]));
      else c.close();
    },
    cancel() {
      state.cancelled = true;
    },
  });
  globalThis.fetch = async () => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
  return state;
}

const read = async (pieces: string[]) => {
  serve(pieces);
  const got: [string, unknown, number][] = [];
  await sse('/x', null, new AbortController().signal, (e, d, at) => void got.push([e, d, at]));
  return got;
};

test('M5.2: CRLF line ends, also split across pieces, end events like LF ones', async () => {
  const got = await read(['event: delta\r\ndata: {"content":"a"}\r', '\n\r\nevent: done\r\nid: 7\r\ndata: null\r\n\r\n']);
  assert.deepEqual(got.map(([e, d]) => [e, d]), [['delta', { content: 'a' }], ['done', null]]);
  assert.equal(got[1][2], 7);
});

test('M5.2: the last event counts without its blank line at the end of the stream', async () => {
  const got = await read(['event: delta\ndata: {"content":"a"}\n\nevent: done\ndata: {"ok":true}']);
  assert.deepEqual(got.map(([e, d]) => [e, d]), [['delta', { content: 'a' }], ['done', { ok: true }]]);
});

test('M5.2: data lines are joined, the space after the colon is optional, comments are skipped', async () => {
  const got = await read([': keep-alive\n\nevent:delta\ndata:{"content":\ndata: "two lines"}\n\n']);
  assert.deepEqual(got.map(([e, d]) => [e, d]), [['delta', { content: 'two lines' }]]);
});

test('M5.2: a broken event is dropped and the ones after it still arrive', async () => {
  const got = await read(['event: delta\ndata: {broken\n\nevent: done\ndata: {"ok":true}\n\n']);
  assert.deepEqual(got.map(([e, d]) => [e, d]), [['done', { ok: true }]]);
});

test('M5.2: a handler that throws lets the connection go', async () => {
  const state = serve(['event: delta\ndata: {}\n\n', 'event: delta\ndata: {}\n\n']);
  await assert.rejects(
    sse('/x', null, new AbortController().signal, () => {
      throw new Error('boom');
    }),
    /boom/,
  );
  await new Promise((r) => setTimeout(r, 0)); // the cancel reaches the body through the decoder's pipe
  assert.equal(state.cancelled, true);
});
