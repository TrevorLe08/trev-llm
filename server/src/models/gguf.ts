import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs';

// Reads one string value (e.g. tokenizer.chat_template) from a GGUF file's metadata without loading the model. With a
// RegExp: the first key that matches, its value if a string, else '' (the key is there).
// The header is a list of typed key/values; big arrays (the vocabulary) come before the template, so they are skipped
// by reading through them in chunks.
export function ggufString(file: string, wanted: string | RegExp): string | undefined {
  const fd = openSync(file, 'r');
  const fileSize = fstatSync(fd).size;
  let buf = Buffer.alloc(0);
  let pos = 0; // file offset of buf[0]
  let at = 0; // read position in buf
  const need = (n: number) => {
    if (at + n <= buf.length) return;
    if (!Number.isSafeInteger(n) || n < 0 || pos + at + n > fileSize) throw new Error('truncated GGUF'); // a size past the end: never allocate it
    const chunk = Buffer.alloc(Math.max(n, 1 << 20));
    const got = readSync(fd, chunk, 0, chunk.length, pos + buf.length);
    if (at + n > buf.length + got) throw new Error('truncated GGUF');
    buf = Buffer.concat([buf.subarray(at), chunk.subarray(0, got)]);
    pos += at;
    at = 0;
  };
  const u32 = () => (need(4), (at += 4), buf.readUInt32LE(at - 4));
  const u64 = () => (need(8), (at += 8), Number(buf.readBigUInt64LE(at - 8)));
  const str = () => {
    const n = u64();
    need(n);
    at += n;
    return buf.toString('utf8', at - n, at);
  };
  const SIZE: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
  const skip = (type: number): void => {
    if (type === 8) {
      const n = u64();
      need(n);
      at += n;
    } else if (type === 9) {
      const t = u32();
      const count = u64();
      if (SIZE[t] && count * SIZE[t] > fileSize) throw new Error('truncated GGUF');
      if (SIZE[t]) {
        // fixed-size items: skip in chunks instead of one call per item
        for (let left = count * SIZE[t]; left > 0; ) {
          const step = Math.min(left, 1 << 20);
          need(step);
          at += step;
          left -= step;
        }
      } else for (let i = 0; i < count; i++) skip(t);
    } else if (SIZE[type]) {
      need(SIZE[type]);
      at += SIZE[type];
    } else throw new Error(`unknown GGUF type ${type}`);
  };
  try {
    need(4);
    if (buf.toString('latin1', 0, 4) !== 'GGUF') return undefined;
    at = 4;
    u32(); // version
    u64(); // tensor count
    const kvs = u64();
    for (let i = 0; i < kvs; i++) {
      const key = str();
      const type = u32();
      if (typeof wanted === 'string' ? key === wanted && type === 8 : wanted.test(key)) return type === 8 ? str() : (skip(type), '');
      skip(type);
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

// Read once per file version: these scans read through the vocabulary.
const cache = new Map<string, { mtime: number; value: boolean }>();
function cached(kind: string, file: string, read: () => boolean): boolean {
  let mtime: number;
  try {
    mtime = statSync(file).mtimeMs;
  } catch {
    return false;
  }
  const hit = cache.get(`${kind}:${file}`);
  if (hit?.mtime === mtime) return hit.value;
  const value = read();
  cache.set(`${kind}:${file}`, { mtime, value });
  return value;
}

// Whether a model's chat template lets thinking be switched off with chat_template_kwargs.enable_thinking.
export const canStopThinking = (file: string) => cached('thinking', file, () => /enable_thinking/.test(ggufString(file, 'tokenizer.chat_template') ?? ''));

// Whether a GGUF makes embeddings rather than text: an encoder architecture (BERT and its kin: bge-m3, e5, nomic,
// EmbeddingGemma), or a pooling type, which converted embedding models of chat architectures (Qwen3-Embedding) carry.
const ENCODERS = /^(bert|nomic-bert|nomic-bert-moe|jina-bert-v2|jina-bert-v3|modern-bert|neo-bert|t5encoder|gemma-embedding)$/;
export const isEmbeddingModel = (file: string) =>
  cached('embedding', file, () => ENCODERS.test(ggufString(file, 'general.architecture') ?? '') || ggufString(file, /\.pooling_type$/) !== undefined);
