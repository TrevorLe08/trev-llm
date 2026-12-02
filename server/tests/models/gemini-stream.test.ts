import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../../src/core/db.ts';

// streamRound for a Gemini provider: Google's own API (models/gemini.ts), read as it streams. A round is logged for the
// Usage page, so an isolated database.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run } = await import('../../src/core/db.ts');
const { streamRound } = await import('../../src/chat/stream.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const provider = { id: 'g', name: 'Gemini', kind: 'gemini', base_url: '', api_key: 'gk-test' } as ProviderRow;
const req = { model: 'gemini-3.5-flash', stream: true, messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'Q' }] } as ChatCompletionCreateParamsStreaming;
const sse = (chunks: object[]) => chunks.map((c) => `data: ${JSON.stringify(c)}\r\n\r\n`).join('');
const part = (parts: object[], more: object = {}) => ({ candidates: [{ content: { role: 'model', parts }, index: 0, ...more }] });

// Google's API answered by `body`; every request is kept
const withGoogle = async (body: string, fn: (sent: { url: string; body: Record<string, unknown> }[]) => Promise<void>) => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url instanceof Request ? url.url : url), body: JSON.parse(String(init?.body ?? (url instanceof Request ? await url.text() : '{}'))) });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  try {
    await fn(sent);
  } finally {
    globalThis.fetch = real;
  }
};

test('streamRound reads Gemini through its own API: thoughts and text as they come, a call with its parts kept, usage logged', async () => {
  run('DELETE FROM usage_log');
  const body = sse([
    part([{ text: 'Look it up.', thought: true }]),
    part([{ text: 'Searching ', thoughtSignature: 'S1' }]),
    part([{ text: 'now.' }]),
    { ...part([{ functionCall: { name: 'source_search', args: { query: 'vòng lặp' } }, thoughtSignature: 'S2' }], { finishReason: 'STOP' }), usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 8, thoughtsTokenCount: 5, cachedContentTokenCount: 100 } },
  ]);
  await withGoogle(body, async (sent) => {
    const text: string[] = [];
    const thought: string[] = [];
    const r = await streamRound(provider, req, new AbortController().signal, () => {}, (c, t) => (c && text.push(c), t && thought.push(t)), { kind: 'chat', conversationId: 'conv' });
    assert.match(sent[0].url, /models\/gemini-3\.5-flash:streamGenerateContent\?alt=sse/); // not an OpenAI-compatible /chat/completions
    assert.equal((sent[0].body.systemInstruction as { parts: { text: string }[] }).parts[0].text, 'S');
    assert.deepEqual([text.join(''), thought.join('')], ['Searching now.', 'Look it up.']);
    assert.equal(r.finish, 'tool_calls');
    assert.deepEqual(r.usage, { prompt_tokens: 120, completion_tokens: 13, cached: 100 });
    assert.deepEqual([r.calls.length, r.calls[0].name, JSON.parse(r.calls[0].args)], [1, 'source_search', { query: 'vòng lặp' }]);
    // the turn's own parts ride on its first call, to be sent back unchanged (Gemini 3 wants its signatures)
    const parts = (r.calls[0].extra as { gemini: { thoughtSignature?: string }[] }).gemini;
    assert.deepEqual(parts.map((p) => p.thoughtSignature).filter(Boolean), ['S1', 'S2']);
    assert.deepEqual({ ...get<object>('SELECT provider_id, model, kind, input, cached, output, conversation_id FROM usage_log') }, { provider_id: 'g', model: 'gemini-3.5-flash', kind: 'chat', input: 120, cached: 100, output: 13, conversation_id: 'conv' });
  });
});

test('streamRound: Gemini stopping on a malformed call is an error, not an empty answer', async () => {
  await withGoogle(sse([part([], { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad args' })]), async () => {
    await assert.rejects(streamRound(provider, req, new AbortController().signal, () => {}, () => {}, { kind: 'chat' }), /Gemini stopped with MALFORMED_FUNCTION_CALL/);
  });
});
