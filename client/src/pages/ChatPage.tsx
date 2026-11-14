import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { BookOpen, Bot, FolderOpen, Globe, PanelLeftOpen, Play, Undo2, X } from 'lucide-react';
import BrowserView, { useBrowserSteps } from '@/components/agent/BrowserView.tsx';
import { cn } from '@/lib/utils';
import HelperChat, { HelperIcon, helperBusy, helperName, useHelpers } from '@/components/agent/HelperChat.tsx';
import { Button } from '@/components/ui/button';
import { closeDrawer, setParamsWidth, toggleSidebar, useStore } from '@/state/store.ts';
import Drawer from '@/components/layout/Drawer.tsx';
import { applyConversationSettings, resume, send } from '@/state/chat.ts';
import { conversationQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import TopBar from '@/components/layout/TopBar.tsx';
import ChatView from '@/components/chat/ChatView.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import RunPanel, { undoRun } from '@/components/agent/RunPanel.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';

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

  // An agent run's helpers open as pages of their own: ?helper=<call id> is the one shown, `opened` the ones with a tab.
  const [params, setParams] = useSearchParams();
  const helpers = useHelpers(conversationId ?? '', data);
  const helperId = params.get('helper');
  const helper = helpers.find((c) => c.id === helperId);
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => {
    if (helperId) setOpened((ids) => (ids.includes(helperId) ? ids : [...ids, helperId]));
  }, [helperId]);
  const tabs = helpers.filter((c) => opened.includes(c.id)); // another run's ids match none
  // The agent's browser (components/agent/BrowserView.tsx): ?browser=live follows its latest step, ?browser=<call id> shows
  // one. It opens by itself when a run being written first uses the browser, unless the user closed it during that run.
  const browserSteps = useBrowserSteps(conversationId ?? '', data);
  const browserAt = params.get('browser');
  const browserShown = !!browserAt && browserSteps.length > 0;
  const writing = useStore((s) => (s.streaming && s.streaming.conversationId === conversationId ? s.streaming.id : null));
  const closedFor = useRef<string | null>(null);
  const showBrowser = (at: string | null) => setParams((p) => (at ? p.set('browser', at) : p.delete('browser'), p), { replace: true });
  const lastStep = browserSteps.at(-1)?.id;
  useEffect(() => {
    if (writing && lastStep && closedFor.current !== writing && !params.has('browser')) showBrowser('live');
    // only when a step comes: the param is read as it is then
  }, [writing, lastStep]);
  // about half the window, leaving the chat some 400 px beside the sidebar and the run panel
  const browserStart = () => Math.round(Math.max(360, Math.min(window.innerWidth * 0.45, window.innerWidth - 980)));
  const [browserWidth, setBrowserWidth] = useState(browserStart);
  const sidebarOpen = useStore((s) => (s.narrow ? s.drawer === 'sidebar' : s.showSidebar)); // collapsed beside the browser view, it is gone (Sidebar.tsx)
  const openHelper = (id: string | null) => setParams((p) => (id ? p.set('helper', id) : p.delete('helper'), p));
  const tabClass = 'flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md py-1 text-muted-foreground transition-colors hover:text-foreground';
  const tabOn = 'bg-muted font-medium text-foreground';

  const last = data?.messages.findLast((m) => m.role === 'assistant');
  const lastReply = last?.id;
  const busy = useStore((s) => s.streaming?.conversationId === conversationId);
  // an agent run's right panel: its plan, files, commands and cost, with the chat's Info as one tab
  const panel = conversationId && data && data.conversation.agent_dir !== null ? <RunPanel conversationId={conversationId} data={data} /> : <InfoPanel conversationId={conversationId} />;

  // an agent run's folder, helper tabs and run buttons sit in the top bar's spare room, so the chat keeps its height
  const agentBar = conversationId && data && data.conversation.agent_dir !== null && (
    <div className={cn('flex min-w-0 items-center gap-2 text-xs text-muted-foreground', inNotebook ? 'border-b px-4 py-1' : 'flex-1')}>
      {browserShown && !sidebarOpen && !inNotebook && (
        <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={toggleSidebar} aria-label="Open sidebar" title="Open sidebar (Ctrl+B)">
          <PanelLeftOpen />
        </Button>
      )}
      <Link to="/agent" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden hover:text-foreground" title={data.conversation.agent_dir ? 'Agent run: the folder it works in' : 'Agent run with no folder'}>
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
      {/* a helper's page was opened (the Helpers tab of the run panel): the agent's chat and each opened helper are tabs */}
      {tabs.length > 0 && (
        <div role="tablist" aria-label="The agent and its subagents" className="flex min-w-0 items-center gap-1 overflow-x-auto">
          <button role="tab" aria-selected={!helper} onClick={() => openHelper(null)} className={cn(tabClass, 'px-2.5', !helper && tabOn)}>
            <Bot className="size-3.5 shrink-0" /> Agent
          </button>
          {tabs.map((c) => (
            <div key={c.id} role="tab" aria-selected={helper?.id === c.id} className={cn(tabClass, 'pr-1 pl-2.5', helper?.id === c.id && tabOn)}>
              <button className="flex min-w-0 cursor-pointer items-center gap-1.5" onClick={() => openHelper(c.id)} title={helperName(c)}>
                {helperBusy(c) ? <Spinner kind="helper" className="size-3.5 shrink-0" /> : <HelperIcon call={c} className="size-3.5 shrink-0" />}
                <span className="max-w-48 truncate">{helperName(c)}</span>
              </button>
              <button
                className="cursor-pointer rounded p-0.5 hover:bg-foreground/10"
                aria-label={`Close ${helperName(c)}`}
                onClick={() => {
                  setOpened((ids) => ids.filter((id) => id !== c.id));
                  if (helper?.id === c.id) openHelper(null);
                }}
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      {browserSteps.length > 0 && (
        <Button variant="ghost" size="sm" className={cn('h-7 text-xs', browserShown && 'bg-muted text-foreground')} onClick={() => (browserShown ? ((closedFor.current = writing), showBrowser(null)) : showBrowser('live'))} title={browserShown ? 'Close the browser view' : 'See the page the agent works on'} aria-pressed={browserShown}>
          <Globe /> Browser
        </Button>
      )}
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
  );

  return (
    <>
      {!inNotebook && (
        <TopBar lockedProviderId={conversationId ? data?.conversation.provider_id : null} projectId={conversationId ? data?.conversation.project_id : null}>
          {agentBar}
        </TopBar>
      )}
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
      {inNotebook && agentBar}
      <div className="flex min-h-0 flex-1">
        {/* the chat stays mounted under a helper's page, so it keeps its place and goes on following the run */}
        <div className={helper || (narrow && browserShown) ? 'hidden' : 'contents'}>
          <ChatView conversationId={conversationId} />
        </div>
        {helper && <HelperChat key={helper.id} call={helper} onBack={() => openHelper(null)} />}
        {/* the agent's browser beside the chat, as wide as the user drags it; on a narrow screen in its place */}
        {browserShown && !narrow && <ResizeHandle label="Browser width" edge="left" value={browserWidth} onChange={setBrowserWidth} min={360} max={1600} reset={browserStart()} />}
        {browserShown && (
          <div style={narrow ? undefined : { width: browserWidth }} className={cn('flex min-w-0', narrow ? 'flex-1' : 'shrink')}>
            <BrowserView
              steps={browserSteps}
              shown={browserAt!}
              busy={busy}
              onShow={showBrowser}
              onClose={() => {
                closedFor.current = writing;
                showBrowser(null);
              }}
            />
          </div>
        )}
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
