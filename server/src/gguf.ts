import { closeSync, openSync, readSync, statSync } from 'node:fs';

// Reads one string value (e.g. tokenizer.chat_template) from a GGUF file's metadata without loading the model.
// The header is a list of typed key/values; big arrays (the vocabulary) come before the template, so they are skipped
// by reading through them in chunks.
export function ggufString(file: string, wanted: string): string | undefined {
  const fd = openSync(file, 'r');
  let buf = Buffer.alloc(0);
  let pos = 0; // file offset of buf[0]
  let at = 0; // read position in buf
  const need = (n: number) => {
    if (at + n <= buf.length) return;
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
      for (let i = 0; i < count; i++) skip(t);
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
      if (key === wanted && type === 8) return str();
      skip(type);
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

// Whether a model's chat template lets thinking be switched off with chat_template_kwargs.enable_thinking.
const cache = new Map<string, { mtime: number; thinking: boolean }>();
export function canStopThinking(file: string): boolean {
  let mtime: number;
  try {
    mtime = statSync(file).mtimeMs;
  } catch {
    return false;
  }
  const hit = cache.get(file);
  if (hit?.mtime === mtime) return hit.thinking;
  const thinking = /enable_thinking/.test(ggufString(file, 'tokenizer.chat_template') ?? '');
  cache.set(file, { mtime, thinking });
  return thinking;
}
