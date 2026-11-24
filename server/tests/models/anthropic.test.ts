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
  const c = toClaude(req({ reasoning_effort: 'none' } as never));
  assert.deepEqual([c.thinking, c.output_config], [{ type: 'adaptive', display: 'summarized' }, { effort: 'low' }]); // thinking cannot be off: least effort
  assert.equal(toClaude(req({ reasoning_effort: 'high' } as never)).output_config?.effort, 'high');
  assert.equal(toClaude(req({})).output_config, undefined); // no choice: the model's default
  for (const old of ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1', 'claude-sonnet-4-20250514', 'claude-3-5-haiku-latest', 'claude-sonnet-4-5-latest', 'claude-sonnet-4-5@20250929', 'anthropic.claude-sonnet-4-5-20250929-v1:0'])
    assert.equal(toClaude(req({ model: old, reasoning_effort: 'high' } as never)).thinking, undefined, old);
  for (const now of ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-sonnet-5-5', 'claude-haiku-5-5']) assert.ok(toClaude(req({ model: now })).thinking, now);
  assert.deepEqual([finishOf('end_turn'), finishOf('tool_use'), finishOf('max_tokens'), finishOf('refusal'), finishOf(null)], ['stop', 'tool_calls', 'length', 'content_filter', null]);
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
  } finally {
    globalThis.fetch = real;
  }
});
