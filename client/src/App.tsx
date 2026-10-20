import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useParams, useRouteError } from 'react-router';
import { applyConversationSettings, resume, setParamsWidth, setSidebarWidth, useLegacySettings, useModelSync, useStore } from './store.ts';
import { conversationQuery } from './queries.ts';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import { AskDialog } from './components/AskDialog.tsx';
import ResizeHandle from './components/ResizeHandle.tsx';
import Sidebar from './components/Sidebar.tsx';
import TopBar from './components/TopBar.tsx';
import ChatView from './components/ChatView.tsx';
import InfoPanel from './components/InfoPanel.tsx';

// App shell shared by every page: sidebar, the routed page, dialogs and toasts.
export function Layout() {
  const showSidebar = useStore((s) => s.showSidebar);
  const sidebarWidth = useStore((s) => s.sidebarWidth);
  const dark = useStore((s) => s.dark);
  useModelSync();
  useLegacySettings();
  useEffect(() => void document.documentElement.classList.toggle('dark', dark), [dark]);

  return (
    <div className="flex h-full">
      <Sidebar />
      {showSidebar && (
        <ResizeHandle label="Sidebar width" edge="right" value={sidebarWidth} onChange={setSidebarWidth} min={200} max={480} reset={256} />
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </main>
      <AskDialog />
      <Toaster richColors closeButton position="bottom-right" />
    </div>
  );
}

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

// Shown in place of a page whose loader failed, e.g. a deleted conversation's URL.
export function RouteError() {
  const err = useRouteError() as { message?: string } | undefined;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-lg font-semibold">Could not open this page</p>
      <p className="max-w-md text-sm text-muted-foreground">{err?.message ?? 'Unknown error'}</p>
      <Button asChild>
        <Link to="/chat">Back to a new chat</Link>
      </Button>
    </div>
  );
}
