import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { setParamsWidth, useStore } from '@/state/store.ts';
import { applyConversationSettings, resume } from '@/state/chat.ts';
import { conversationQuery } from '@/api/queries.ts';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import TopBar from '@/components/layout/TopBar.tsx';
import ChatView from '@/components/chat/ChatView.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';

// /chat (new) and /chat/:conversationId
export function ChatPage() {
  const { conversationId } = useParams();
  const showParams = useStore((s) => s.showParams);
  const paramsWidth = useStore((s) => s.paramsWidth);
  const { data } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId });
  const applied = useRef<string | null>(null);
  // Restore that conversation's model/settings once when it is opened, not on every update while chatting.
  useEffect(() => {
    if (!data || applied.current === data.conversation.id) return;
    applied.current = data.conversation.id;
    applyConversationSettings(data);
  }, [data]);
  // The server is still writing a reply here (page was reloaded, or we came back): follow it.
  const active = data?.active;
  useEffect(() => {
    if (conversationId && active) void resume(conversationId, active);
  }, [conversationId, active]);

  return (
    <>
      <TopBar lockedProviderId={conversationId ? data?.conversation.provider_id : null} />
      <div className="flex min-h-0 flex-1">
        <ChatView conversationId={conversationId} />
        {showParams && <ResizeHandle label="Info panel width" edge="left" value={paramsWidth} onChange={setParamsWidth} min={260} max={560} reset={320} />}
        {/* Stays mounted so closing can animate; inert while closed so it is out of the tab order. */}
        <div style={{ width: showParams ? paramsWidth : 0 }} className="panel-anim shrink-0 overflow-hidden" inert={!showParams}>
          <InfoPanel conversationId={conversationId} />
        </div>
      </div>
    </>
  );
}
