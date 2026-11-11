import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { BookOpen, Bot, FolderOpen, Play, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { closeDrawer, setParamsWidth, useStore } from '@/state/store.ts';
import Drawer from '@/components/layout/Drawer.tsx';
import { applyConversationSettings, resume, send } from '@/state/chat.ts';
import { conversationQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import TopBar from '@/components/layout/TopBar.tsx';
import ChatView from '@/components/chat/ChatView.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import RunPanel, { undoRun } from '@/components/agent/RunPanel.tsx';

// Model-facing: what Continue sends to an agent run that was stopped, or cut short by a server restart.
const CONTINUE = 'Continue the task from where you stopped.';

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

  const last = data?.messages.findLast((m) => m.role === 'assistant');
  const lastReply = last?.id;
  const busy = useStore((s) => s.streaming?.conversationId === conversationId);
  // an agent run's right panel: its plan, files, commands and cost, with the chat's Info as one tab
  const panel = conversationId && data && data.conversation.agent_dir !== null ? <RunPanel conversationId={conversationId} data={data} /> : <InfoPanel conversationId={conversationId} />;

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
      {conversationId && data && data.conversation.agent_dir !== null && (
        <div className="flex items-center gap-2 border-b px-4 py-1 text-xs text-muted-foreground">
          <Link to="/agent" className="flex min-w-0 flex-1 items-center gap-1.5 hover:text-foreground" title={data.conversation.agent_dir ? 'Agent run: the folder it works in' : 'Agent run with no folder'}>
            <Bot className="size-3.5 shrink-0" />
            {data.conversation.agent_dir ? (
              <>
                <span className="shrink-0 font-medium text-foreground">{data.conversation.agent_dir.split(/[\\/]/).filter(Boolean).at(-1)}</span>
                <span className="truncate">{data.conversation.agent_dir}</span>
              </>
            ) : (
              <span className="font-medium text-foreground">{JSON.parse(data.conversation.agent_json ?? '{}').notebooks ? 'Notebooks' : 'In the app'}</span>
            )}
          </Link>
          {!busy && ['interrupted', 'stopped'].includes(last?.stats?.finishReason ?? '') && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void send(conversationId, CONTINUE, [])} title={last?.stats?.finishReason === 'interrupted' ? 'The app restarted during this run: carry on from its last step' : 'Carry on from where you stopped it'}>
              <Play /> Continue
            </Button>
          )}
          {lastReply && data.conversation.agent_dir && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void undoRun(conversationId, lastReply)} title="Put back what the last run changed (the Files tab undoes older runs and single files)">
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
            {panel}
          </Drawer>
        )}
        {!inNotebook && !narrow && (
          <div style={{ width: showParams ? paramsWidth : 0 }} className="panel-anim shrink-0 overflow-hidden" inert={!showParams}>
            {panel}
          </div>
        )}
      </div>
    </>
  );
}
