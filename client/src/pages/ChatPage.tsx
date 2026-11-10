import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { BookOpen, Bot, FolderOpen, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { guard } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { ask } from '@/components/layout/AskDialog.tsx';
import { closeDrawer, setParamsWidth, useStore } from '@/state/store.ts';
import Drawer from '@/components/layout/Drawer.tsx';
import { applyConversationSettings, resume } from '@/state/chat.ts';
import { conversationQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import TopBar from '@/components/layout/TopBar.tsx';
import ChatView from '@/components/chat/ChatView.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';

// An agent run: puts its folder back as it was before reply `messageId`, after asking.
async function undoLast(conversationId: string, messageId: string) {
  const ok = await ask({
    title: 'Undo the last run?',
    description: 'Files it changed or deleted come back as they were before it, and files it created are deleted. Changes you made in the folder since then are undone too. Commands it ran (installs, files outside the folder) cannot be undone.',
    confirm: 'Undo',
    destructive: true,
  });
  if (ok === null) return;
  const r = await guard(() => api<{ restored: string[]; removed: string[]; kept: string[] }>(`/conversations/${conversationId}/undo`, 'POST', { messageId }));
  const kept = r?.kept.length ? `. Kept as you changed them: ${r.kept.join(', ')}` : '';
  if (r) toast.success((r.restored.length + r.removed.length ? `Undone: ${r.restored.length} file(s) put back, ${r.removed.length} new file(s) deleted` : 'Nothing to undo') + kept);
}

// / (new chat), /chat/:conversationId, /trevs/:projectId/chat/:conversationId and /notebooks/:notebookId/chat/:conversationId
export function ChatPage() {
  const { conversationId, notebookId } = useParams();
  const inNotebook = !!notebookId; // its panels are the notebook's (components/notebooks/Workspace.tsx)
  const narrow = useStore((s) => s.narrow);
  const showParams = useStore((s) => (s.narrow ? s.drawer === 'info' : s.showParams));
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

  const lastReply = data?.messages.findLast((m) => m.role === 'assistant')?.id;
  const busy = useStore((s) => s.streaming?.conversationId === conversationId);

  return (
    <>
      {!inNotebook && <TopBar lockedProviderId={conversationId ? data?.conversation.provider_id : null} projectId={conversationId ? data?.conversation.project_id : null} />}
      {conversationId && project && (
        <Link to={`/trevs/${project.id}`} className="flex items-center gap-1.5 border-b px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground" title="Open this chat's Trev">
          <FolderOpen className="size-3.5" /> {project.name}
        </Link>
      )}
      {conversationId && notebook && !inNotebook && (
        <Link to={`/notebooks/${notebook.id}`} className="flex items-center gap-1.5 border-b px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground" title="Open this chat's notebook and its sources">
          <BookOpen className="size-3.5" /> {notebook.name}
        </Link>
      )}
      {conversationId && data?.conversation.agent_dir && (
        <div className="flex items-center gap-2 border-b px-4 py-1 text-xs text-muted-foreground">
          <Link to="/agent" className="flex min-w-0 flex-1 items-center gap-1.5 hover:text-foreground" title="Agent run: the folder it works in">
            <Bot className="size-3.5 shrink-0" /> <span className="truncate">{data.conversation.agent_dir}</span>
          </Link>
          {lastReply && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void undoLast(conversationId, lastReply)} title="Put the folder back as it was before the last reply">
              <Undo2 /> Undo last run
            </Button>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <ChatView conversationId={conversationId} />
        {!inNotebook && !narrow && showParams && <ResizeHandle label="Info panel width" edge="left" value={paramsWidth} onChange={setParamsWidth} min={260} max={560} reset={320} />}
        {/* Stays mounted so closing can animate; inert while closed so it is out of the tab order. */}
        {!inNotebook && narrow && (
          <Drawer side="right" open={showParams} onClose={closeDrawer} width={paramsWidth} label="Info panel" header>
            <InfoPanel conversationId={conversationId} />
          </Drawer>
        )}
        {!inNotebook && !narrow && (
          <div style={{ width: showParams ? paramsWidth : 0 }} className="panel-anim shrink-0 overflow-hidden" inert={!showParams}>
            <InfoPanel conversationId={conversationId} />
          </div>
        )}
      </div>
    </>
  );
}
