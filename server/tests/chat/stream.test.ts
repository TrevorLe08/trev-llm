import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../../src/core/db.ts';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { all, db, run } = await import('../../src/core/db.ts');
const { clearToolChoiceCache, cutOff, extractDeltaParts, mergeOpenAiUsage, streamRound, toolChoiceRefused } = await import('../../src/chat/stream.ts');
const { GeminiTurn } = await import('../../src/models/gemini.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const usage = { prompt_tokens: 10, completion_tokens: 5 };

test('a round that did not stop normally is reported, a normal one is not', () => {
  assert.equal(cutOff({ calls: [], finish: 'length', usage }), 'length'); // output limit or full context
  assert.equal(cutOff({ calls: [], finish: 'content_filter' }), 'content_filter');
  assert.equal(cutOff({ calls: [], finish: null }), 'dropped'); // closed with no finish reason and no usage
  assert.equal(cutOff({ calls: [], finish: 'stop', usage }), undefined);
  assert.equal(cutOff({ calls: [], finish: null, usage }), undefined); // usage came, so the stream completed
  assert.equal(cutOff({ calls: [{ id: 'c', name: 'delegate', args: '{}' }], finish: null }), undefined); // a tool round
});

test('extractDeltaParts handles plain strings and Mistral Magistral structured thinking arrays', () => {
  assert.deepEqual(extractDeltaParts('hello'), { text: 'hello', reasoning: '' });
  assert.deepEqual(extractDeltaParts(null), { text: '', reasoning: '' });
  assert.deepEqual(
    extractDeltaParts([
      { type: 'thinking', thinking: [{ type: 'text', text: 'step 1 ' }, { type: 'text', text: 'step 2' }] },
      { type: 'text', text: 'final answer' },
    ]),
    { text: 'final answer', reasoning: 'step 1 step 2' },
  );
});

test('streamRound strips stream_options for Mistral and retries once without stream_options when strict OpenAI-compatible servers return 422', async () => {
  const sent: Record<string, unknown>[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      sent.push(body);
      if ('stream_options' in body) {
        res.writeHead(422, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'Extra inputs are not permitted: stream_options' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const reqBody = {
    model: 'test-model',
    messages: [{ role: 'user', content: 'hi' }],
    stream: true,
    stream_options: { include_usage: true },
  } as ChatCompletionCreateParamsStreaming;

  try {
    // Generic host: first tries with stream_options, gets 422, retries once without stream_options and succeeds
    const got: string[] = [];
    const r = await streamRound(
      { id: 'strict', name: 'Strict', kind: 'openai', base_url: baseUrl, api_key: 'k', location: 'cloud', icon: '' } as ProviderRow,
      reqBody,
      new AbortController().signal,
      () => {},
      (c) => c && got.push(c),
      { kind: 'chat' },
    );
    assert.equal(got.join(''), 'OK');
    assert.equal(r.finish, 'stop');
    assert.equal(sent.length, 2);
    assert.equal('stream_options' in sent[0], true);
    assert.equal('stream_options' in sent[1], false);

    // Mistral host: omits stream_options proactively before calling fetch
    const realFetch = globalThis.fetch;
    const mistralBodies: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      mistralBodies.push(JSON.parse(String(init?.body)));
      return new Response('data: {"choices":[{"delta":{"content":"Bonjour"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    }) as typeof fetch;
    try {
      const mistralGot: string[] = [];
      await streamRound(
        { id: 'm', name: 'Mistral', kind: 'openai', base_url: 'https://api.mistral.ai/v1', api_key: 'k', location: 'cloud', icon: '' } as ProviderRow,
        reqBody,
        new AbortController().signal,
        () => {},
        (c) => c && mistralGot.push(c),
        { kind: 'chat' },
      );
      assert.equal(mistralGot.join(''), 'Bonjour');
      assert.equal(mistralBodies.length, 1);
      assert.equal('stream_options' in mistralBodies[0], false);
    } finally {
      globalThis.fetch = realFetch;
    }
  } finally {
    server.close();
  }
});

test('streamRound routes phase: "commentary" and delta.commentary chunks to content rather than reasoning', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      [
        'data: {"choices":[{"delta":{"phase":"commentary","reasoning_content":"Checking index.html first. "}}]}',
        'data: {"choices":[{"delta":{"commentary":"Opening the page now."},"finish_reason":"stop"}]}',
        'data: [DONE]',
      ].join('\n\n') + '\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    )) as typeof fetch;
  try {
    let content = '';
    let reasoning = '';
    await streamRound(
      { id: 'r', name: '9router', kind: 'openai', base_url: 'http://localhost:20128/v1', api_key: 'k', location: 'cloud', icon: '' } as ProviderRow,
      { model: 'gpt-6-luna', messages: [{ role: 'user', content: 'hi' }], stream: true } as ChatCompletionCreateParamsStreaming,
      new AbortController().signal,
      () => {},
      (c, r) => {
        content += c;
        reasoning += r;
      },
      { kind: 'chat' },
    );
    assert.equal(content, 'Checking index.html first. Opening the page now.');
    assert.equal(reasoning, '');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('mergeOpenAiUsage normalizes OpenAI, DeepSeek, Anthropic-compat, Responses, split chunks, and trailing zeros', () => {
  // Standard OpenAI inclusive prompt_tokens + cached
  assert.deepEqual(mergeOpenAiUsage(undefined, { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 400 } }), {
    prompt_tokens: 1000,
    completion_tokens: 50,
    cached: 400,
  });

  // DeepSeek split fields (hit + miss when prompt_tokens omitted or 0)
  assert.deepEqual(mergeOpenAiUsage(undefined, { prompt_tokens: 0, prompt_cache_hit_tokens: 600, prompt_cache_miss_tokens: 150, completion_tokens: 40 }), {
    prompt_tokens: 750,
    completion_tokens: 40,
    cached: 600,
  });

  // Anthropic-over-OpenAI: input_tokens is uncached portion, with cache_read + cache_creation
  assert.deepEqual(mergeOpenAiUsage(undefined, { input_tokens: 100, cache_read_input_tokens: 800, cache_creation_input_tokens: 200, output_tokens: 75 }), {
    prompt_tokens: 1100,
    completion_tokens: 75,
    cached: 800,
  });

  // Uncached prompt_tokens (< cached) adds cache_read + cache_creation; inclusive prompt_tokens does NOT double-count
  assert.deepEqual(mergeOpenAiUsage(undefined, { prompt_tokens: 50, cache_read_input_tokens: 500, cache_creation_input_tokens: 100, completion_tokens: 20 }), {
    prompt_tokens: 650,
    completion_tokens: 20,
    cached: 500,
  });
  assert.deepEqual(mergeOpenAiUsage(undefined, { prompt_tokens: 650, cache_read_input_tokens: 500, cache_creation_input_tokens: 100, completion_tokens: 20 }), {
    prompt_tokens: 650,
    completion_tokens: 20,
    cached: 500,
  });

  // Responses API input_tokens + split chunks + trailing zero chunk never overwrites non-zero usage
  let u = mergeOpenAiUsage(undefined, { input_tokens: 900, input_tokens_details: { cached_tokens: 300 } });
  u = mergeOpenAiUsage(u, { output_tokens: 80, completion_tokens_details: { reasoning_tokens: 90 } });
  u = mergeOpenAiUsage(u, { prompt_tokens: 0, completion_tokens: 0 });
  assert.deepEqual(u, { prompt_tokens: 900, completion_tokens: 90, cached: 300 });
});

test('GeminiTurn.add includes toolUsePromptTokenCount and merges monotonically', () => {
  const g = new GeminiTurn();
  g.add({
    candidates: [{ content: { parts: [{ text: 'Checking', thought: true }] } }],
    usageMetadata: { promptTokenCount: 500, toolUsePromptTokenCount: 250, cachedContentTokenCount: 300, thoughtsTokenCount: 40 },
  } as never);
  g.add({
    candidates: [{ content: { parts: [{ text: 'Done' }] }, finishReason: 'STOP' as never }],
    usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 15, thoughtsTokenCount: 40 },
  } as never);
  assert.deepEqual(g.usage, { prompt_tokens: 750, completion_tokens: 55, cached: 300 });
});

test('streamRound skips failed/pre-aborted attempts, logs retries once, and preserves deleted-chat usage on mid-stream abort', async () => {
  const realFetch = globalThis.fetch;
  const prov = { id: 'mock-prov', name: 'Mock Router', kind: 'openai', base_url: 'http://127.0.0.1:1/v1', api_key: 'k', location: 'cloud', icon: '' } as ProviderRow;
  const body = {
    model: 'test-model',
    messages: [{ role: 'user', content: 'Explain pointers in C++ cleanly.' }],
    stream: true,
    stream_options: { include_usage: true },
  } as ChatCompletionCreateParamsStreaming;

  try {
    // 1. HTTP 500 failure -> 0 rows logged
    run('DELETE FROM usage_log');
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'upstream error' } }), { status: 500, headers: { 'content-type': 'application/json' } })) as typeof fetch;
    await assert.rejects(() => streamRound(prov, body, new AbortController().signal, () => {}, () => {}, { kind: 'chat' }));
    assert.equal(all('SELECT * FROM usage_log').length, 0);

    // 2. Pre-aborted signal -> 0 rows logged
    run('DELETE FROM usage_log');
    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(() => streamRound(prov, body, preAborted.signal, () => {}, () => {}, { kind: 'chat' }));
    assert.equal(all('SELECT * FROM usage_log').length, 0);

    // 3. stream_options 422 retry -> 200 SSE without usage -> logs 1 row with estimated tokens
    run('DELETE FROM usage_log');
    let attempt = 0;
    globalThis.fetch = (async () => {
      attempt++;
      if (attempt === 1) {
        return new Response(JSON.stringify({ error: { message: 'Extra inputs are not permitted: stream_options' } }), {
          status: 422,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('data: {"choices":[{"delta":{"content":"Pointers hold memory addresses."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    }) as typeof fetch;
    const round3 = await streamRound(prov, body, new AbortController().signal, () => {}, () => {}, { kind: 'chat' });
    assert.equal(round3.usage, undefined); // returned usage remains provider-only
    const rows3 = all<{ input: number; output: number }>('SELECT input, output FROM usage_log');
    assert.equal(rows3.length, 1);
    assert.ok(rows3[0].input > 0 && rows3[0].output > 0);

    // 4. Mid-stream abort after conversation is deleted -> logs 1 row with estimated input + partial output and preserved agent mode
    run('DELETE FROM usage_log');
    const now = Date.now();
    run("INSERT INTO conversations (id, title, created_at, updated_at, agent_dir) VALUES ('del-mid', 'Deleting', ?, ?, 'C:/tmp')", now, now);
    const ac = new AbortController();
    globalThis.fetch = (async (_u: string | URL, init?: RequestInit) => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Partial streamed answer"}}]}\n\n'));
          init?.signal?.addEventListener('abort', () => {
            controller.error(new DOMException('Aborted', 'AbortError'));
          });
        },
      });
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch;

    let deletedMidStream = false;
    await streamRound(
      prov,
      body,
      ac.signal,
      () => {
        if (!deletedMidStream) {
          deletedMidStream = true;
          run("DELETE FROM conversations WHERE id = 'del-mid'");
          ac.abort();
        }
      },
      () => {},
      { kind: 'chat', conversationId: 'del-mid' },
    );
    const rows4 = all<{ mode: string | null; provider_name: string | null; input: number; output: number }>(
      'SELECT mode, provider_name, input, output FROM usage_log',
    );
    assert.equal(rows4.length, 1);
    assert.equal(rows4[0].mode, 'agent');
    assert.equal(rows4[0].provider_name, 'Mock Router');
    assert.ok(rows4[0].input > 0 && rows4[0].output > 0);

    // 5. Accepted 200 stream aborted while model is still silent (before any output chunk) -> still logs estimated input (output=0)
    run('DELETE FROM usage_log');
    const ac5 = new AbortController();
    globalThis.fetch = (async (_u: string | URL, init?: RequestInit) => {
      const stream = new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
        },
      });
      setTimeout(() => ac5.abort(), 15);
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch;
    await streamRound(prov, body, ac5.signal, () => {}, () => {}, { kind: 'chat' });
    const rows5 = all<{ input: number; output: number }>('SELECT input, output FROM usage_log');
    assert.equal(rows5.length, 1);
    assert.ok(rows5[0].input > 0);
    assert.equal(rows5[0].output, 0);

    // 6. tool_calls chunks missing tc.index append arguments to previous tool call instead of dropping
    globalThis.fetch = (async () =>
      new Response(
        [
          'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_1","function":{"name":"read_file","arguments":"{\\"path\\":"}}]}}]}',
          'data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":"\\"a.ts\\"}"}}]}}]}',
          'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
          'data: [DONE]',
        ].join('\n\n') + '\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      )) as typeof fetch;
    const round6 = await streamRound(prov, body, new AbortController().signal, () => {}, () => {}, { kind: 'chat' });
    assert.equal(round6.calls.length, 1);
    assert.deepEqual(round6.calls[0], { id: 'call_1', name: 'read_file', args: '{"path":"a.ts"}' });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('toolChoiceRefused matches Meta/OpenRouter 400 errors and streamRound falls back to tool_choice: auto and remembers it', async () => {
  const metaErr = Object.assign(
    new Error('400 {"error":{"message":"only \\"auto\\" is supported for `tool_choice`. \\"none\\", \\"required\\", and named function choices are not currently supported","param":"tool_choice","type":"invalid_request_error"}}'),
    { status: 400 },
  );
  assert.equal(toolChoiceRefused(metaErr), true);
  assert.equal(toolChoiceRefused(Object.assign(new Error('400 invalid model'), { status: 400 })), false);
  assert.equal(toolChoiceRefused(Object.assign(new Error('500 internal error for tool_choice'), { status: 500 })), false);

  clearToolChoiceCache();
  const sent: Record<string, unknown>[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      sent.push(body);
      if (body.tool_choice && body.tool_choice !== 'auto') {
        res.writeHead(400, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            error: {
              message: 'only "auto" is supported for `tool_choice`. "none", "required", and named function choices are not currently supported',
              param: 'tool_choice',
              type: 'invalid_request_error',
            },
          }),
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"finish","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const prov = { id: 'or-meta', name: 'OpenRouter', kind: 'openai', base_url: baseUrl, api_key: 'k', location: 'cloud', icon: '' } as ProviderRow;
  const body = {
    model: 'meta/muse-ember-1.1:free',
    messages: [{ role: 'user', content: 'hi' }],
    stream: true,
    tools: [{ type: 'function', function: { name: 'finish', parameters: { type: 'object', properties: {} } } }],
    tool_choice: 'required',
  } as ChatCompletionCreateParamsStreaming;

  try {
    // First call hits 400 with tool_choice: 'required', retries with 'auto' and succeeds.
    const r1 = await streamRound(prov, body, new AbortController().signal, () => {}, () => {}, { kind: 'chat' });
    assert.equal(r1.calls.length, 1);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].tool_choice, 'required');
    assert.equal(sent[1].tool_choice, 'auto');

    // Second call on the same provider:model proactively starts with 'auto' (1 request).
    const r2 = await streamRound(prov, body, new AbortController().signal, () => {}, () => {}, { kind: 'chat' });
    assert.equal(r2.calls.length, 1);
    assert.equal(sent.length, 3);
    assert.equal(sent[2].tool_choice, 'auto');
  } finally {
    clearToolChoiceCache();
    server.close();
  }
});
