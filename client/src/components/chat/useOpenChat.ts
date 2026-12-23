import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { conversationQuery } from '@/api/queries.ts';
import { applyConversationSettings, resume } from '@/state/chat.ts';

// What opening a chat does wherever it is shown (its page, a generation's agent panel): its model comes back once, and a
// reply the server is still writing is followed.
export function useOpenChat(conversationId?: string) {
  // while a run waits on a background command it goes on by itself: asked again every few seconds, the reply it starts
  // shows up as `active` and is followed like any
  const { data } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId, refetchInterval: (q) => (q.state.data?.waiting ? 5000 : false) });
  const applied = useRef<string | null>(null);
  // Restore that conversation's model/settings once when it is opened, not on every update while chatting.
  useEffect(() => {
    if (!conversationId) {
      applied.current = null;
      return;
    }
    if (!data || applied.current === data.conversation.id) return;
    applied.current = data.conversation.id;
    applyConversationSettings(data);
  }, [conversationId, data]);
  // The server is still writing a reply here (page was reloaded, or we came back): follow it.
  const active = data?.active;
  useEffect(() => {
    if (conversationId && active) void resume(conversationId, active);
  }, [conversationId, active]);
  return data;
}
