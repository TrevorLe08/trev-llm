import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { BookOpen, FolderOpen } from 'lucide-react';
import { setParamsWidth, useStore } from '@/state/store.ts';
import { applyConversationSettings, resume } from '@/state/chat.ts';
import { conversationQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import TopBar from '@/components/layout/TopBar.tsx';
import ChatView from '@/components/chat/ChatView.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';

// / (new chat), /chat/:conversationId, /projects/:projectId/chat/:conversationId and /notebooks/:notebookId/chat/:conversationId
export function ChatPage() {
  const { conversationId, notebookId } = useParams();
  const inNotebook = !!notebookId; // its panels are the notebook's (components/notebooks/Workspace.tsx)
  const showParams = useStore((s) => s.showParams);
  const paramsWidth = useStore((s) => s.paramsWidth);
  const { data } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId });
  const project = useQuery(projectsQuery).data?.find((p) => p.id === data?.conversation.project_id);
  const notebook = useQuery({ ...notebooksQuery, enabled: !!data?.conversation.notebook_id }).data?.find((n) => n.id === data?.conversation.notebook_id);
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
      <TopBar lockedProviderId={conversationId ? data?.conversation.provider_id : null} projectId={conversationId ? data?.conversation.project_id : null} noInfo={inNotebook} back={inNotebook ? { to: `/notebooks/${notebookId}`, label: 'Back to the notebook' } : undefined} />
      {conversationId && project && (
        <Link to={`/projects/${project.id}`} className="flex items-center gap-1.5 border-b px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground" title="Open this chat's project">
          <FolderOpen className="size-3.5" /> {project.name}
        </Link>
      )}
      {conversationId && notebook && !inNotebook && (
        <Link to={`/notebooks/${notebook.id}`} className="flex items-center gap-1.5 border-b px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground" title="Open this chat's notebook and its sources">
          <BookOpen className="size-3.5" /> {notebook.name}
        </Link>
      )}
      <div className="flex min-h-0 flex-1">
        <ChatView conversationId={conversationId} />
        {!inNotebook && showParams && <ResizeHandle label="Info panel width" edge="left" value={paramsWidth} onChange={setParamsWidth} min={260} max={560} reset={320} />}
        {/* Stays mounted so closing can animate; inert while closed so it is out of the tab order. */}
        {!inNotebook && (
          <div style={{ width: showParams ? paramsWidth : 0 }} className="panel-anim shrink-0 overflow-hidden" inert={!showParams}>
            <InfoPanel conversationId={conversationId} />
          </div>
        )}
      </div>
    </>
  );
}
