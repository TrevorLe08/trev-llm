import type { StudioOutput } from '@/types.ts';

// What Studio spent, by the chat it was made in (null: not in a chat). Only outputs with tokens count; a deleted
// output takes its tokens with it.
export type StudioSpend = { tokens: number; items: number };

export function studioSpend(outputs: Pick<StudioOutput, 'tokens' | 'conversation_id'>[], chatId: string | null): StudioSpend {
  const mine = outputs.filter((o) => o.tokens && o.conversation_id === chatId);
  return { tokens: mine.reduce((n, o) => n + (o.tokens ?? 0), 0), items: mine.length };
}

// Every chat that has some, in the order they first appear (the newest output first), and the total.
export function studioByChat(outputs: Pick<StudioOutput, 'tokens' | 'conversation_id'>[]) {
  const ids = [...new Set(outputs.filter((o) => o.tokens).map((o) => o.conversation_id))];
  return { chats: ids.map((id) => ({ id, ...studioSpend(outputs, id) })), total: studioSpend(outputs.map((o) => ({ ...o, conversation_id: null })), null) };
}
