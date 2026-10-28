import assert from 'node:assert/strict';
import { test } from 'node:test';

test('ggufString finds the chat template after other keys and arrays', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { ggufString, canStopThinking } = await import('../../src/models/gguf.ts');
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const s = (t: string) => Buffer.concat([u64(Buffer.byteLength(t)), Buffer.from(t)]);
  const file = (tpl: string) => Buffer.concat([
    Buffer.from('GGUF'), u32(3), u64(0), u64(3),
    s('general.name'), u32(8), s('x'),
    s('tokenizer.ggml.tokens'), u32(9), u32(8), u64(3), s('a'), s('b'), s('c'),
    s('tokenizer.chat_template'), u32(8), s(tpl),
  ]);
  const dir = mkdtempSync(path.join(tmpdir(), 'gguf-'));
  const a = path.join(dir, 'a.gguf');
  const b = path.join(dir, 'b.gguf');
  writeFileSync(a, file('{% if enable_thinking %}<think>{% endif %}'));
  writeFileSync(b, file('{{ messages }}'));
  assert.equal(ggufString(a, 'tokenizer.chat_template'), '{% if enable_thinking %}<think>{% endif %}');
  assert.equal(ggufString(a, 'missing.key'), undefined);
  assert.equal(canStopThinking(a), true);
  assert.equal(canStopThinking(b), false);
  writeFileSync(b, Buffer.from('not a gguf'));
  assert.equal(ggufString(b, 'tokenizer.chat_template'), undefined);
  rmSync(dir, { recursive: true, force: true });
});

test('embedding models are told apart from chat models by their metadata', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { isEmbeddingModel } = await import('../../src/models/gguf.ts');
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const s = (t: string) => Buffer.concat([u64(Buffer.byteLength(t)), Buffer.from(t)]);
  const gguf = (arch: string, pooling: boolean) => Buffer.concat([
    Buffer.from('GGUF'), u32(3), u64(0), u64(pooling ? 2 : 1),
    s('general.architecture'), u32(8), s(arch),
    ...(pooling ? [s(`${arch}.pooling_type`), u32(4), u32(3)] : []),
  ]);
  const dir = mkdtempSync(path.join(tmpdir(), 'gguf-'));
  const write = (name: string, b: Buffer) => (writeFileSync(path.join(dir, name), b), path.join(dir, name));
  assert.equal(isEmbeddingModel(write('bge-m3.gguf', gguf('bert', false))), true);
  assert.equal(isEmbeddingModel(write('qwen3-embedding.gguf', gguf('qwen3', true))), true);
  assert.equal(isEmbeddingModel(write('gemma-chat.gguf', gguf('gemma3', false))), false);
  rmSync(dir, { recursive: true, force: true });
});
