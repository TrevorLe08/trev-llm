import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import '../browser-globals.ts';

const { queryClient, providersQuery } = await import('@/api/queries.ts');
const { get, set } = await import('@/state/store.ts');
const { send, stop } = await import('@/state/chat.ts');
const { answerAsk, askShowing } = await import('@/components/layout/AskDialog.tsx');

queryClient.setQueryData(providersQuery.queryKey, [{ id: 'p', name: 'Local', location: 'local', category: 'free' }] as never);
set({ providerId: 'p', model: 'm' });
after(() => queryClient.clear()); // its cache timers would keep the test process alive for minutes

const view = (id: string) => ({ conversation: { id, project_id: null, agent_dir: null }, messages: [{ id: `${id}-reply`, role: 'assistant', content: '' }] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => unknown, what: string) {
  for (let i = 0; i < 200; i++, await sleep(5)) if (ok()) return;
  assert.fail(`timed out waiting for ${what}`);
}

// An event stream the test writes to; aborting the request errors it, as fetch does.
function eventStream(signal?: AbortSignal | null) {
  let c!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) });
  signal?.addEventListener('abort', () => c.error(new DOMException('The operation was aborted.', 'AbortError')));
  const enc = new TextEncoder();
  return {
    res: new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    send: (event: string, data: unknown) => c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
    end: () => c.close(),
  };
}

type Route = (url: string, init: RequestInit | undefined) => Response | Promise<Response> | undefined;
const calls: string[] = [];
function routes(r: Route) {
  calls.length = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    return (await r(url, init)) ?? Response.json({});
  };
}
// A reply that starts and ends at once.
const quickReply = (id: string, init: RequestInit | undefined) => {
  const s = eventStream(init?.signal);
  queueMicrotask(() => {
    s.send('start', view(id));
    s.send('done', view(id));
    s.end();
  });
  return s.res;
};

test('M5.1: a double Enter on a new chat makes one conversation, not two', async () => {
  routes((url, init) => {
    if (url === '/api/conversations' && init?.method === 'POST') return Response.json(view('c1'));
    if (url === '/api/conversations/c1/messages') return quickReply('c1', init);
  });
  await Promise.all([send(undefined, 'hi', []), send(undefined, 'hi', [])]);
  assert.equal(calls.filter((c) => c === 'POST /api/conversations').length, 1);
  assert.equal(calls.filter((c) => c === 'POST /api/conversations/c1/messages').length, 1);
  assert.equal(get().streaming, null);
});

test('M5.1: Stop before the reply\'s first event ends the stream instead of doing nothing', async () => {
  routes((url, init) => (url === '/api/conversations/c2/messages' ? eventStream(init?.signal).res : undefined)); // never says anything
  const sending = send('c2', 'hi', []);
  await until(() => calls.includes('POST /api/conversations/c2/messages'), 'the request');
  await stop();
  await Promise.race([sending, sleep(2000).then(() => assert.fail('the stream kept waiting after Stop'))]);
  // free again: the next message goes out
  routes((url, init) => (url === '/api/conversations/c2/messages' ? quickReply('c2', init) : undefined));
  await send('c2', 'again', []);
  assert.ok(calls.includes('POST /api/conversations/c2/messages'));
});

test('M5.1: the daily-limit prompt: a failing "allow once" is reported, not thrown, and frees the chat', async () => {
  routes((url) => {
    if (url === '/api/conversations/c3/messages') return Response.json({ error: 'limit', code: 'PAID_DAILY_QUOTA', providerId: 'p', providerName: 'Paid' }, { status: 429 });
    if (url === '/api/providers/p/allow-once') return Response.json({ error: 'server down' }, { status: 500 });
  });
  const sending = send('c3', 'hi', []);
  await until(() => askShowing(), 'the limit question');
  answerAsk(askShowing(), '');
  await sending; // rejected before the fix: an unhandled rejection from `void send(...)`
  assert.ok(calls.includes('POST /api/providers/p/allow-once'));
  assert.equal(calls.filter((c) => c === 'POST /api/conversations/c3/messages').length, 1); // no retry after the failure
  assert.equal(get().streaming, null);
});

test('M5.1: the daily-limit prompt: "allow once" sends the message again and the reply streams', async () => {
  let tries = 0;
  routes((url, init) => {
    if (url === '/api/conversations/c4/messages')
      return ++tries === 1 ? Response.json({ error: 'limit', code: 'PAID_DAILY_QUOTA', providerId: 'p' }, { status: 429 }) : quickReply('c4', init);
    if (url === '/api/providers/p/allow-once') return Response.json({ ok: true });
  });
  const sending = send('c4', 'hi', []);
  await until(() => askShowing(), 'the limit question');
  answerAsk(askShowing(), '');
  await sending;
  assert.equal(tries, 2);
  assert.equal(get().streaming, null);
  assert.equal(queryClient.getQueryData<{ conversation: { id: string } }>(['conversation', 'c4'])?.conversation.id, 'c4');
});
