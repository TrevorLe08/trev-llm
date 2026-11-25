// Rough tokenizer-free estimate matching server/src/chat/context.ts: ~4 ASCII chars per token, ~2 for other scripts.
export function estTokens(s: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of s) ch.charCodeAt(0) < 128 ? ascii++ : other++;
  return ascii / 4 + other / 2;
}
