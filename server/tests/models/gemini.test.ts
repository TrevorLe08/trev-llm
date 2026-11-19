import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GenerateContentResponse } from '@google/genai';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import { GeminiTurn, googleBase, toGemini } from '../../src/models/gemini.ts';

const body = (messages: unknown[], extra: Record<string, unknown> = {}) => ({ model: 'models/gemini-3.5-flash', stream: true, messages, ...extra }) as ChatCompletionCreateParamsStreaming;

test('toGemini: system instruction, pictures, tool rounds, own parts sent back, effort and tools', () => {
  const own = [{ text: 'thinking', thought: true }, { functionCall: { id: 'g1', name: 'search', args: { q: 'a' } }, thoughtSignature: 'SIG' }];
  const r = toGemini(
    body(
      [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
        { role: 'assistant', content: '', tool_calls: [{ id: 'g1', type: 'function', function: { name: 'search', arguments: '{"q":"a"}' }, extra_content: { gemini: own } }] },
        { role: 'tool', tool_call_id: 'g1', content: 'found' },
        // a turn written through Google's OpenAI-compatible layer: its signature kept; another model's: the stand-in
        { role: 'assistant', content: 'more', tool_calls: [{ id: 'c2', type: 'function', function: { name: 'read', arguments: '{}' }, extra_content: { google: { thought_signature: 'OLD' } } }] },
        { role: 'tool', tool_call_id: 'c2', content: '' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'c3', type: 'function', function: { name: 'read', arguments: 'cut' } }, { id: 'c4', type: 'function', function: { name: 'list', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'c3', content: 'x' },
        { role: 'tool', tool_call_id: 'c4', content: 'y' },
      ],
      { reasoning_effort: 'high', tool_choice: 'required', max_tokens: 100, tools: [{ type: 'function', function: { name: 'search', description: 'd', parameters: { type: 'object', properties: { q: { type: 'string' } } } } }] },
    ),
  );
  assert.equal(r.model, 'gemini-3.5-flash');
  assert.equal(r.config!.systemInstruction, 'Be brief.');
  const c = r.contents as { role: string; parts: Record<string, unknown>[] }[];
  assert.deepEqual(c.map((x) => x.role), ['user', 'model', 'user', 'model', 'user', 'model', 'user']);
  assert.deepEqual(c[0].parts[1], { inlineData: { mimeType: 'image/png', data: 'AAAA' } });
  assert.deepEqual(c[1].parts, own);
  assert.deepEqual(c[2].parts, [{ functionResponse: { id: 'g1', name: 'search', response: { result: 'found' } } }]); // Gemini's own id goes back
  assert.deepEqual(c[3].parts, [{ text: 'more' }, { functionCall: { name: 'read', args: {} }, thoughtSignature: 'OLD' }]);
  assert.deepEqual(c[4].parts, [{ functionResponse: { name: 'read', response: { result: '(empty)' } } }]);
  assert.deepEqual(c[5].parts, [{ functionCall: { name: 'read', args: {} }, thoughtSignature: 'skip_thought_signature_validator' }, { functionCall: { name: 'list', args: {} } }]);
  assert.equal(c[6].parts.length, 2); // one round's results in one turn
  assert.deepEqual(r.config!.thinkingConfig, { includeThoughts: true, thinkingLevel: 'HIGH' });
  assert.equal(r.config!.toolConfig!.functionCallingConfig!.mode, 'ANY');
  assert.equal(r.config!.maxOutputTokens, 100);
  assert.equal((r.config!.tools as { functionDeclarations: { name: string }[] }[])[0].functionDeclarations[0].name, 'search');
  assert.deepEqual(toGemini(body([{ role: 'user', content: 'hi' }], { model: 'gemini-2.5-flash', reasoning_effort: 'none' })).config!.thinkingConfig, { includeThoughts: true, thinkingBudget: 0 });
  assert.equal(toGemini(body([{ role: 'user', content: 'hi' }])).config!.thinkingConfig, undefined); // no effort picked: the model's default
  assert.deepEqual(toGemini(body([{ role: 'user', content: 'hi' }], { model: 'gemini-4-hydrogen', reasoning_effort: 'xhigh' })).config!.thinkingConfig, { includeThoughts: true, thinkingLevel: 'XHIGH' });
  assert.equal(googleBase(' https://x.test/v1beta/ '), 'https://x.test');
});

test('GeminiTurn: thoughts and text as they come, pieces joined with their signature, calls, usage, how it ended', () => {
  const t = new GeminiTurn();
  const chunk = (parts: object[], more: object = {}) => ({ candidates: [{ content: { role: 'model', parts }, ...more }] }) as GenerateContentResponse;
  assert.deepEqual(t.add(chunk([{ text: 'Hmm ', thought: true }])), { text: '', thought: 'Hmm ' });
  t.add(chunk([{ text: 'ok', thought: true }]));
  assert.deepEqual(t.add(chunk([{ text: 'Hi ' }])), { text: 'Hi ', thought: '' });
  t.add(chunk([{ text: 'there', thoughtSignature: 'S1' }]));
  t.add({ ...chunk([{ functionCall: { name: 'search', args: { q: 1 } }, thoughtSignature: 'S2' }], { finishReason: 'STOP' }), usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, thoughtsTokenCount: 4, cachedContentTokenCount: 6 } } as GenerateContentResponse);
  assert.deepEqual(t.parts.slice(0, 2), [{ text: 'Hmm ok', thought: true }, { text: 'Hi there', thoughtSignature: 'S1' }]);
  assert.equal(t.calls.length, 1);
  assert.match(t.calls[0].id, /^gen_/); // Gemini gave none: made here, never sent back
  assert.equal(t.calls[0].args, '{"q":1}');
  assert.equal(t.finish, 'tool_calls');
  assert.deepEqual(t.usage, { prompt_tokens: 10, completion_tokens: 7, cached: 6 });
  assert.equal(t.failure, null);

  const cut = new GeminiTurn();
  cut.add(chunk([{ text: 'Long' }], { finishReason: 'MAX_TOKENS' }));
  assert.equal(cut.finish, 'length');
  const bad = new GeminiTurn();
  bad.add(chunk([], { finishReason: 'MALFORMED_FUNCTION_CALL', finishMessage: 'bad args' }));
  assert.equal(bad.failure, 'Gemini stopped with MALFORMED_FUNCTION_CALL: bad args');
  const blocked = new GeminiTurn();
  blocked.add({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } } as GenerateContentResponse);
  assert.equal(blocked.finish, 'content_filter');
});

test('geminiEffort: low to high for every Gemini model, extra high only where listed', async () => {
  const { geminiEffort } = await import('../../src/models/gemini-effort.ts');
  assert.deepEqual(geminiEffort('gemini-3.6-flash'), ['low', 'medium', 'high']);
  assert.deepEqual(geminiEffort('gemini-4-argon'), ['low', 'medium', 'high']);
  assert.deepEqual(geminiEffort('gemini-4-hydrogen'), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(geminiEffort('gemini-4-neon'), ['low', 'medium', 'high', 'xhigh']);
});
