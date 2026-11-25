import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useMatch, useParams, useSearchParams } from 'react-router';
import { BookOpen, Bot, FolderOpen, Globe, PanelRightOpen, Pencil, Play, Undo2, X } from 'lucide-react';
import AgentProjectDialog from '@/components/agent/AgentProjectDialog.tsx';
import BrowserView, { useBrowserSteps } from '@/components/agent/BrowserView.tsx';
import { cn } from '@/lib/utils';
import HelperChat, { HelperIcon, helperBusy, helperName, useHelpers } from '@/components/agent/HelperChat.tsx';
import { Button } from '@/components/ui/button';
import { closeDrawer, setParamsWidth, toggleParams, useStore } from '@/state/store.ts';
import Drawer from '@/components/layout/Drawer.tsx';
import { applyConversationSettings, resume, send } from '@/state/chat.ts';
import { agentProjectsQuery, conversationQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import ChatView from '@/components/chat/ChatView.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import RunPanel, { undoRun } from '@/components/agent/RunPanel.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { api } from '@/api/client.ts';
import { desktop, nativeBrowser } from '@/lib/native-browser.ts';

// Model-facing: what Continue sends to an agent run that was stopped, or cut short by a server restart.
const CONTINUE = 'Continue the task from where you stopped.';

// / (new chat), /chat/:conversationId, /trevs/:projectId/chat/:conversationId and /notebooks/:notebookId/chat/:conversationId
// the chat column's least width beside a wide right panel: its box's strip needs about this much
const CHAT_ROOM = 460;

export function ChatPage() {
  const { conversationId, notebookId } = useParams();
  const inNotebook = !!notebookId; // its panels are the notebook's (components/notebooks/Workspace.tsx)
  const narrow = useStore((s) => s.narrow);
  const showParams = useStore((s) => (s.narrow ? s.drawer === 'info' : s.showParams));
  const paramsWidth = useStore((s) => s.paramsWidth);
  const panelWide = useStore((s) => s.panelWide); // a file open wide in the run panel
  const sidebarWidth = useStore((s) => s.sidebarWidth);
  const winWidth = useSyncExternalStore((on) => (addEventListener('resize', on), () => removeEventListener('resize', on)), () => innerWidth); // for the panel's widest
  const inAgent = !!useMatch('/agent/*');
  const sidebarOpen = useStore((s) => (s.narrow ? s.drawer === 'sidebar' : s.showSidebar)); // always called: see Layout
  const sidebarGone = inAgent && !sidebarOpen;
  const { data } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId });
  const project = useQuery(projectsQuery).data?.find((p) => p.id === data?.conversation.project_id);
  const agentProject = useQuery({ ...agentProjectsQuery, enabled: !!data?.conversation.agent_project_id }).data?.find((p) => p.id === data?.conversation.agent_project_id);
  const [editingAgentProject, setEditingAgentProject] = useState(false);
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
  // a file named in the chat (?file=, RunPanel's Files tab): the panel opens for it when it was hidden
  const fileAsked = !!params.get('file') || !!params.get('tab'); // ?tab=: a run panel tab asked for (the browser's menu)
  useEffect(() => {
    if (fileAsked && !showParams) toggleParams();
  }, [fileAsked]);
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => {
    if (helperId) setOpened((ids) => (ids.includes(helperId) ? ids : [...ids, helperId]));
  }, [helperId]);
  const tabs = helpers.filter((c) => opened.includes(c.id)); // another run's ids match none
  // The agent's browser (components/agent/BrowserView.tsx), shown with ?browser=live. It never opens by itself: the
  // user opens it, or allows the agent's browser_open (AskCard.tsx); a run using it unseen puts a dot on the button.
  const browserSteps = useBrowserSteps(conversationId ?? '', data);
  const browserAt = params.get('browser');
  const browserFull = browserAt === 'full'; // expanded over the chat's place (BrowserView's expand, Ctrl+Shift+\)
  const browserShown = !!browserAt && !!data && data.conversation.agent_dir !== null; // the user can open one before the agent does
  const browsing = useStore((s) => !!s.streaming && s.streaming.conversationId === conversationId && s.streaming.rounds.some((r) => r.calls.some((c) => c.name.startsWith('browser_'))));
  const showBrowser = (at: string | null) => setParams((p) => (at ? p.set('browser', at) : p.delete('browser'), p), { replace: true });
  // about half the window, leaving the chat some 400 px beside the sidebar and the run panel
  const browserStart = () => Math.round(Math.max(360, Math.min(window.innerWidth * 0.45, window.innerWidth - 980)));
  const [browserWidth, setBrowserWidth] = useState(browserStart);
  const openHelper = (id: string | null) => setParams((p) => (id ? p.set('helper', id) : p.delete('helper'), p));
  const tabClass = 'flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md py-1 text-muted-foreground transition-colors hover:text-foreground';
  const tabOn = 'bg-muted font-medium text-foreground';

  const last = data?.messages.findLast((m) => m.role === 'assistant');
  const lastReply = last?.id;
  const busy = useStore((s) => s.streaming?.conversationId === conversationId);
  // an agent run in the desktop app: its browser is the app's own webview (lib/native-browser.ts), made before any run
  // opens it; while a run goes on the user's hands are off it, as they are off the streamed one
  const agentRun = !!data && data.conversation.agent_dir !== null;
  useEffect(() => void (agentRun && nativeBrowser()), [agentRun]);
  useEffect(() => {
    if (desktop && agentRun && conversationId) void api(`/conversations/${conversationId}/browser/input`, 'POST', { kind: busy ? 'hold' : 'release' }).catch(() => undefined);
  }, [busy, agentRun, conversationId]);
  // an agent run's right panel: its plan, files, commands and cost, with the chat's Info as one tab
  const panel = conversationId && data && data.conversation.agent_dir !== null ? <RunPanel conversationId={conversationId} data={data} onClose={toggleParams} /> : <InfoPanel conversationId={conversationId} onClose={toggleParams} />;

  // an agent run's folder(s), helper tabs and run buttons sit in the strip over the chat box, after the provider
  const agentDirs = data?.conversation.agent_dirs?.length ? data.conversation.agent_dirs : data?.conversation.agent_dir ? [data.conversation.agent_dir] : [];
  const agentBar = conversationId && data && data.conversation.agent_dir !== null && (
    <div className="ml-2.5 flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        <Link
          to={data.conversation.agent_project_id ? `/agent?project=${encodeURIComponent(data.conversation.agent_project_id)}` : '/agent'}
          className="flex min-w-0 items-center gap-1.5 overflow-hidden hover:text-foreground"
          title={agentDirs.length ? agentDirs.join('\n') : 'Agent run with no folder'}
        >
          {agentDirs.length ? (
            <>
              <FolderOpen className="size-4 shrink-0" />
              <span className="truncate text-sm font-medium text-foreground">
                {data.conversation.agent_project_name || agentDirs[0].split(/[\\/]/).filter(Boolean).at(-1)}
              </span>
            </>
          ) : (
            <>
              <Bot className="size-4 shrink-0" />
              <span className="text-sm font-medium text-foreground">{JSON.parse(data.conversation.agent_json ?? '{}').notebooks ? 'Notebooks' : 'In the app'}</span>
            </>
          )}
        </Link>
        {agentProject && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => setEditingAgentProject(true)}
            aria-label="Edit project folders"
            title="Edit project folders and name"
          >
            <Pencil className="size-3.5" />
          </Button>
        )}
      </div>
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
      <Button variant="ghost" size="sm" className={cn('h-7 text-xs', browserShown && 'bg-muted text-foreground')} onClick={() => showBrowser(browserShown ? null : 'live')} title={browserShown ? 'Close the browser view' : browsing ? 'The agent is using the browser: see it' : 'A browser you and the agent both use'} aria-pressed={browserShown}>
        <Globe /> Browser
        {browsing && !browserShown && <span className="size-1.5 animate-pulse rounded-full bg-red-500" aria-label="in use" />}
      </Button>
      {!busy && ['interrupted', 'stopped'].includes(last?.stats?.finishReason ?? '') && (
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void send(conversationId, CONTINUE, [])} title={last?.stats?.finishReason === 'interrupted' ? 'The app restarted during this run: carry on from its last step' : 'Carry on from where you stopped it'}>
          <Play /> Continue
        </Button>
      )}
      {lastReply && agentDirs.length > 0 && (
        <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void undoRun(conversationId, lastReply)} title="Put back what the last run changed (the Files tab undoes older runs and single files)">
          <Undo2 /> Undo last run
        </Button>
      )}
    </div>
  );

  return (
    <>
      {conversationId && project && (
        <Link to={`/trevs/${project.id}`} className={cn('flex items-center gap-1.5 border-b px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground', sidebarGone && 'pl-12')} title="Open this chat's Trev">
          <FolderOpen className="size-3.5" /> {project.name}
        </Link>
      )}
      {conversationId && notebook && !inNotebook && (
        <Link to={`/notebooks/${notebook.id}`} className="flex items-center gap-1.5 border-b px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground" title="Open this chat's notebook and its sources">
          <BookOpen className="size-3.5" /> {notebook.name}
        </Link>
      )}
      <div className="relative flex min-h-0 flex-1">
        {!inNotebook && !showParams && !browserShown && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-3 right-3 z-20 bg-background/70 text-muted-foreground backdrop-blur-sm hover:bg-accent/80 hover:text-foreground"
            onClick={toggleParams}
            aria-label={agentRun ? 'Show run panel' : 'Show info panel'}
            title={agentRun ? 'Show run panel' : 'Show info panel'}
          >
            <PanelRightOpen />
          </Button>
        )}
        {/* the chat stays mounted under a helper's page, so it keeps its place and goes on following the run */}
        <div className={helper || (browserShown && (narrow || browserFull)) ? 'hidden' : 'contents'}>
          <ChatView conversationId={conversationId} strip={agentBar || undefined} />
        </div>
        {helper && <HelperChat key={helper.id} call={helper} onBack={() => openHelper(null)} />}
        {/* the agent's browser beside the chat, as wide as the user drags it; on a narrow screen in its place */}
        {browserShown && !narrow && !browserFull && <ResizeHandle label="Browser width" edge="left" value={browserWidth} onChange={setBrowserWidth} min={360} max={1600} reset={browserStart()} />}
        {browserShown && (
          <div style={narrow || browserFull ? undefined : { width: browserWidth }} className={cn('flex min-w-0', narrow || browserFull ? 'flex-1' : 'shrink')}>
            <BrowserView
              conversationId={conversationId!}
              steps={browserSteps}
              busy={busy}
              onClose={() => showBrowser(null)}
              expanded={browserFull}
              onExpand={narrow ? undefined : () => showBrowser(browserFull ? 'live' : 'full')}
              rightAction={
                !inNotebook && !showParams ? (
                  <button
                    className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
                    onClick={toggleParams}
                    aria-label={agentRun ? 'Show run panel' : 'Show info panel'}
                    title={agentRun ? 'Show run panel' : 'Show info panel'}
                  >
                    <PanelRightOpen className="size-4" />
                  </button>
                ) : undefined
              }
            />
          </div>
        )}
        {!inNotebook && !narrow && showParams && <ResizeHandle label="Info panel width" edge="left" value={paramsWidth} onChange={setParamsWidth} min={260} max={Math.max(560, winWidth - (sidebarOpen ? sidebarWidth : 0) - CHAT_ROOM)} reset={320} />}
        {/* Stays mounted so closing can animate; inert while closed so it is out of the tab order. */}
        {!inNotebook && narrow && (
          <Drawer side="right" open={showParams} onClose={closeDrawer} width={paramsWidth} label={agentRun ? 'Run panel' : 'Info panel'}>
            {panel}
          </Drawer>
        )}
        {!inNotebook && !narrow && (
          <div style={{ width: showParams ? (panelWide ? `min(max(${paramsWidth}px, 60vw), calc(100% - ${CHAT_ROOM}px))` : `min(${paramsWidth}px, max(260px, calc(100% - ${CHAT_ROOM}px)))`) : 0 }} className="panel-anim shrink-0 overflow-hidden" inert={!showParams}>
            {panel}
          </div>
        )}
      </div>
      {agentProject && <AgentProjectDialog open={editingAgentProject} onOpenChange={setEditingAgentProject} project={agentProject} />}
    </>
  );
}
