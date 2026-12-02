import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coolDown, needOf, rankModels } from '../../src/models/auto.ts';
import type { ModelInfo } from '../../src/models/providers.ts';

const m = (id: string, x: Partial<ModelInfo> = {}): ModelInfo => ({ id, loaded: [], ...x });
const models = [m('gemini/gemini-pro', { vision: true, maxContext: 1_000_000 }), m('mistral/codestral-latest', { maxContext: 32_000 }), m('gemini/flash-lite', { vision: true }), m('emb', { type: 'embedding' })];
const p = { id: 'r', kind: 'openai' as const };
const need = (text: string, x: Partial<Parameters<typeof needOf>[1]> = {}) => needOf(text, { images: false, promptTokens: 100, ...x });

test('auto: list order by default, task type reorders, never embeddings', () => {
  assert.deepEqual(rankModels(models, need('Viết một bài luận dài về lịch sử Việt Nam thời Lý, phân tích các triều đại, chính sách, văn hoá, kinh tế và ảnh hưởng tới các giai đoạn sau đó một cách đầy đủ nhất'), p), ['gemini/gemini-pro', 'mistral/codestral-latest', 'gemini/flash-lite']);
  assert.equal(rankModels(models, need('sửa code python này giúp mình'), p)[0], 'mistral/codestral-latest');
  assert.equal(rankModels(models, need('hi'), p)[0], 'gemini/flash-lite');
});

test('auto: hard requirements filter, sticky stays first', () => {
  assert.deepEqual(rankModels(models, need('ảnh này là gì', { images: true }), p), ['gemini/flash-lite', 'gemini/gemini-pro']);
  assert.ok(!rankModels(models, need('x', { promptTokens: 40_000 }), p).includes('mistral/codestral-latest')); // context too small
  assert.equal(rankModels(models, need('sửa code'), p, 'gemini/gemini-pro')[0], 'gemini/gemini-pro');
  // llama.cpp: only loaded models; gemini and anthropic cloud APIs do not need loaded[]
  assert.deepEqual(rankModels([m('a'), m('b', { loaded: [{ id: 'b' }] })], need('x'), { id: 'l', kind: 'llamacpp' }), ['b']);
  assert.deepEqual(rankModels([m('gemini-2.5-flash'), m('gemini-2.5-pro')], need('hi'), { id: 'g', kind: 'gemini' }), ['gemini-2.5-flash', 'gemini-2.5-pro']);
  assert.deepEqual(rankModels([m('claude-haiku-4-5'), m('claude-sonnet-4-5')], need('hi'), { id: 'c', kind: 'anthropic' }), ['claude-haiku-4-5', 'claude-sonnet-4-5']);
});

test('auto: a failed model cools down', () => {
  coolDown('cool', 'gemini/gemini-pro');
  assert.ok(!rankModels(models, need('x'), { id: 'cool', kind: 'openai' }).includes('gemini/gemini-pro'));
  assert.ok(rankModels(models, need('x'), { id: 'cool', kind: 'openai' }, null, Date.now() + 61_000).includes('gemini/gemini-pro'));
});

test('auto: starred models first, errored models left out', () => {
  const list = [m('a'), m('b', { starred: true }), m('c', { error: { at: 0, status: 503, label: 'server error (503)', message: 'x' } })];
  assert.deepEqual(rankModels(list, need('Viết một bài luận dài về lịch sử Việt Nam thời Lý, phân tích các triều đại, chính sách, văn hoá, kinh tế và ảnh hưởng tới các giai đoạn sau đó một cách đầy đủ nhất'), p), ['b', 'a']);
});

test('auto: hidden models are never picked', () => {
  assert.deepEqual(rankModels([m('a', { hidden: true }), m('b')], need('x'), p), ['b']);
});

test('auto: cheapest first for an easy task, an unpriced model counts as the middle price, stars still come first', () => {
  const price = (input: number, output: number) => ({ price: { input, cached: null, output } });
  const list = [m('dear', price(3, 15)), m('cheap', price(0.1, 0.4)), m('mid', price(1, 4)), m('unknown')]; // unknown = the middle price (mid's), after it in list order
  assert.deepEqual(rankModels(list, need('hi'), p), ['cheap', 'mid', 'unknown', 'dear']);
  assert.deepEqual(rankModels([...list, m('fav', { starred: true, ...price(5, 25) })], need('hi'), p)[0], 'fav');
});

test('auto: a hard task takes the most capable model first, then the cheaper of equals', () => {
  const price = (input: number, output: number) => ({ price: { input, cached: null, output } });
  const list = [m('x/flash-lite', price(0.1, 0.4)), m('x/pro', { reasoning: ['low', 'high'], ...price(2, 12) }), m('x/max', { reasoning: ['low', 'high'], ...price(5, 25) })];
  const hard = need('chứng minh định lý này');
  assert.deepEqual(rankModels(list, hard, p), ['x/pro', 'x/max', 'x/flash-lite']);
  assert.deepEqual(rankModels(list, need('hi'), p)[0], 'x/flash-lite'); // easy: the cheap small one
});

test('model errors: known ones get words, others their HTTP code; not-the-model errors are ignored', async () => {
  const { classify, noteModelError, modelError, clearModelError } = await import('../../src/models/model-errors.ts');
  assert.equal(classify({ status: 429, message: 'Too Many Requests' })?.label, 'out of quota');
  assert.equal(classify(new Error('RESOURCE_EXHAUSTED: You exceeded your current quota'))?.label, 'out of quota');
  assert.equal(classify({ status: 401, message: 'bad key' })?.label, 'refused (401)');
  assert.equal(classify({ status: 503, message: 'overloaded' })?.label, 'server error (503)');
  assert.deepEqual(classify({ status: 422, message: 'weird' }), { status: 422, label: 'HTTP 422' });
  assert.equal(classify({ status: 400, message: "This model's maximum context length is 8192 tokens" }), null); // depends on the prompt
  assert.equal(classify(new Error('Connection error.')), null); // server down, not this model
  assert.equal(noteModelError('p', 'm', new Error('boom')), null);
  assert.equal(noteModelError('p', 'm', { status: 500, message: 'oops' })?.label, 'server error (500)');
  assert.equal(modelError('p', 'm')?.message, 'oops');
  clearModelError('p', 'm');
  assert.equal(modelError('p', 'm'), undefined);
});
