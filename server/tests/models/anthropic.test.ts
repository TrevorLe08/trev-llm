import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../../src/core/db.ts';

// Isolated data dir (a round is logged for the Usage page); must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get } = await import('../../src/core/db.ts');
const { finishOf, toClaude } = await import('../../src/models/anthropic.ts');
const { streamRound } = await import('../../src/chat/stream.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const req = (o: Partial<ChatCompletionCreateParamsStreaming>) => ({ model: 'claude-opus-5-5', stream: true, messages: [], ...o }) as ChatCompletionCreateParamsStreaming;

test('an OpenAI-style request becomes a cached Claude request: system, tools, tool results in one message', () => {
  const c = toClaude(
    req({
      messages: [
        { role: 'system', content: 'Be brief.' },
        { role: 'system', content: 'Notebook passages…' },
        { role: 'user', content: [{ type: 'text', text: 'What is this?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
        { role: 'assistant', content: 'Looking.', tool_calls: [{ id: 't1', type: 'function', function: { name: 'source_search', arguments: '{"query":"x"}' } }, { id: 't2', type: 'function', function: { name: 'source_read', arguments: '{bad' } }] },
        { role: 'tool', tool_call_id: 't1', content: 'found' },
        { role: 'tool', tool_call_id: 't2', content: '' },
        { role: 'user', content: 'Tool call limit reached.' },
      ],
      tools: [{ type: 'function', function: { name: 'source_search', description: 'Search', parameters: { type: 'object', properties: { query: { type: 'string' } } } } }],
      tool_choice: 'none',
      max_tokens: 500,
    }),
  );
  assert.deepEqual(c.cache_control, { type: 'ephemeral' }); // the cache: tools, system and history up to the last block
  assert.equal(c.system, 'Be brief.\n\nNotebook passages…');
  assert.equal(c.max_tokens, 500);
  assert.deepEqual(c.tools, [{ name: 'source_search', description: 'Search', input_schema: { type: 'object', properties: { query: { type: 'string' } } } }]);
  assert.deepEqual(c.tool_choice, { type: 'none' });
  assert.deepEqual(c.messages, [
    { role: 'user', content: [{ type: 'text', text: 'What is this?' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Looking.' },
        { type: 'tool_use', id: 't1', name: 'source_search', input: { query: 'x' } },
        { type: 'tool_use', id: 't2', name: 'source_read', input: {} }, // a cut-off call
      ],
    },
    {
      role: 'user', // both results of the round in one message, then the note after them
      content: [
        { type: 'tool_result', tool_use_id: 't1', content: 'found' },
        { type: 'tool_result', tool_use_id: 't2', content: '(empty)' },
        { type: 'text', text: 'Tool call limit reached.' },
      ],
    },
  ]);
});

test("a turn Claude wrote goes back as its own blocks, thinking and its signature included", () => {
  const own = [
    { type: 'thinking' as const, thinking: 'Need the source.', signature: 'sig' },
    { type: 'tool_use' as const, id: 't1', name: 'source_search', input: { query: 'x' } },
  ];
  const c = toClaude(
    req({
      messages: [
        { role: 'user', content: 'Q' },
        { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'source_search', arguments: '{"query":"x"}' }, extra_content: { anthropic: own } } as never] },
        { role: 'tool', tool_call_id: 't1', content: 'r' },
      ],
    }),
  );
  assert.deepEqual(c.messages[1], { role: 'assistant', content: own });
  assert.equal(c.max_tokens, 32_000);
});

test('thinking and effort: adaptive and shown on current models, the chosen effort; old models keep their defaults', () => {
  const c = toClaude(req({ model: 'claude-opus-4-6', reasoning_effort: 'none' } as never));
  assert.deepEqual([c.thinking, c.output_config], [{ type: 'adaptive', display: 'summarized' }, { effort: 'low' }]); // thinking cannot be off: least effort
  assert.equal(toClaude(req({ reasoning_effort: 'high' } as never)).output_config?.effort, 'high');
  assert.equal(toClaude(req({})).output_config, undefined); // no choice: the model's default
  for (const old of ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1', 'claude-sonnet-4-20250514', 'claude-3-5-haiku-latest', 'claude-sonnet-4-5-latest', 'claude-sonnet-4-5@20250929', 'anthropic.claude-sonnet-4-5-20250929-v1:0'])
    assert.equal(toClaude(req({ model: old, reasoning_effort: 'high' } as never)).thinking, undefined, old);
  for (const now of ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-sonnet-5-5', 'claude-haiku-5-5']) assert.ok(toClaude(req({ model: now })).thinking, now);
  assert.deepEqual([finishOf('end_turn'), finishOf('tool_use'), finishOf('max_tokens'), finishOf('refusal'), finishOf(null)], ['stop', 'tool_calls', 'length', 'content_filter', null]);
});

// A reply that called a tool (thinking, then the call), as the history keeps it.
const called = (id: string, thought: string) => ({
  role: 'assistant' as const,
  content: null,
  tool_calls: [{ id, type: 'function', function: { name: 'ws_read', arguments: '{}' }, extra_content: { anthropic: [{ type: 'thinking', thinking: thought, signature: `sig-${id}` }, { type: 'tool_use', id, name: 'ws_read', input: {} }] } } as never],
});
const thoughts = (c: ReturnType<typeof toClaude>) => c.messages.flatMap((m) => (m.content as { type: string; thinking?: string }[]).flatMap((b) => (b.type === 'thinking' ? [b.thinking] : [])));

test('thinking goes back only for the reply being written; models that bind it ask for a mismatch to be dropped', () => {
  const messages = [
    { role: 'user' as const, content: 'First question' },
    called('a', 'old reply'),
    { role: 'tool' as const, tool_call_id: 'a', content: 'cut short later' },
    { role: 'assistant' as const, content: 'Old answer.' },
    { role: 'user' as const, content: 'Next question' },
    called('b', 'this reply, round 1'),
    { role: 'tool' as const, tool_call_id: 'b', content: 'r' },
    called('c', 'this reply, round 2'),
    { role: 'tool' as const, tool_call_id: 'c', content: 'r' },
  ];
  const c = toClaude(req({ model: 'claude-fable-5-2', messages }));
  assert.deepEqual(thoughts(c), ['this reply, round 1', 'this reply, round 2']); // the earlier reply's are dropped from the front
  assert.deepEqual(c.messages[1].content, [{ type: 'tool_use', id: 'a', name: 'ws_read', input: {} }]); // its call stays
  assert.deepEqual(c.thinking, { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
  const safe = toClaude(req({ model: 'claude-fable-5-2', messages }), true);
  assert.deepEqual([thoughts(safe), safe.thinking], [[], { type: 'adaptive', display: 'summarized' }]); // the retry: none, no beta field
  assert.deepEqual((messages[1] as ReturnType<typeof called>).tool_calls[0], called('a', 'old reply').tool_calls[0]); // the history itself is untouched
  for (const m of ['claude-fable-5-1', 'claude-mythos-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-6'])
    assert.ok((toClaude(req({ model: m })).thinking as { block_binding?: unknown }).block_binding, m);
  for (const m of ['claude-fable-5', 'claude-opus-5', 'claude-sonnet-5', 'claude-opus-4-8', 'claude-sonnet-4-6'])
    assert.equal((toClaude(req({ model: m })).thinking as { block_binding?: unknown }).block_binding, undefined, m);
});

// Claude's stream for one turn: thinking, a sentence, a tool call, as the Messages API sends it.
const sse = (events: Record<string, unknown>[]) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const TURN = sse([
  { type: 'message_start', message: { id: 'm1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 40, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Search first.' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig-1' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Let me look.' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'source_search', input: {} } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"query":' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"vòng lặp"}' } },
  { type: 'content_block_stop', index: 2 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 25 } },
  { type: 'message_stop' },
]);

test('streamRound reads Claude through its own API: text, thinking, tool calls kept with their blocks, cache use in usage', async () => {
  const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return new Response(TURN, { headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  try {
    const provider = { id: 'c', name: 'Claude', kind: 'openai', base_url: 'https://api.anthropic.com/v1', api_key: 'sk-test' } as ProviderRow;
    const text: string[] = [];
    const thought: string[] = [];
    let chunks = 0;
    const r = await streamRound(provider, req({ messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'Q' }], max_tokens: 100 }), new AbortController().signal, () => chunks++, (c, t) => (c && text.push(c), t && thought.push(t)), { kind: 'chat', conversationId: 'conv' });
    assert.equal(sent[0].url, 'https://api.anthropic.com/v1/messages'); // not the OpenAI-compatible /chat/completions
    assert.equal(sent[0].headers.get('authorization'), 'Bearer sk-test'); // how SDK 1.x sends an API key
    assert.deepEqual(sent[0].body.cache_control, { type: 'ephemeral' });
    assert.equal(text.join(''), 'Let me look.');
    assert.equal(thought.join(''), 'Search first.');
    assert.ok(chunks >= 10);
    assert.equal(r.finish, 'tool_calls');
    assert.deepEqual(r.usage, { prompt_tokens: 9340, completion_tokens: 25, cached: 9000 });
    assert.deepEqual({ ...get<object>('SELECT provider_id, model, kind, input, cached, output, conversation_id FROM usage_log') }, { provider_id: 'c', model: 'claude-opus-5-5', kind: 'chat', input: 9340, cached: 9000, output: 25, conversation_id: 'conv' }); // for the Usage page
    assert.equal(r.calls.length, 1);
    assert.deepEqual([r.calls[0].id, r.calls[0].name, JSON.parse(r.calls[0].args)], ['toolu_1', 'source_search', { query: 'vòng lặp' }]);
    assert.deepEqual(r.calls[0].extra, {
      anthropic: [
        { type: 'thinking', thinking: 'Search first.', signature: 'sig-1' },
        { type: 'text', text: 'Let me look.' },
        { type: 'tool_use', id: 'toolu_1', name: 'source_search', input: { query: 'vòng lặp' } },
      ],
    });
    assert.equal(sent[0].headers.get('anthropic-beta'), 'thinking-binding-controls-2026-08-01'); // Opus 5.5 binds its thinking
  } finally {
    globalThis.fetch = real;
  }
});

test('streamRound: refused over its thinking blocks before a word, Claude is asked once more without them or the beta', async () => {
  const sent: { headers: Headers; body: Record<string, unknown> }[] = [];
  const real = globalThis.fetch;
  const refusal = { type: 'error', error: { type: 'invalid_request_error', message: 'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.' } };
  globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
    sent.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return sent.length === 1 ? new Response(JSON.stringify(refusal), { status: 400, headers: { 'content-type': 'application/json' } }) : new Response(TURN, { headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  try {
    const provider = { id: 'c', name: 'Claude', kind: 'anthropic', base_url: 'https://api.anthropic.com/v1', api_key: 'sk-test' } as ProviderRow;
    const messages = [{ role: 'user' as const, content: 'Q' }, called('a', 'round 1'), { role: 'tool' as const, tool_call_id: 'a', content: 'r' }];
    const r = await streamRound(provider, req({ model: 'claude-fable-5-2', messages }), new AbortController().signal, () => {}, () => {}, { kind: 'chat' });
    assert.equal(sent.length, 2);
    assert.equal(sent[0].headers.get('anthropic-beta'), 'thinking-binding-controls-2026-08-01');
    assert.equal(sent[1].headers.get('anthropic-beta'), null);
    assert.equal(JSON.stringify(sent[1].body).includes('"type":"thinking"'), false); // the retry carries none
    assert.equal(r.finish, 'tool_calls'); // and the reply goes on
  } finally {
    globalThis.fetch = real;
  }
});
